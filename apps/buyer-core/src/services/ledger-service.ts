import { randomUUID } from 'node:crypto';
import { BLOCK_MESSAGES, type BlockReason } from '../domain/block-reasons';
import { NotFoundError, ValidationError } from '../domain/errors';
import {
  isMonthKey,
  monthKey,
  sameReservationTerms,
  type MonthUsage,
  type ReleaseReason,
  type Reservation,
} from '../domain/ledger';
import { effectiveMandateStatus, signedPayloadMatchesMandate, type Mandate } from '../domain/mandate';
import { isPositiveCentavos } from '../domain/money';
import type { AuditEvent } from '../domain/audit';
import type { AuditRepository } from '../ports/audit-repository';
import type { Clock } from '../ports/clock';
import type { LedgerRepository, ReservationFilter } from '../ports/ledger-repository';
import type { MandateRepository } from '../ports/mandate-repository';
import type { MandateSigner } from '../ports/signer';
import type { TenantContext } from '../tenant/tenant-context';

export interface AuthorizeInput {
  mandateId: string;
  taskId: string;
  toolUseId: string;
  providerId: string;
  amountCentavos: number;
}

export interface AuthorizeResult {
  allowed: boolean;
  mandateId: string;
  taskId: string;
  toolUseId: string;
  providerId: string;
  amountCentavos: number;
  month: string;
  checkedAt: string;
  reason?: BlockReason;
  message?: string;
  remainingCentavos?: number;
  remainingAfterCentavos?: number;
  monthlyCapCentavos?: number;
  maxPerQueryCentavos?: number;
}

export type ReserveInput = AuthorizeInput;

export type ReserveResult =
  | {
      status: 'reserved';
      idempotent: false;
      reservation: Reservation;
      usage: MonthUsage;
    }
  | {
      status: 'idempotent';
      idempotent: true;
      reservation: Reservation;
      usage: MonthUsage;
    }
  | {
      status: 'blocked';
      reason: BlockReason;
      message: string;
      mandateId: string;
      taskId: string;
      toolUseId: string;
      providerId: string;
      amountCentavos: number;
      month: string;
      remainingCentavos?: number;
      monthlyCapCentavos?: number;
      existingReservation?: Reservation;
    };

export interface SettleInput {
  taskId: string;
  toolUseId: string;
}

export type SettleResult =
  | {
      status: 'settled';
      alreadySettled: boolean;
      reservation: Reservation;
      usage: MonthUsage;
    }
  | {
      status: 'blocked';
      reason: BlockReason;
      message: string;
      taskId: string;
      toolUseId: string;
      reservation?: Reservation;
    };

export interface ReleaseInput {
  taskId: string;
  toolUseId: string;
  reason?: ReleaseReason;
}

export type ReleaseResult =
  | {
      status: 'released';
      alreadyReleased: boolean;
      reservation: Reservation;
      usage: MonthUsage;
    }
  | {
      status: 'blocked';
      reason: BlockReason;
      message: string;
      taskId: string;
      toolUseId: string;
      reservation?: Reservation;
    };

interface Evaluation {
  allowed: boolean;
  month: string;
  reason?: BlockReason;
  mandate?: Mandate;
  usage?: MonthUsage;
}

type AuditEventInput = Omit<AuditEvent, 'id' | 'companyId' | 'actorId' | 'createdAt'>;

export class LedgerService {
  constructor(
    private readonly mandates: MandateRepository,
    private readonly ledger: LedgerRepository,
    private readonly audit: AuditRepository,
    private readonly signer: MandateSigner,
    private readonly clock: Clock,
  ) {}

  async authorize(ctx: TenantContext, input: AuthorizeInput): Promise<AuthorizeResult> {
    const now = this.clock.now();
    const evaluation = await this.evaluate(ctx, input, now);
    const base = this.decisionFields(input, evaluation, now);

    if (evaluation.allowed && evaluation.mandate && evaluation.usage) {
      const mandate = evaluation.mandate;
      const usage = evaluation.usage;
      await this.record(ctx, now, {
        type: 'AUTHORIZATION_ALLOWED',
        outcome: 'ALLOWED',
        mandateId: mandate.id,
        mandateDigest: mandate.signedMandate?.digest,
        taskId: input.taskId,
        toolUseId: input.toolUseId,
        providerId: input.providerId,
        amountCentavos: input.amountCentavos,
        metadata: {
          month: evaluation.month,
          remainingCentavos: usage.remainingCentavos,
          remainingAfterCentavos: usage.remainingCentavos - input.amountCentavos,
          monthlyCapCentavos: mandate.monthlyCapCentavos,
          maxPerQueryCentavos: mandate.maxPerQueryCentavos,
        },
      });
      return { allowed: true, ...base };
    }

    const reason = evaluation.reason ?? 'MANDATE_NOT_FOUND';
    await this.record(ctx, now, {
      type: 'AUTHORIZATION_BLOCKED',
      outcome: 'BLOCKED',
      mandateId: input.mandateId,
      mandateDigest: evaluation.mandate?.signedMandate?.digest,
      taskId: input.taskId,
      toolUseId: input.toolUseId,
      providerId: input.providerId,
      amountCentavos: input.amountCentavos,
      reason,
      metadata: {
        month: evaluation.month,
        remainingCentavos: evaluation.usage?.remainingCentavos,
      },
    });
    return {
      allowed: false,
      ...base,
      reason,
      message: BLOCK_MESSAGES[reason],
    };
  }

  async reserve(ctx: TenantContext, input: ReserveInput): Promise<ReserveResult> {
    const now = this.clock.now();
    const existing = await this.ledger.getReservation(
      ctx.companyId,
      input.taskId,
      input.toolUseId,
    );
    if (existing) {
      const existingMandate = await this.mandates.get(ctx.companyId, existing.mandateId);
      if (!sameReservationTerms(existing, input)) {
        const usage = await this.ledger.getUsage(
          ctx.companyId,
          existing.month,
          existingMandate?.monthlyCapCentavos ?? 0,
        );
        const evaluation: Evaluation = {
          allowed: false,
          month: existing.month,
          reason: 'IDEMPOTENCY_CONFLICT',
          mandate: existingMandate,
          usage,
        };
        return this.blockReserve(ctx, now, input, 'IDEMPOTENCY_CONFLICT', evaluation, existing);
      }
      if (existing.state === 'RESERVED' || existing.state === 'SETTLED') {
        return this.idempotentReserve(ctx, now, existing, existingMandate);
      }
    }

    const evaluation = await this.evaluate(ctx, input, now);
    if (!evaluation.allowed || !evaluation.mandate || !evaluation.usage) {
      return this.blockReserve(
        ctx,
        now,
        input,
        evaluation.reason ?? 'MANDATE_NOT_FOUND',
        evaluation,
      );
    }

    const mandate = evaluation.mandate;
    const ledgerResult = await this.ledger.reserve({
      companyId: ctx.companyId,
      mandateId: mandate.id,
      month: evaluation.month,
      monthlyCapCentavos: mandate.monthlyCapCentavos,
      taskId: input.taskId,
      toolUseId: input.toolUseId,
      providerId: input.providerId,
      amountCentavos: input.amountCentavos,
      now,
    });

    if (ledgerResult.outcome === 'blocked') {
      const usage = await this.ledger.getUsage(
        ctx.companyId,
        evaluation.month,
        mandate.monthlyCapCentavos,
      );
      const updatedEvaluation: Evaluation = { ...evaluation, usage };
      if (ledgerResult.reason === 'IDEMPOTENCY_CONFLICT') {
        return this.blockReserve(
          ctx,
          now,
          input,
          'IDEMPOTENCY_CONFLICT',
          updatedEvaluation,
          ledgerResult.existing,
        );
      }
      return this.blockReserve(ctx, now, input, 'MONTHLY_CAP_EXCEEDED', updatedEvaluation);
    }

    const reservation = ledgerResult.reservation;
    if (ledgerResult.outcome === 'idempotent') {
      return this.idempotentReserve(ctx, now, reservation, mandate);
    }

    const usage = await this.ledger.getUsage(
      ctx.companyId,
      evaluation.month,
      mandate.monthlyCapCentavos,
    );

    await this.record(ctx, now, {
      type: 'RESERVATION_CREATED',
      outcome: 'RESERVED',
      mandateId: reservation.mandateId,
      mandateDigest: mandate.signedMandate?.digest,
      taskId: reservation.taskId,
      toolUseId: reservation.toolUseId,
      providerId: reservation.providerId,
      amountCentavos: reservation.amountCentavos,
      reservationId: reservation.id,
      state: reservation.state,
      metadata: {
        month: reservation.month,
        attempts: reservation.attempts,
        remainingCentavos: usage.remainingCentavos,
      },
    });
    return { status: 'reserved', idempotent: false, reservation, usage };
  }

  async settle(ctx: TenantContext, input: SettleInput): Promise<SettleResult> {
    const now = this.clock.now();
    const ledgerResult = await this.ledger.settle({
      companyId: ctx.companyId,
      taskId: input.taskId,
      toolUseId: input.toolUseId,
      now,
    });

    if (ledgerResult.outcome === 'blocked') {
      const reservation =
        ledgerResult.reason === 'RESERVATION_RELEASED' ? ledgerResult.reservation : undefined;
      const mandate = reservation
        ? await this.mandates.get(ctx.companyId, reservation.mandateId)
        : undefined;
      await this.record(ctx, now, {
        type: 'RESERVATION_SETTLE_BLOCKED',
        outcome: 'BLOCKED',
        mandateId: reservation?.mandateId,
        mandateDigest: mandate?.signedMandate?.digest,
        taskId: input.taskId,
        toolUseId: input.toolUseId,
        providerId: reservation?.providerId,
        amountCentavos: reservation?.amountCentavos,
        reservationId: reservation?.id,
        state: reservation?.state,
        reason: ledgerResult.reason,
      });
      return {
        status: 'blocked',
        reason: ledgerResult.reason,
        message: BLOCK_MESSAGES[ledgerResult.reason],
        taskId: input.taskId,
        toolUseId: input.toolUseId,
        reservation,
      };
    }

    const reservation = ledgerResult.reservation;
    const mandate = await this.getMandateOrThrow(ctx.companyId, reservation.mandateId);
    const usage = await this.ledger.getUsage(
      ctx.companyId,
      reservation.month,
      mandate.monthlyCapCentavos,
    );
    const alreadySettled = ledgerResult.outcome === 'already_settled';

    await this.record(ctx, now, {
      type: 'RESERVATION_SETTLED',
      outcome: alreadySettled ? 'IDEMPOTENT' : 'SETTLED',
      mandateId: reservation.mandateId,
      mandateDigest: mandate.signedMandate?.digest,
      taskId: reservation.taskId,
      toolUseId: reservation.toolUseId,
      providerId: reservation.providerId,
      amountCentavos: reservation.amountCentavos,
      reservationId: reservation.id,
      state: reservation.state,
      metadata: {
        month: reservation.month,
        alreadySettled,
        remainingCentavos: usage.remainingCentavos,
        settledCentavos: usage.settledCentavos,
      },
    });

    return { status: 'settled', alreadySettled, reservation, usage };
  }

  async release(ctx: TenantContext, input: ReleaseInput): Promise<ReleaseResult> {
    const now = this.clock.now();
    const releaseReason = input.reason ?? 'OTHER';
    const ledgerResult = await this.ledger.release({
      companyId: ctx.companyId,
      taskId: input.taskId,
      toolUseId: input.toolUseId,
      reason: releaseReason,
      now,
    });

    if (ledgerResult.outcome === 'blocked') {
      const reservation =
        ledgerResult.reason === 'RESERVATION_ALREADY_SETTLED'
          ? ledgerResult.reservation
          : undefined;
      const mandate = reservation
        ? await this.mandates.get(ctx.companyId, reservation.mandateId)
        : undefined;
      await this.record(ctx, now, {
        type: 'RESERVATION_RELEASE_BLOCKED',
        outcome: 'BLOCKED',
        mandateId: reservation?.mandateId,
        mandateDigest: mandate?.signedMandate?.digest,
        taskId: input.taskId,
        toolUseId: input.toolUseId,
        providerId: reservation?.providerId,
        amountCentavos: reservation?.amountCentavos,
        reservationId: reservation?.id,
        state: reservation?.state,
        reason: ledgerResult.reason,
        metadata: { releaseReason },
      });
      return {
        status: 'blocked',
        reason: ledgerResult.reason,
        message: BLOCK_MESSAGES[ledgerResult.reason],
        taskId: input.taskId,
        toolUseId: input.toolUseId,
        reservation,
      };
    }

    const reservation = ledgerResult.reservation;
    const mandate = await this.getMandateOrThrow(ctx.companyId, reservation.mandateId);
    const usage = await this.ledger.getUsage(
      ctx.companyId,
      reservation.month,
      mandate.monthlyCapCentavos,
    );
    const alreadyReleased = ledgerResult.outcome === 'already_released';

    await this.record(ctx, now, {
      type: 'RESERVATION_RELEASED',
      outcome: alreadyReleased ? 'IDEMPOTENT' : 'RELEASED',
      mandateId: reservation.mandateId,
      mandateDigest: mandate.signedMandate?.digest,
      taskId: reservation.taskId,
      toolUseId: reservation.toolUseId,
      providerId: reservation.providerId,
      amountCentavos: reservation.amountCentavos,
      reservationId: reservation.id,
      state: reservation.state,
      reason: releaseReason,
      metadata: {
        month: reservation.month,
        alreadyReleased,
        releaseReason,
        remainingCentavos: usage.remainingCentavos,
      },
    });

    return { status: 'released', alreadyReleased, reservation, usage };
  }

  async getUsage(
    ctx: TenantContext,
    mandateId: string,
    month?: string,
  ): Promise<MonthUsage> {
    const now = this.clock.now();
    const resolvedMonth = this.resolveMonth(month, now);
    const mandate = await this.getMandateOrThrow(ctx.companyId, mandateId);
    return this.ledger.getUsage(ctx.companyId, resolvedMonth, mandate.monthlyCapCentavos);
  }

  async getCompanyUsage(ctx: TenantContext, month?: string): Promise<MonthUsage> {
    const now = this.clock.now();
    const resolvedMonth = this.resolveMonth(month, now);
    const mandates = await this.mandates.list(ctx.companyId);
    const active = mandates.find(
      (mandate) => effectiveMandateStatus(mandate, now) === 'ACTIVE',
    );
    const latest = [...mandates].sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    )[0];
    const monthlyCapCentavos = active?.monthlyCapCentavos ?? latest?.monthlyCapCentavos ?? 0;
    return this.ledger.getUsage(ctx.companyId, resolvedMonth, monthlyCapCentavos);
  }

  private resolveMonth(month: string | undefined, now: Date): string {
    const resolved = month ?? monthKey(now);
    if (!isMonthKey(resolved)) {
      throw new ValidationError('INVALID_MONTH', 'Mês deve estar no formato YYYY-MM.');
    }
    return resolved;
  }

  async listReservations(
    ctx: TenantContext,
    filter?: ReservationFilter,
  ): Promise<Reservation[]> {
    return this.ledger.listReservations(ctx.companyId, filter);
  }

  private async evaluate(
    ctx: TenantContext,
    input: AuthorizeInput,
    now: Date,
  ): Promise<Evaluation> {
    const month = monthKey(now);
    const mandate = await this.mandates.get(ctx.companyId, input.mandateId);
    if (!mandate) {
      return { allowed: false, month, reason: 'MANDATE_NOT_FOUND' };
    }
    const usage = await this.ledger.getUsage(
      ctx.companyId,
      month,
      mandate.monthlyCapCentavos,
    );
    const base: Evaluation = { allowed: false, month, mandate, usage };

    if (mandate.status === 'REVOKED') {
      return { ...base, reason: 'MANDATE_REVOKED' };
    }
    if (mandate.status !== 'ACTIVE' || !mandate.signedMandate) {
      return { ...base, reason: 'MANDATE_NOT_SIGNED' };
    }
    if (!(await this.hasValidMandateSignature(mandate))) {
      return { ...base, reason: 'MANDATE_SIGNATURE_INVALID' };
    }
    if (new Date(mandate.validUntil).getTime() <= now.getTime()) {
      return { ...base, reason: 'MANDATE_EXPIRED' };
    }
    if (!isPositiveCentavos(input.amountCentavos)) {
      return { ...base, reason: 'INVALID_AMOUNT' };
    }
    if (!mandate.allowedProviders.includes(input.providerId)) {
      return { ...base, reason: 'PROVIDER_NOT_ALLOWED' };
    }
    if (input.amountCentavos > mandate.maxPerQueryCentavos) {
      return { ...base, reason: 'OVER_PER_QUERY_CAP' };
    }
    if (usage.remainingCentavos < input.amountCentavos) {
      return { ...base, reason: 'MONTHLY_CAP_EXCEEDED' };
    }
    return { ...base, allowed: true };
  }

  private decisionFields(
    input: AuthorizeInput,
    evaluation: Evaluation,
    now: Date,
  ): Omit<AuthorizeResult, 'allowed' | 'reason' | 'message'> {
    const usage = evaluation.usage;
    const mandate = evaluation.mandate;
    return {
      mandateId: input.mandateId,
      taskId: input.taskId,
      toolUseId: input.toolUseId,
      providerId: input.providerId,
      amountCentavos: input.amountCentavos,
      month: evaluation.month,
      checkedAt: now.toISOString(),
      remainingCentavos: usage?.remainingCentavos,
      remainingAfterCentavos:
        usage && evaluation.allowed
          ? usage.remainingCentavos - input.amountCentavos
          : usage?.remainingCentavos,
      monthlyCapCentavos: mandate?.monthlyCapCentavos,
      maxPerQueryCentavos: mandate?.maxPerQueryCentavos,
    };
  }

  private async idempotentReserve(
    ctx: TenantContext,
    now: Date,
    reservation: Reservation,
    mandate?: Mandate,
  ): Promise<ReserveResult> {
    const resolvedMandate =
      mandate && mandate.id === reservation.mandateId
        ? mandate
        : await this.mandates.get(ctx.companyId, reservation.mandateId);
    const usage = await this.ledger.getUsage(
      ctx.companyId,
      reservation.month,
      resolvedMandate?.monthlyCapCentavos ?? 0,
    );
    await this.record(ctx, now, {
      type: 'RESERVATION_IDEMPOTENT',
      outcome: 'IDEMPOTENT',
      mandateId: reservation.mandateId,
      mandateDigest: resolvedMandate?.signedMandate?.digest,
      taskId: reservation.taskId,
      toolUseId: reservation.toolUseId,
      providerId: reservation.providerId,
      amountCentavos: reservation.amountCentavos,
      reservationId: reservation.id,
      state: reservation.state,
      metadata: {
        month: reservation.month,
        attempts: reservation.attempts,
        remainingCentavos: usage.remainingCentavos,
      },
    });
    return { status: 'idempotent', idempotent: true, reservation, usage };
  }

  private async hasValidMandateSignature(mandate: Mandate): Promise<boolean> {
    const signed = mandate.signedMandate;
    if (!signed || !signedPayloadMatchesMandate(signed.payload, mandate)) {
      return false;
    }
    try {
      const verification = await this.signer.verify(signed.jws);
      return verification.valid && signedPayloadMatchesMandate(verification.payload, mandate);
    } catch {
      return false;
    }
  }

  private async blockReserve(
    ctx: TenantContext,
    now: Date,
    input: ReserveInput,
    reason: BlockReason,
    evaluation?: Evaluation,
    existingReservation?: Reservation,
  ): Promise<ReserveResult> {
    const mandate = evaluation?.mandate;
    const usage = evaluation?.usage;
    await this.record(ctx, now, {
      type: 'RESERVATION_BLOCKED',
      outcome: 'BLOCKED',
      mandateId: input.mandateId,
      mandateDigest: mandate?.signedMandate?.digest,
      taskId: input.taskId,
      toolUseId: input.toolUseId,
      providerId: input.providerId,
      amountCentavos: input.amountCentavos,
      reservationId: existingReservation?.id,
      state: existingReservation?.state,
      reason,
      metadata: {
        month: evaluation?.month ?? monthKey(now),
        remainingCentavos: usage?.remainingCentavos,
        existingMandateId: existingReservation?.mandateId,
        existingProviderId: existingReservation?.providerId,
        existingAmountCentavos: existingReservation?.amountCentavos,
      },
    });
    return {
      status: 'blocked',
      reason,
      message: BLOCK_MESSAGES[reason],
      mandateId: input.mandateId,
      taskId: input.taskId,
      toolUseId: input.toolUseId,
      providerId: input.providerId,
      amountCentavos: input.amountCentavos,
      month: evaluation?.month ?? monthKey(now),
      remainingCentavos: usage?.remainingCentavos,
      monthlyCapCentavos: mandate?.monthlyCapCentavos,
      existingReservation,
    };
  }

  private async record(ctx: TenantContext, now: Date, event: AuditEventInput): Promise<void> {
    await this.audit.append({
      id: randomUUID(),
      companyId: ctx.companyId,
      actorId: ctx.actorId ?? 'local-user',
      createdAt: now.toISOString(),
      ...event,
    });
  }

  private async getMandateOrThrow(companyId: string, mandateId: string): Promise<Mandate> {
    const mandate = await this.mandates.get(companyId, mandateId);
    if (!mandate) {
      throw new NotFoundError('MANDATE_NOT_FOUND', 'Mandato não encontrado para esta empresa.');
    }
    return mandate;
  }
}
