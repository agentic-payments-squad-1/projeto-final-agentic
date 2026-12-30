import type { Centavos } from './money';

export type ReservationState = 'RESERVED' | 'SETTLED' | 'RELEASED';

export type ReleaseReason = 'BLOCKED' | 'TIMEOUT' | 'EXPIRED_NONCE' | 'CANCELLED' | 'OTHER';

export const RELEASE_REASONS: readonly ReleaseReason[] = [
  'BLOCKED',
  'TIMEOUT',
  'EXPIRED_NONCE',
  'CANCELLED',
  'OTHER',
];

export interface LedgerBucket {
  companyId: string;
  mandateId: string;
  month: string;
  monthlyCapCentavos: Centavos;
  reservedCentavos: Centavos;
  settledCentavos: Centavos;
  remainingCentavos: Centavos;
  updatedAt: string;
}

export interface MonthUsage {
  companyId: string;
  mandateId: string;
  month: string;
  monthlyCapCentavos: Centavos;
  reservedCentavos: Centavos;
  settledCentavos: Centavos;
  committedCentavos: Centavos;
  remainingCentavos: Centavos;
  updatedAt?: string;
}

export interface Reservation {
  id: string;
  companyId: string;
  mandateId: string;
  taskId: string;
  toolUseId: string;
  providerId: string;
  amountCentavos: Centavos;
  month: string;
  state: ReservationState;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  settledAt?: string;
  releasedAt?: string;
  releaseReason?: ReleaseReason;
}

export const monthKey = (date: Date): string => {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

export const isMonthKey = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

export const toMonthUsage = (bucket: LedgerBucket): MonthUsage => ({
  companyId: bucket.companyId,
  mandateId: bucket.mandateId,
  month: bucket.month,
  monthlyCapCentavos: bucket.monthlyCapCentavos,
  reservedCentavos: bucket.reservedCentavos,
  settledCentavos: bucket.settledCentavos,
  committedCentavos: bucket.reservedCentavos + bucket.settledCentavos,
  remainingCentavos: bucket.remainingCentavos,
  updatedAt: bucket.updatedAt,
});

export const emptyMonthUsage = (
  companyId: string,
  mandateId: string,
  month: string,
  monthlyCapCentavos: Centavos,
): MonthUsage => ({
  companyId,
  mandateId,
  month,
  monthlyCapCentavos,
  reservedCentavos: 0,
  settledCentavos: 0,
  committedCentavos: 0,
  remainingCentavos: monthlyCapCentavos,
});
