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

export const CLOSED_MANDATE_TTL_MS = 30_000;
export const SAO_PAULO_TIME_ZONE = 'America/Sao_Paulo';

export interface LedgerBucket {
  companyId: string;
  month: string;
  monthlyCapCentavos: Centavos;
  reservedCentavos: Centavos;
  settledCentavos: Centavos;
  remainingCentavos: Centavos;
  updatedAt: string;
}

export interface MonthUsage {
  companyId: string;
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
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  settledAt?: string;
  releasedAt?: string;
  releaseReason?: ReleaseReason;
}

const monthFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SAO_PAULO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
});

export const monthKey = (date: Date): string => {
  const parts = monthFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  if (!year || !month) {
    throw new Error('Não foi possível calcular o mês em America/Sao_Paulo.');
  }
  return `${year}-${month}`;
};

export const isMonthKey = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export const parseValidUntil = (value: string): Date | undefined => {
  const trimmed = value.trim();
  const dateOnly = DATE_ONLY.exec(trimmed);
  if (dateOnly) {
    const [, yearRaw, monthRaw, dayRaw] = dateOnly;
    const year = Number(yearRaw);
    const month = Number(monthRaw);
    const day = Number(dayRaw);
    const calendarCheck = new Date(Date.UTC(year, month - 1, day));
    if (
      calendarCheck.getUTCFullYear() !== year ||
      calendarCheck.getUTCMonth() !== month - 1 ||
      calendarCheck.getUTCDate() !== day
    ) {
      return undefined;
    }
    const parsed = new Date(`${trimmed}T23:59:59.999-03:00`);
    return Number.isFinite(parsed.getTime()) ? parsed : undefined;
  }
  const parsed = new Date(trimmed);
  if (!Number.isFinite(parsed.getTime())) {
    return undefined;
  }
  return parsed;
};

export const sameReservationTerms = (
  reservation: Reservation,
  input: { mandateId: string; providerId: string; amountCentavos: Centavos },
): boolean =>
  reservation.mandateId === input.mandateId &&
  reservation.providerId === input.providerId &&
  reservation.amountCentavos === input.amountCentavos;

export const toMonthUsage = (bucket: LedgerBucket): MonthUsage => ({
  companyId: bucket.companyId,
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
  month: string,
  monthlyCapCentavos: Centavos,
): MonthUsage => ({
  companyId,
  month,
  monthlyCapCentavos,
  reservedCentavos: 0,
  settledCentavos: 0,
  committedCentavos: 0,
  remainingCentavos: monthlyCapCentavos,
});
