import { z } from 'zod';
import { normalizeLinhaDigitavel } from '../parser/febraban';
import { validationError } from './errors';
import { DECISION_ACTIONS, TRIAGE_STATUSES } from './types';

export const MAX_LINHA_DIGITAVEL_LENGTH = 100;

export const LinhaDigitavelSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_LINHA_DIGITAVEL_LENGTH);

const IdempotencyKeySchema = z.string().trim().min(1).max(200);

export const ReleaseBatchBodySchema = z
  .object({
    linhasDigitaveis: z.array(LinhaDigitavelSchema).min(1).max(500).optional(),
    scope: z.literal('COMPANY').optional(),
    idempotencyKey: IdempotencyKeySchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasIds = value.linhasDigitaveis !== undefined;
    const hasScope = value.scope !== undefined;
    if (hasIds === hasScope) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['linhasDigitaveis'],
        message: 'Informe linhasDigitaveis ou scope COMPANY, mas não ambos',
      });
    }
  });

export const ReleaseBodySchema = z
  .object({
    justification: z.string().max(2000).optional(),
    idempotencyKey: IdempotencyKeySchema.optional(),
  })
  .strict();

export const HoldBodySchema = z
  .object({
    reason: z.string().max(2000).optional(),
    idempotencyKey: IdempotencyKeySchema.optional(),
  })
  .strict();

export const UndoBodySchema = z
  .object({
    reason: z.string().max(2000).optional(),
    idempotencyKey: IdempotencyKeySchema.optional(),
  })
  .strict();

export const DecisionHistoryQuerySchema = z.object({
  from: z.string().trim().min(1).max(64).optional(),
  to: z.string().trim().min(1).max(64).optional(),
  actorId: z.string().trim().min(1).max(200).optional(),
  action: z.enum(DECISION_ACTIONS).optional(),
  result: z.enum(TRIAGE_STATUSES).optional(),
  search: z.string().trim().max(300).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const parseBodySchema = <T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> => {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw validationError('Payload inválido', {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path,
        code: issue.code,
        message: issue.message,
      })),
    });
  }
  return parsed.data;
};

export const parseLinhaDigitavelParam = (raw: string | undefined): string => {
  if (typeof raw !== 'string') {
    throw validationError('linhaDigitavel é obrigatória', { linhaDigitavel: raw ?? null });
  }
  const normalized = normalizeLinhaDigitavel(raw.trim());
  if (!normalized || normalized.length > MAX_LINHA_DIGITAVEL_LENGTH) {
    throw validationError('linhaDigitavel inválida', { linhaDigitavel: raw });
  }
  return normalized;
};
