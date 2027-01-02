import { dossierQueryTypeFor, normalizeCnpj, triageBoleto } from './engine';
import type { AnalyzeBoletoDependencies } from './ports';
import type { NormalizedBoleto, PaidVerificationResult, TriageResult } from './types';

type FlightStatus = 'verified' | 'unavailable' | 'incompatible';

interface FlightResult {
  status: FlightStatus;
  result: TriageResult;
}

const flightsByDependencies = new WeakMap<
  AnalyzeBoletoDependencies,
  Map<string, Promise<FlightResult>>
>();

const flightsFor = (
  deps: AnalyzeBoletoDependencies,
): Map<string, Promise<FlightResult>> => {
  let flights = flightsByDependencies.get(deps);
  if (!flights) {
    flights = new Map();
    flightsByDependencies.set(deps, flights);
  }
  return flights;
};

const unavailableResult = (firstPass: TriageResult): TriageResult => ({
  ...firstPass,
  verificacaoPaga: {
    ...firstPass.verificacaoPaga,
    deveComprar: false,
    motivoNaoComprar: 'não foi possível obter a verificação paga',
  },
});

const incompatibleResult = (result: TriageResult): TriageResult => ({
  ...result,
  verificacaoPaga: {
    ...result.verificacaoPaga,
    deveComprar: false,
    motivoNaoComprar: 'verificação paga retornou dossiê incompatível',
  },
});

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

  const flights = flightsFor(deps);
  const key = `${tenantId}\u0000${normalizeCnpj(cnpj)}`;
  const existing = flights.get(key);
  if (existing) {
    const flight = await existing.catch(() => null);
    if (!flight || flight.status === 'unavailable') {
      return unavailableResult(firstPass);
    }
    if (flight.status === 'incompatible') {
      return incompatibleResult(firstPass);
    }
    return analyzeBoleto(tenantId, boleto, deps);
  }

  const flight = Promise.resolve().then(async (): Promise<FlightResult> => {
    try {
      let outcome: PaidVerificationResult | null = null;
      try {
        outcome = await deps.paidVerification.verify({
          tenantId,
          boleto,
          cnpj,
          motivo: firstPass.verificacaoPaga.motivo,
          contexto: firstPass.verificacaoPaga.contexto,
          queryType: dossierQueryTypeFor(firstPass.verificacaoPaga.contexto.valorAlto),
        });
      } catch {
        outcome = null;
      }

      if (!outcome) {
        return { status: 'unavailable', result: unavailableResult(firstPass) };
      }

      const finalPass = await triageBoleto(tenantId, boleto, deps, {
        paidVerification: outcome,
      });

      if (finalPass.verificacaoPaga.deveComprar) {
        return { status: 'incompatible', result: incompatibleResult(finalPass) };
      }

      if (finalPass.verificacaoPaga.dossie.utilizado) {
        return { status: 'verified', result: finalPass };
      }

      return { status: 'incompatible', result: incompatibleResult(finalPass) };
    } finally {
      flights.delete(key);
    }
  });

  flights.set(key, flight);
  return (await flight).result;
};
