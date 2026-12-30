import { triageBoleto } from './engine';
import type { AnalyzeBoletoDependencies } from './ports';
import type { NormalizedBoleto, PaidVerificationResult, TriageResult } from './types';

export const analyzeBoleto = async (
  tenantId: string,
  boleto: NormalizedBoleto,
  deps: AnalyzeBoletoDependencies,
): Promise<TriageResult> => {
  const firstPass = await triageBoleto(tenantId, boleto, deps);
  if (!firstPass.verificacaoPaga.deveComprar) {
    return firstPass;
  }

  const cnpj = firstPass.comparacao.cnpjQueRecebe;
  if (!cnpj) {
    return firstPass;
  }

  let outcome: PaidVerificationResult | null = null;
  try {
    outcome = await deps.paidVerification.verify({
      tenantId,
      boleto,
      cnpj,
      motivo: firstPass.verificacaoPaga.motivo,
      contexto: firstPass.verificacaoPaga.contexto,
    });
  } catch {
    outcome = null;
  }

  if (!outcome) {
    return {
      ...firstPass,
      verificacaoPaga: {
        ...firstPass.verificacaoPaga,
        deveComprar: false,
        motivoNaoComprar: 'não foi possível obter a verificação paga',
      },
    };
  }

  const finalPass = await triageBoleto(tenantId, boleto, deps, {
    paidVerification: outcome,
  });

  if (finalPass.verificacaoPaga.deveComprar) {
    return {
      ...finalPass,
      verificacaoPaga: {
        ...finalPass.verificacaoPaga,
        deveComprar: false,
        motivoNaoComprar: 'verificação paga retornou dossiê incompatível',
      },
    };
  }

  return finalPass;
};
