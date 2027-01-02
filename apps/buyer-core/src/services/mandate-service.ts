import { randomUUID } from 'node:crypto';
import {
  effectiveMandateStatus,
  signedPayloadMatchesMandate,
  toMandateView,
  type Ap2MandatePayload,
  type Mandate,
  type MandateView,
  type SignedMandate,
} from '../domain/mandate';
import { monthKey, parseValidUntil } from '../domain/ledger';
import {
  DEFAULT_MAX_PER_QUERY_CENTAVOS,
  DEFAULT_MONTHLY_CAP_CENTAVOS,
  isPositiveCentavos,
} from '../domain/money';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../domain/errors';
import type { AuditRepository } from '../ports/audit-repository';
import type { Clock } from '../ports/clock';
import type { LedgerRepository } from '../ports/ledger-repository';
import type { MandateRepository } from '../ports/mandate-repository';
import type { MandateSigner } from '../ports/signer';
import type { TenantContext } from '../tenant/tenant-context';

export interface MandateDefaults {
  maxPerQueryCentavos: number;
  monthlyCapCentavos: number;
}

export interface CreateMandateInput {
  maxPerQueryCentavos?: number;
  monthlyCapCentavos?: number;
  allowedProviders: string[];
  validUntil: string;
}

export class MandateService {
  private readonly defaults: MandateDefaults;

  constructor(
    private readonly mandates: MandateRepository,
    private readonly ledger: LedgerRepository,
    private readonly audit: AuditRepository,
    private readonly signer: MandateSigner,
    private readonly clock: Clock,
    defaults: Partial<MandateDefaults> = {},
  ) {
    this.defaults = {
      maxPerQueryCentavos: defaults.maxPerQueryCentavos ?? DEFAULT_MAX_PER_QUERY_CENTAVOS,
      monthlyCapCentavos: defaults.monthlyCapCentavos ?? DEFAULT_MONTHLY_CAP_CENTAVOS,
    };
  }

  async create(ctx: TenantContext, input: CreateMandateInput): Promise<MandateView> {
    this.assertAdmin(ctx);
    const now = this.clock.now();
    const maxPerQueryCentavos = input.maxPerQueryCentavos ?? this.defaults.maxPerQueryCentavos;
    const monthlyCapCentavos = input.monthlyCapCentavos ?? this.defaults.monthlyCapCentavos;
    const allowedProviders = this.normalizeProviders(input.allowedProviders);
    const validUntil = parseValidUntil(input.validUntil);

    if (!isPositiveCentavos(maxPerQueryCentavos)) {
      throw new ValidationError(
        'INVALID_MANDATE',
        'maxPerQueryCentavos deve ser um inteiro positivo em centavos.',
      );
    }
    if (!isPositiveCentavos(monthlyCapCentavos)) {
      throw new ValidationError(
        'INVALID_MANDATE',
        'monthlyCapCentavos deve ser um inteiro positivo em centavos.',
      );
    }
    if (maxPerQueryCentavos > monthlyCapCentavos) {
      throw new ValidationError(
        'INVALID_MANDATE',
        'maxPerQueryCentavos não pode exceder monthlyCapCentavos.',
      );
    }
    if (allowedProviders.length === 0) {
      throw new ValidationError(
        'INVALID_MANDATE',
        'allowedProviders deve conter ao menos um fornecedor.',
      );
    }
    if (!validUntil || validUntil.getTime() <= now.getTime()) {
      throw new ValidationError(
        'INVALID_MANDATE',
        'validUntil deve ser uma data ISO válida ou AAAA-MM-DD no futuro.',
      );
    }

    const month = monthKey(now);
    await this.assertNoOtherActiveMandate(ctx.companyId, now);
    await this.assertNoOpenReservations(ctx.companyId, month);
    await this.assertCapCoversSettled(ctx.companyId, month, monthlyCapCentavos);

    const nowIso = now.toISOString();
    const mandate: Mandate = {
      id: `mand_${randomUUID()}`,
      companyId: ctx.companyId,
      status: 'DRAFT',
      maxPerQueryCentavos,
      monthlyCapCentavos,
      allowedProviders,
      validUntil: validUntil.toISOString(),
      createdAt: nowIso,
      createdBy: this.actorOf(ctx),
      updatedAt: nowIso,
      version: 1,
    };

    await this.mandates.create(mandate);
    await this.audit.append({
      id: randomUUID(),
      companyId: ctx.companyId,
      type: 'MANDATE_CREATED',
      outcome: 'CREATED',
      actorId: this.actorOf(ctx),
      createdAt: nowIso,
      mandateId: mandate.id,
      metadata: {
        maxPerQueryCentavos,
        monthlyCapCentavos,
        allowedProviders,
        validUntil: mandate.validUntil,
      },
    });

    return toMandateView(mandate, now);
  }

  async sign(ctx: TenantContext, mandateId: string): Promise<MandateView> {
    this.assertAdmin(ctx);
    const now = this.clock.now();
    const nowIso = now.toISOString();
    let mandate = await this.getMandateOrThrow(ctx.companyId, mandateId);

    if (mandate.status !== 'ACTIVE') {
      await this.assertNoOtherActiveMandate(ctx.companyId, now, mandate.id);
      await this.assertNoOpenReservations(ctx.companyId, monthKey(now));
      await this.assertCapCoversSettled(ctx.companyId, monthKey(now), mandate.monthlyCapCentavos);
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (mandate.status === 'REVOKED') {
        throw new ConflictError('MANDATE_REVOKED', 'Mandato revogado não pode ser assinado.');
      }
      if (new Date(mandate.validUntil).getTime() <= now.getTime()) {
        throw new ConflictError('MANDATE_EXPIRED', 'Mandato expirado não pode ser assinado.');
      }
      if (mandate.status === 'ACTIVE' && mandate.signedMandate) {
        return toMandateView(mandate, now);
      }

      const month = monthKey(now);
      const ledgerBefore = await this.ledger.getUsage(
        ctx.companyId,
        month,
        mandate.monthlyCapCentavos,
      );

      const payload: Ap2MandatePayload = {
        typ: 'ap2.mandate',
        version: '1',
        mandateId: mandate.id,
        companyId: mandate.companyId,
        limits: {
          currency: 'BRL',
          unit: 'centavos',
          maxPerQueryCentavos: mandate.maxPerQueryCentavos,
          monthlyCapCentavos: mandate.monthlyCapCentavos,
        },
        allowedProviders: [...mandate.allowedProviders],
        validUntil: mandate.validUntil,
        issuedAt: nowIso,
        issuer: this.actorOf(ctx),
        nonce: randomUUID(),
      };

      const signature = await this.signer.sign(
        payload as unknown as Record<string, unknown>,
      );
      const verification = await this.signer.verify(signature.jws);
      if (!verification.valid || !signedPayloadMatchesMandate(verification.payload, mandate)) {
        throw new ConflictError(
          'MANDATE_SIGNATURE_INVALID',
          'Assinatura AP2 do mandato não pôde ser verificada.',
        );
      }
      const signedMandate: SignedMandate = {
        format: 'ap2-mandate-jws',
        jws: signature.jws,
        algorithm: signature.algorithm,
        kid: signature.kid,
        signedAt: nowIso,
        digest: signature.digest,
        payload,
      };
      const updated: Mandate = {
        ...mandate,
        status: 'ACTIVE',
        signedMandate,
        signedAt: nowIso,
        updatedAt: nowIso,
        version: mandate.version + 1,
      };

      try {
        await this.mandates.save(updated);
      } catch (error) {
        if (
          error instanceof ConflictError &&
          error.code === 'MANDATE_VERSION_CONFLICT' &&
          attempt < 2
        ) {
          mandate = await this.getMandateOrThrow(ctx.companyId, mandateId);
          continue;
        }
        throw error;
      }

      try {
        await this.ledger.applyMonthlyCap(
          ctx.companyId,
          month,
          updated.monthlyCapCentavos,
          now,
        );

        await this.audit.append({
          id: randomUUID(),
          companyId: ctx.companyId,
          type: 'MANDATE_SIGNED',
          outcome: 'SIGNED',
          actorId: this.actorOf(ctx),
          createdAt: nowIso,
          mandateId: updated.id,
          mandateDigest: signedMandate.digest,
          metadata: {
            algorithm: signedMandate.algorithm,
            kid: signedMandate.kid,
            nonce: payload.nonce,
            validUntil: payload.validUntil,
          },
        });
      } catch (error) {
        if (ledgerBefore.updatedAt) {
          await this.ledger
            .applyMonthlyCap(
              ctx.companyId,
              month,
              ledgerBefore.monthlyCapCentavos,
              now,
            )
            .catch(() => undefined);
        }
        await this.rollbackSignedMandate(ctx, updated, nowIso);
        throw error;
      }

      return toMandateView(updated, now);
    }

    throw new ConflictError(
      'MANDATE_VERSION_CONFLICT',
      'Não foi possível assinar o mandato devido a alterações concorrentes.',
    );
  }

  async revoke(
    ctx: TenantContext,
    mandateId: string,
    reason?: string,
  ): Promise<MandateView> {
    this.assertAdmin(ctx);
    const now = this.clock.now();
    const nowIso = now.toISOString();
    let mandate = await this.getMandateOrThrow(ctx.companyId, mandateId);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (mandate.status === 'REVOKED') {
        return toMandateView(mandate, now);
      }

      const updated: Mandate = {
        ...mandate,
        status: 'REVOKED',
        revokedAt: nowIso,
        revokedBy: this.actorOf(ctx),
        revocationReason: reason,
        updatedAt: nowIso,
        version: mandate.version + 1,
      };

      try {
        await this.mandates.save(updated);
      } catch (error) {
        if (
          error instanceof ConflictError &&
          error.code === 'MANDATE_VERSION_CONFLICT' &&
          attempt < 2
        ) {
          mandate = await this.getMandateOrThrow(ctx.companyId, mandateId);
          continue;
        }
        throw error;
      }

      await this.audit.append({
        id: randomUUID(),
        companyId: ctx.companyId,
        type: 'MANDATE_REVOKED',
        outcome: 'REVOKED',
        actorId: this.actorOf(ctx),
        createdAt: nowIso,
        mandateId: updated.id,
        mandateDigest: mandate.signedMandate?.digest,
        reason,
        metadata: { previousStatus: mandate.status },
      });

      return toMandateView(updated, now);
    }

    throw new ConflictError(
      'MANDATE_VERSION_CONFLICT',
      'Não foi possível revogar o mandato devido a alterações concorrentes.',
    );
  }

  async get(ctx: TenantContext, mandateId: string): Promise<MandateView> {
    const mandate = await this.getMandateOrThrow(ctx.companyId, mandateId);
    return toMandateView(mandate, this.clock.now());
  }

  async list(ctx: TenantContext): Promise<MandateView[]> {
    const now = this.clock.now();
    const mandates = await this.mandates.list(ctx.companyId);
    return mandates.map((mandate) => toMandateView(mandate, now));
  }

  private async getMandateOrThrow(companyId: string, mandateId: string): Promise<Mandate> {
    const mandate = await this.mandates.get(companyId, mandateId);
    if (!mandate) {
      throw new NotFoundError('MANDATE_NOT_FOUND', 'Mandato não encontrado para esta empresa.');
    }
    return mandate;
  }

  private assertAdmin(ctx: TenantContext): void {
    if (ctx.role !== 'ADMIN') {
      throw new ForbiddenError(
        'ADMIN_REQUIRED',
        'Apenas administradores podem criar, assinar ou revogar mandatos.',
      );
    }
  }

  private async assertNoOtherActiveMandate(
    companyId: string,
    now: Date,
    ignoreMandateId?: string,
  ): Promise<void> {
    const mandates = await this.mandates.list(companyId);
    const active = mandates.find(
      (mandate) =>
        mandate.id !== ignoreMandateId && effectiveMandateStatus(mandate, now) === 'ACTIVE',
    );
    if (active) {
      throw new ConflictError(
        'MANDATE_ALREADY_ACTIVE',
        'Já existe um mandato ativo para esta empresa; revogue-o antes de criar ou assinar outro.',
      );
    }
  }

  private async assertNoOpenReservations(companyId: string, month: string): Promise<void> {
    const open = await this.ledger.listReservations(companyId, { month, state: 'RESERVED' });
    if (open.length > 0) {
      throw new ConflictError(
        'IN_FLIGHT_RESERVATIONS',
        'Existem reservas em andamento no mês; aguarde o agente terminar antes de trocar o mandato.',
      );
    }
  }

  private async assertCapCoversSettled(
    companyId: string,
    month: string,
    monthlyCapCentavos: number,
  ): Promise<void> {
    const usage = await this.ledger.getUsage(companyId, month, monthlyCapCentavos);
    if (monthlyCapCentavos < usage.settledCentavos) {
      throw new ValidationError(
        'INVALID_MANDATE',
        'monthlyCapCentavos não pode ser menor que o valor já liquidado no mês.',
      );
    }
  }

  private actorOf(ctx: TenantContext): string {
    return ctx.actorId ?? 'local-user';
  }

  private async rollbackSignedMandate(
    ctx: TenantContext,
    signed: Mandate,
    nowIso: string,
  ): Promise<void> {
    const { signedMandate: _signedMandate, signedAt: _signedAt, ...base } = signed;
    const reverted: Mandate = {
      ...base,
      status: 'DRAFT',
      updatedAt: nowIso,
      version: signed.version + 1,
    };
    await this.mandates.save(reverted).catch(() => undefined);
  }

  private normalizeProviders(providers: string[]): string[] {
    const normalized = providers
      .map((provider) => provider.trim())
      .filter((provider) => provider.length > 0);
    return Array.from(new Set(normalized));
  }
}
