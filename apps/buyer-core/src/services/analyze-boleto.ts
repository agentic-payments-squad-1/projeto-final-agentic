import { createBuyerCoreTriageDependencies } from '../adapters/triage/buyer-core-dependencies';
import type {
  AnalyzeBoletoInput,
  AnalyzeBoletoResponse,
  NormalizedBoleto,
} from '../domain/boleto';
import { parseLinhaDigitavel } from '../parser/febraban';
import type { BuyerRepository, RecipientLookup } from '../ports/buyer-repository';
import { analyzeBoleto as runTriage, type DossierCache, type PaidVerificationPort } from '../triage';

export interface AnalyzeBoletoDependencies {
  repository: BuyerRepository;
  recipientLookup: RecipientLookup;
  /** Relógio injetável para desempatar o fator de vencimento em testes. */
  clock?: () => Date;
  paidVerification?: PaidVerificationPort;
  dossierCache?: DossierCache;
  /** Persiste o resultado da análise (lote/triagem/decisões). */
  recordAnalysis?: (
    companyId: string,
    response: AnalyzeBoletoResponse,
  ) => Promise<void>;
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
) => Promise<AnalyzeBoletoResponse>;

export function createAnalyzeBoletoService(
  deps: AnalyzeBoletoDependencies,
): AnalyzeBoletoService {
  const clock = deps.clock ?? (() => new Date());
  const triageDeps = createBuyerCoreTriageDependencies({
    repository: deps.repository,
    recipientLookup: deps.recipientLookup,
    clock,
    paidVerification: deps.paidVerification,
    dossierCache: deps.dossierCache,
  });

  return async (companyId: string, input: AnalyzeBoletoInput): Promise<AnalyzeBoletoResponse> => {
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
    const beneficarioCnpjNormalizado = input.beneficiarioCnpj.replace(/\D/g, '');
    const boleto: NormalizedBoleto = {
      source: input.source,
      linhaDigitavel: parsed.linhaDigitavel,
      beneficiarioNome: input.beneficiarioNome,
      beneficiarioCnpj: beneficarioCnpjNormalizado,
      bancoCodigo: parsed.bancoCodigo,
      valorCentavos: parsed.valorCentavos,
      vencimento: parsed.vencimento,
      categoriaServico: input.categoriaServico ?? null,
    };

    const triageResult = await runTriage(
      companyId,
      {
        source: boleto.source,
        linhaDigitavel: boleto.linhaDigitavel,
        beneficiarioNome: boleto.beneficiarioNome,
        beneficiarioCnpj: boleto.beneficiarioCnpj,
        bancoCodigo: boleto.bancoCodigo ?? '',
        valorCentavos: boleto.valorCentavos ?? 0,
        vencimento: boleto.vencimento ?? '',
        categoriaServico: boleto.categoriaServico ?? '',
      },
      triageDeps,
    );

    const reasons: string[] = [];
    if (!parsed.valid) {
      reasons.push('LINHA_DIGITAVEL_INVALIDA');
    }
    if (paidRecord) {
      reasons.push('BOLETO_JA_PAGO');
    }

    const response: AnalyzeBoletoResponse = {
      boleto,
      parsed,
      cnpjQueRecebe: triageResult.comparacao.cnpjQueRecebe,
      paid: {
        isPaid: Boolean(paidRecord),
        paidAt: paidRecord?.paidAt ?? null,
        paymentId: paidRecord?.paymentId ?? null,
      },
      classification: triageResult.decisao,
      reasons,
      decisao: triageResult.decisao,
      motivo: triageResult.motivo,
      comparacao: triageResult.comparacao,
      verificacaoPaga: triageResult.verificacaoPaga,
    };
    if (deps.recordAnalysis) {
      await deps.recordAnalysis(companyId, response);
    }
    return response;
  };
}
