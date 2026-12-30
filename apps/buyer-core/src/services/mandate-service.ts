import { randomUUID } from 'node:crypto';
import {
  toMandateView,
  type Ap2MandatePayload,
  type Mandate,
  type MandateView,
  type SignedMandate,
} from '../domain/mandate';
import {
  DEFAULT_MAX_PER_QUERY_CENTAVOS,
  DEFAULT_MONTHLY_CAP_CENTAVOS,
  isPositiveCentavos,
} from '../domain/money';
import { ConflictError, NotFoundError, ValidationError } from '../domain/errors';
import type { AuditRepository } from '../ports/audit-repository';
import type { Clock } from '../ports/clock';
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
    const now = this.clock.now();
    const maxPerQueryCentavos = input.maxPerQueryCentavos ?? this.defaults.maxPerQueryCentavos;
    const monthlyCapCentavos = input.monthlyCapCentavos ?? this.defaults.monthlyCapCentavos;
    const allowedProviders = this.normalizeProviders(input.allowedProviders);
    const validUntilMs = Date.parse(input.validUntil);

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
    if (!Number.isFinite(validUntilMs) || validUntilMs <= now.getTime()) {
      throw new ValidationError(
        'INVALID_MANDATE',
        'validUntil deve ser uma data ISO válida no futuro.',
      );
    }

    const nowIso = now.toISOString();
    const mandate: Mandate = {
      id: `mand_${randomUUID()}`,
      companyId: ctx.companyId,
      status: 'DRAFT',
      maxPerQueryCentavos,
      monthlyCapCentavos,
      allowedProviders,
      validUntil: new Date(validUntilMs).toISOString(),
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
    const now = this.clock.now();
    const nowIso = now.toISOString();
    let mandate = await this.getMandateOrThrow(ctx.companyId, mandateId);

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

  private actorOf(ctx: TenantContext): string {
    return ctx.actorId ?? 'local-user';
  }

  private normalizeProviders(providers: string[]): string[] {
    const normalized = providers
      .map((provider) => provider.trim())
      .filter((provider) => provider.length > 0);
    return Array.from(new Set(normalized));
  }
}
