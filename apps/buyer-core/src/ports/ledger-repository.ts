import type {
  MonthUsage,
  ReleaseReason,
  Reservation,
  ReservationState,
} from '../domain/ledger';

export interface ReserveLedgerInput {
  companyId: string;
  mandateId: string;
  month: string;
  monthlyCapCentavos: number;
  taskId: string;
  toolUseId: string;
  providerId: string;
  amountCentavos: number;
  now: Date;
}

export type ReserveLedgerResult =
  | { outcome: 'reserved'; reservation: Reservation }
  | { outcome: 'idempotent'; reservation: Reservation }
  | { outcome: 'blocked'; reason: 'MONTHLY_CAP_EXCEEDED' }
  | { outcome: 'blocked'; reason: 'IDEMPOTENCY_CONFLICT'; existing: Reservation };

export interface ReservationKey {
  companyId: string;
  taskId: string;
  toolUseId: string;
}

export interface MutateReservationInput extends ReservationKey {
  now: Date;
}

export interface ReleaseReservationInput extends MutateReservationInput {
  reason: ReleaseReason;
}

export type SettleLedgerResult =
  | { outcome: 'settled'; reservation: Reservation }
  | { outcome: 'already_settled'; reservation: Reservation }
  | { outcome: 'blocked'; reason: 'RESERVATION_NOT_FOUND' }
  | { outcome: 'blocked'; reason: 'RESERVATION_RELEASED'; reservation: Reservation };

export type ReleaseLedgerResult =
  | { outcome: 'released'; reservation: Reservation }
  | { outcome: 'already_released'; reservation: Reservation }
  | { outcome: 'blocked'; reason: 'RESERVATION_NOT_FOUND' }
  | { outcome: 'blocked'; reason: 'RESERVATION_ALREADY_SETTLED'; reservation: Reservation };

export interface ReservationFilter {
  mandateId?: string;
  month?: string;
  state?: ReservationState;
}

export interface LedgerRepository {
  reserve(input: ReserveLedgerInput): Promise<ReserveLedgerResult>;
  settle(input: MutateReservationInput): Promise<SettleLedgerResult>;
  release(input: ReleaseReservationInput): Promise<ReleaseLedgerResult>;
  getReservation(
    companyId: string,
    taskId: string,
    toolUseId: string,
  ): Promise<Reservation | undefined>;
  listReservations(companyId: string, filter?: ReservationFilter): Promise<Reservation[]>;
  getUsage(companyId: string, month: string, monthlyCapCentavos: number): Promise<MonthUsage>;
  applyMonthlyCap(
    companyId: string,
    month: string,
    monthlyCapCentavos: number,
    now: Date,
  ): Promise<void>;
}
