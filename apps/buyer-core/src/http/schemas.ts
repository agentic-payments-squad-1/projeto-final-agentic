import { z } from 'zod';
import { SPENDING_HISTORY_TYPES } from '../services/spending-service';
import { RELEASE_REASONS } from '../domain/ledger';

const centavosSchema = z.number().int().positive();

const validDateString = z
  .string()
  .min(1)
  .refine((value) => Number.isFinite(Date.parse(value)), 'data inválida');

export const createMandateSchema = z
  .object({
    maxPerQueryCentavos: centavosSchema.optional(),
    monthlyCapCentavos: centavosSchema.optional(),
    allowedProviders: z.array(z.string().trim().min(1)).min(1).max(50),
    validUntil: validDateString,
  })
  .strict();

export const revokeMandateSchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const authorizeOrReserveSchema = z
  .object({
    mandateId: z.string().trim().min(1).max(200),
    taskId: z.string().trim().min(1).max(256),
    toolUseId: z.string().trim().min(1).max(256),
    providerId: z.string().trim().min(1).max(256),
    amountCentavos: centavosSchema,
  })
  .strict();

export const settleReservationSchema = z
  .object({
    taskId: z.string().trim().min(1).max(256),
    toolUseId: z.string().trim().min(1).max(256),
  })
  .strict();

export const releaseReservationSchema = z
  .object({
    taskId: z.string().trim().min(1).max(256),
    toolUseId: z.string().trim().min(1).max(256),
    reason: z.enum(RELEASE_REASONS as [string, ...string[]]).optional(),
  })
  .strict();

const auditTypeSchema = z.enum([
  'MANDATE_CREATED',
  'MANDATE_SIGNED',
  'MANDATE_REVOKED',
  'AUTHORIZATION_ALLOWED',
  'AUTHORIZATION_BLOCKED',
  'RESERVATION_CREATED',
  'RESERVATION_IDEMPOTENT',
  'RESERVATION_BLOCKED',
  'RESERVATION_SETTLED',
  'RESERVATION_RELEASED',
  'RESERVATION_SETTLE_BLOCKED',
  'RESERVATION_RELEASE_BLOCKED',
]);

export const auditQuerySchema = z.object({
  mandateId: z.string().min(1).optional(),
  taskId: z.string().min(1).optional(),
  toolUseId: z.string().min(1).optional(),
  type: auditTypeSchema.optional(),
});

export const ledgerQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
});

export const spendingQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  from: z.string().trim().min(1).max(64).optional(),
  to: z.string().trim().min(1).max(64).optional(),
  actorId: z.string().trim().min(1).max(200).optional(),
  type: z.enum(SPENDING_HISTORY_TYPES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
