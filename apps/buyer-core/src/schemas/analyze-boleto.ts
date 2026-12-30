import { z } from 'zod';

export function normalizeCnpj(value: string): string {
  return value.replace(/\D/g, '');
}

const cnpjSchema = z
  .string()
  .trim()
  .refine(
    (value) => /^[\d./-]+$/.test(value) && normalizeCnpj(value).length === 14,
    'beneficiarioCnpj deve conter 14 dígitos',
  )
  .transform(normalizeCnpj);

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'vencimento deve estar no formato YYYY-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'vencimento inválido');

/**
 * Contrato de entrada do POST /v1/boletos/analyze (README, "Contratos para
 * congelar no Dia 1"). `strict()` rejeita campos desconhecidos — em especial
 * `cnpjQueRecebe` e `companyId`/`tenantId`, que nunca podem vir do cliente.
 *
 * `bancoCodigo`, `valorCentavos` e `vencimento` são opcionais e apenas
 * conferidos contra o parser; a linha digitável continua sendo a fonte de verdade.
 */
export const AnalyzeBoletoRequestSchema = z
  .object({
    source: z.string().trim().min(1, 'source é obrigatório'),
    linhaDigitavel: z.string().trim().min(1, 'linhaDigitavel é obrigatória'),
    beneficiarioNome: z.string().trim().min(1, 'beneficiarioNome é obrigatório'),
    beneficiarioCnpj: cnpjSchema,
    categoriaServico: z.string().trim().min(1).nullable().optional(),
    bancoCodigo: z
      .string()
      .trim()
      .regex(/^\d{3}$/, 'bancoCodigo deve ter 3 dígitos')
      .optional(),
    valorCentavos: z.number().int().positive().safe().optional(),
    vencimento: isoDateSchema.optional(),
  })
  .strict();

export type AnalyzeBoletoRequest = z.infer<typeof AnalyzeBoletoRequestSchema>;
