import { randomUUID } from 'node:crypto';
import {
  CLOSED_MANDATE_TTL_MS,
  emptyMonthUsage,
  toMonthUsage,
  type LedgerBucket,
  type MonthUsage,
  type Reservation,
} from '../../domain/ledger';
import type {
  LedgerRepository,
  MutateReservationInput,
  ReleaseLedgerResult,
  ReleaseReservationInput,
  ReservationFilter,
  ReserveLedgerInput,
  ReserveLedgerResult,
  SettleLedgerResult,
} from '../../ports/ledger-repository';
import { clone, KeyedMutex } from './keyed-mutex';

const bucketKey = (companyId: string, month: string): string => `${companyId}\u0000${month}`;

const reservationKey = (companyId: string, taskId: string, toolUseId: string): string =>
  `${companyId}\u0000${taskId}\u0000${toolUseId}`;

export class InMemoryLedgerRepository implements LedgerRepository {
  private readonly buckets = new Map<string, LedgerBucket>();
  private readonly reservations = new Map<string, Reservation>();
  private readonly mutex = new KeyedMutex();

  async reserve(input: ReserveLedgerInput): Promise<ReserveLedgerResult> {
    return this.mutex.runExclusive(input.companyId, () => {
      const rkey = reservationKey(input.companyId, input.taskId, input.toolUseId);
      const existing = this.reservations.get(rkey);
      if (existing) {
        const sameTerms =
          existing.mandateId === input.mandateId &&
          existing.providerId === input.providerId &&
          existing.amountCentavos === input.amountCentavos;
        if (!sameTerms) {
          return {
            outcome: 'blocked',
            reason: 'IDEMPOTENCY_CONFLICT',
            existing: clone(existing),
          };
        }
        if (existing.state === 'RESERVED' || existing.state === 'SETTLED') {
          return { outcome: 'idempotent', reservation: clone(existing) };
        }
      }

      const nowIso = input.now.toISOString();
      const bkey = bucketKey(input.companyId, input.month);
      const bucket = this.buckets.get(bkey) ?? {
        companyId: input.companyId,
        month: input.month,
        monthlyCapCentavos: input.monthlyCapCentavos,
        reservedCentavos: 0,
        settledCentavos: 0,
        remainingCentavos: input.monthlyCapCentavos,
        updatedAt: nowIso,
      };

      if (bucket.remainingCentavos < input.amountCentavos) {
        return { outcome: 'blocked', reason: 'MONTHLY_CAP_EXCEEDED' };
      }

      bucket.reservedCentavos += input.amountCentavos;
      bucket.remainingCentavos -= input.amountCentavos;
      bucket.updatedAt = nowIso;
      this.buckets.set(bkey, bucket);

      const reservation: Reservation = {
        id: existing?.id ?? randomUUID(),
        companyId: input.companyId,
        mandateId: input.mandateId,
        taskId: input.taskId,
        toolUseId: input.toolUseId,
        providerId: input.providerId,
        amountCentavos: input.amountCentavos,
        month: input.month,
        state: 'RESERVED',
        attempts: existing ? existing.attempts + 1 : 1,
        expiresAt: new Date(input.now.getTime() + CLOSED_MANDATE_TTL_MS).toISOString(),
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      this.reservations.set(rkey, reservation);

      return { outcome: 'reserved', reservation: clone(reservation) };
    });
  }

  async settle(input: MutateReservationInput): Promise<SettleLedgerResult> {
    return this.mutex.runExclusive(input.companyId, () => {
      const rkey = reservationKey(input.companyId, input.taskId, input.toolUseId);
      const existing = this.reservations.get(rkey);
      if (!existing) {
        return { outcome: 'blocked', reason: 'RESERVATION_NOT_FOUND' };
      }
      if (existing.state === 'SETTLED') {
        return { outcome: 'already_settled', reservation: clone(existing) };
      }
      if (existing.state === 'RELEASED') {
        return {
          outcome: 'blocked',
          reason: 'RESERVATION_RELEASED',
          reservation: clone(existing),
        };
      }

      const bkey = bucketKey(existing.companyId, existing.month);
      const bucket = this.buckets.get(bkey);
      if (!bucket) {
        throw new Error('Ledger bucket missing for reservation');
      }

      const nowIso = input.now.toISOString();
      bucket.reservedCentavos -= existing.amountCentavos;
      bucket.settledCentavos += existing.amountCentavos;
      bucket.updatedAt = nowIso;

      const updated: Reservation = {
        ...existing,
        state: 'SETTLED',
        settledAt: nowIso,
        updatedAt: nowIso,
      };
      this.reservations.set(rkey, updated);
      return { outcome: 'settled', reservation: clone(updated) };
    });
  }

  async release(input: ReleaseReservationInput): Promise<ReleaseLedgerResult> {
    return this.mutex.runExclusive(input.companyId, () => {
      const rkey = reservationKey(input.companyId, input.taskId, input.toolUseId);
      const existing = this.reservations.get(rkey);
      if (!existing) {
        return { outcome: 'blocked', reason: 'RESERVATION_NOT_FOUND' };
      }
      if (existing.state === 'RELEASED') {
        return { outcome: 'already_released', reservation: clone(existing) };
      }
      if (existing.state === 'SETTLED') {
        return {
          outcome: 'blocked',
          reason: 'RESERVATION_ALREADY_SETTLED',
          reservation: clone(existing),
        };
      }

      const bkey = bucketKey(existing.companyId, existing.month);
      const bucket = this.buckets.get(bkey);
      if (!bucket) {
        throw new Error('Ledger bucket missing for reservation');
      }

      const nowIso = input.now.toISOString();
      bucket.reservedCentavos -= existing.amountCentavos;
      bucket.remainingCentavos += existing.amountCentavos;
      bucket.updatedAt = nowIso;

      const updated: Reservation = {
        ...existing,
        state: 'RELEASED',
        releasedAt: nowIso,
        releaseReason: input.reason,
        updatedAt: nowIso,
      };
      this.reservations.set(rkey, updated);
      return { outcome: 'released', reservation: clone(updated) };
    });
  }

  async getReservation(
    companyId: string,
    taskId: string,
    toolUseId: string,
  ): Promise<Reservation | undefined> {
    const existing = this.reservations.get(reservationKey(companyId, taskId, toolUseId));
    return existing ? clone(existing) : undefined;
  }

  async listReservations(
    companyId: string,
    filter: ReservationFilter = {},
  ): Promise<Reservation[]> {
    return Array.from(this.reservations.values())
      .filter((reservation) => reservation.companyId === companyId)
      .filter((reservation) =>
        filter.mandateId ? reservation.mandateId === filter.mandateId : true,
      )
      .filter((reservation) => (filter.month ? reservation.month === filter.month : true))
      .filter((reservation) => (filter.state ? reservation.state === filter.state : true))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((reservation) => clone(reservation));
  }

  async getUsage(
    companyId: string,
    month: string,
    monthlyCapCentavos: number,
  ): Promise<MonthUsage> {
    const bucket = this.buckets.get(bucketKey(companyId, month));
    return bucket
      ? toMonthUsage(clone(bucket))
      : emptyMonthUsage(companyId, month, monthlyCapCentavos);
  }

  async applyMonthlyCap(
    companyId: string,
    month: string,
    monthlyCapCentavos: number,
    now: Date,
  ): Promise<void> {
    const bkey = bucketKey(companyId, month);
    const bucket = this.buckets.get(bkey);
    if (!bucket) {
      return;
    }
    bucket.monthlyCapCentavos = monthlyCapCentavos;
    bucket.remainingCentavos = Math.max(
      0,
      monthlyCapCentavos - bucket.reservedCentavos - bucket.settledCentavos,
    );
    bucket.updatedAt = now.toISOString();
  }
}
