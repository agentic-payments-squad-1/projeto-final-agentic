import { z } from 'zod';
import { DECISION_STATUSES, TRIAGE_STATUSES } from '../decisions/types';

const cnpjSchema = z
  .string()
  .trim()
  .refine(
    (value) => /^[\d./-]+$/.test(value) && value.replace(/\D/g, '').length === 14,
    'beneficiarioCnpj deve conter 14 dígitos',
  )
  .transform((value) => value.replace(/\D/g, ''));

export const IngestBoletoRequestSchema = z
  .object({
    source: z.string().trim().min(1).max(100).optional(),
    linhaDigitavel: z.string().trim().min(1).max(100),
    beneficiarioNome: z.string().trim().min(1).max(300),
    beneficiarioCnpj: cnpjSchema,
    categoriaServico: z.string().trim().min(1).max(120).nullable().optional(),
  })
  .strict();

export const BoletoListQuerySchema = z.object({
  status: z.enum(TRIAGE_STATUSES).optional(),
  decisao: z.enum(DECISION_STATUSES).optional(),
  source: z.string().trim().min(1).max(100).optional(),
  search: z.string().trim().max(200).optional(),
});
