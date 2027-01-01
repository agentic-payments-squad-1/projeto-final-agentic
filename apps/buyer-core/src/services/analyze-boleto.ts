import type {
  AnalyzeBoletoInput,
  AnalyzeBoletoResponse,
  Classification,
  NormalizedBoleto,
} from '../domain/boleto';
import { parseLinhaDigitavel } from '../parser/febraban';
import type { BuyerRepository, RecipientLookup } from '../ports/buyer-repository';

export interface AnalyzeBoletoDependencies {
  repository: BuyerRepository;
  recipientLookup: RecipientLookup;
  /** Relógio injetável para desempatar o fator de vencimento em testes. */
  clock?: () => Date;
}

export interface FieldMismatch {
  campo: 'bancoCodigo' | 'valorCentavos' | 'vencimento';
  informado: string | number;
  extraido: string | number | null;
}

export class BoletoInputMismatchError extends Error {
  constructor(public readonly mismatches: FieldMismatch[]) {
    super('Dados informados divergem da linha digitável');
    this.name = 'BoletoInputMismatchError';
  }
}

export type AnalyzeBoletoService = (
  companyId: string,
  input: AnalyzeBoletoInput,
) => AnalyzeBoletoResponse;

export function createAnalyzeBoletoService(
  deps: AnalyzeBoletoDependencies,
): AnalyzeBoletoService {
  const clock = deps.clock ?? (() => new Date());

  return (companyId: string, input: AnalyzeBoletoInput): AnalyzeBoletoResponse => {
    const parsed = parseLinhaDigitavel(input.linhaDigitavel, {
      referenceDate: clock(),
    });

    if (parsed.valid) {
      const mismatches: FieldMismatch[] = [];

      if (input.bancoCodigo !== undefined && input.bancoCodigo !== parsed.bancoCodigo) {
        mismatches.push({
          campo: 'bancoCodigo',
          informado: input.bancoCodigo,
          extraido: parsed.bancoCodigo,
        });
      }
      if (input.valorCentavos !== undefined && input.valorCentavos !== parsed.valorCentavos) {
        mismatches.push({
          campo: 'valorCentavos',
          informado: input.valorCentavos,
          extraido: parsed.valorCentavos,
        });
      }
      if (input.vencimento !== undefined && input.vencimento !== parsed.vencimento) {
        mismatches.push({
          campo: 'vencimento',
          informado: input.vencimento,
          extraido: parsed.vencimento,
        });
      }

      if (mismatches.length > 0) {
        throw new BoletoInputMismatchError(mismatches);
      }
    }

    const paidRecord = deps.repository.findPaidBoleto(companyId, parsed.linhaDigitavel);
    const cnpjQueRecebe = deps.recipientLookup.findCnpjQueRecebe(parsed.linhaDigitavel);

    const reasons: string[] = [];
    if (!parsed.valid) {
      reasons.push('LINHA_DIGITAVEL_INVALIDA');
    }
    if (paidRecord) {
      reasons.push('BOLETO_JA_PAGO');
    }

    // A triagem completa (issue #15) completará "Pode pagar"/"Confirmar antes";
    // aqui só fechamos o que já é determinístico: linha inválida ou já paga.
    const classification: Classification | null = reasons.length > 0 ? 'Não pagar' : null;

    const boleto: NormalizedBoleto = {
      source: input.source,
      linhaDigitavel: parsed.linhaDigitavel,
      beneficiarioNome: input.beneficiarioNome,
      beneficiarioCnpj: input.beneficiarioCnpj.replace(/\D/g, ''),
      bancoCodigo: parsed.bancoCodigo,
      valorCentavos: parsed.valorCentavos,
      vencimento: parsed.vencimento,
      categoriaServico: input.categoriaServico ?? null,
    };

    return {
      boleto,
      parsed,
      cnpjQueRecebe,
      paid: {
        isPaid: Boolean(paidRecord),
        paidAt: paidRecord?.paidAt ?? null,
        paymentId: paidRecord?.paymentId ?? null,
      },
      classification,
      reasons,
    };
  };
}
