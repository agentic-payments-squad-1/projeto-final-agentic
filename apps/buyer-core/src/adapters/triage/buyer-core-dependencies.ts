import { parseLinhaDigitavel } from '../../parser/febraban';
import type { BuyerRepository, RecipientLookup } from '../../ports/buyer-repository';
import type {
  AnalyzeBoletoDependencies,
  DossierCache,
  PaidVerificationPort,
} from '../../triage/ports';
import type { SupplierHistory } from '../../triage/types';
import { InMemoryDossierCache } from '../in-memory/dossier-cache';

export interface BuyerCoreTriageAdapterInput {
  repository: BuyerRepository;
  recipientLookup: RecipientLookup;
  clock: () => Date;
  paidVerification?: PaidVerificationPort;
  dossierCache?: DossierCache;
}

const normalizeCnpj = (value: string): string => value.replace(/\D/g, '');

const noPaidVerification: PaidVerificationPort = {
  verify: async () => null,
};

export function createBuyerCoreTriageDependencies(
  input: BuyerCoreTriageAdapterInput,
): AnalyzeBoletoDependencies {
  const { repository, recipientLookup, clock } = input;

  return {
    clock: { now: () => clock() },
    lineValidator: {
      isValid: (linhaDigitavel) =>
        parseLinhaDigitavel(linhaDigitavel, { referenceDate: clock() }).valid,
    },
    recipientLookup: {
      findByLinhaDigitavel: async (linhaDigitavel) =>
        recipientLookup.findCnpjQueRecebe(linhaDigitavel),
    },
    paidBoletoLookup: {
      isPaid: async (tenantId, linhaDigitavel) =>
        Boolean(repository.findPaidBoleto(tenantId, linhaDigitavel)),
    },
    supplierLookup: {
      findByCnpj: async (tenantId, cnpj) => {
        const supplier = repository.findSupplierByCnpj(tenantId, cnpj);
        if (!supplier) {
          return null;
        }
        return {
          cnpj: normalizeCnpj(supplier.cnpj),
          nome: supplier.nome,
          bancoCodigo: supplier.bancoCodigo,
          expectedBilling: null,
        };
      },
    },
    historyLookup: {
      findByCnpj: async (tenantId, cnpj): Promise<SupplierHistory | null> => {
        const normalizedCnpj = normalizeCnpj(cnpj);
        const supplier = repository.findSupplierByCnpj(tenantId, normalizedCnpj);
        const history = repository.listPaymentHistory(tenantId, normalizedCnpj);
        const expectedBillings = repository
          .listPayableBoletos(tenantId)
          .filter((payable) => normalizeCnpj(payable.supplierCnpj) === normalizedCnpj)
          .map((payable) => ({
            valorCentavos: payable.valorCentavos,
            categoriaServico: payable.categoriaServico,
            vencimento: payable.vencimento,
          }));

        if (!supplier && history.length === 0 && expectedBillings.length === 0) {
          return null;
        }

        return {
          cnpj: normalizedCnpj,
          averageAmountCentavos: repository.getAveragePaymentValueCentavos(
            tenantId,
            normalizedCnpj,
          ),
          bancoCodigos: supplier ? [supplier.bancoCodigo] : [],
          expectedBillings,
        };
      },
    },
    dossierCache: input.dossierCache ?? new InMemoryDossierCache(),
    paidVerification: input.paidVerification ?? noPaidVerification,
  };
}
