import {
  type AnalyzeBoletoDependencies,
  type CachedDossier,
  type DossierQueryType,
  type NormalizedBoleto,
  type PaidDossierResult,
  type PaidVerificationRequest,
  type PaidVerificationResult,
  type SupplierHistory,
  type SupplierRecord,
} from '../../src/triage/index';

export const TENANT = 'tenant-a';
export const OTHER_TENANT = 'tenant-b';
export const DAY_MS = 24 * 60 * 60 * 1000;
export const BASE_NOW = new Date('2026-12-30T12:00:00.000Z');
export const KNOWN_CNPJ = '12345678000199';
export const OTHER_CNPJ = '98765432000188';
export const BASE_LINE = '00190500954014481606906809350314337370000000100';

const normalizeCnpj = (value: string): string => value.replace(/\D/g, '');
const tenantKey = (tenantId: string, value: string): string => `${tenantId}::${value}`;

export interface HarnessOptions {
  now?: Date;
  lineValidator?: (linhaDigitavel: string) => boolean;
  recipients?: Record<string, string | null>;
  paidLines?: Array<{ tenantId: string; linhaDigitavel: string }>;
  suppliers?: Array<{ tenantId: string; supplier: SupplierRecord }>;
  histories?: Array<{ tenantId: string; history: SupplierHistory }>;
  cached?: Array<{
    tenantId: string;
    cnpj: string;
    dossier: PaidDossierResult;
    cachedAt: string;
    queryType?: DossierQueryType;
  }>;
  paidVerification?:
    | PaidVerificationResult
    | null
    | ((request: PaidVerificationRequest) => Promise<PaidVerificationResult | null> | PaidVerificationResult | null);
}

export interface Harness {
  clock: {
    now(): Date;
    set(date: Date): void;
    advance(ms: number): void;
  };
  deps: AnalyzeBoletoDependencies;
  cache: Map<string, CachedDossier>;
  state: {
    paidVerificationCalls: PaidVerificationRequest[];
    cacheGetCalls: Array<{ tenantId: string; cnpj: string }>;
    cacheSetCalls: Array<{ tenantId: string; cnpj: string; entry: CachedDossier }>;
    paidLookupCalls: Array<{ tenantId: string; linhaDigitavel: string }>;
  };
}

export const makeBoleto = (overrides: Partial<NormalizedBoleto> = {}): NormalizedBoleto => ({
  source: 'ERP',
  linhaDigitavel: BASE_LINE,
  beneficiarioNome: 'Fornecedor Exemplo Ltda',
  beneficiarioCnpj: KNOWN_CNPJ,
  bancoCodigo: '341',
  valorCentavos: 100_000,
  vencimento: '2027-01-15',
  categoriaServico: 'servicos',
  ...overrides,
});

export const supplierFor = (
  boleto: NormalizedBoleto,
  overrides: Partial<SupplierRecord> = {},
): SupplierRecord => ({
  cnpj: normalizeCnpj(boleto.beneficiarioCnpj),
  nome: boleto.beneficiarioNome,
  bancoCodigo: boleto.bancoCodigo,
  expectedBilling: {
    valorCentavos: boleto.valorCentavos,
    categoriaServico: boleto.categoriaServico,
    vencimento: boleto.vencimento,
  },
  ...overrides,
});

export const historyFor = (
  boleto: NormalizedBoleto,
  overrides: Partial<SupplierHistory> = {},
): SupplierHistory => ({
  cnpj: normalizeCnpj(boleto.beneficiarioCnpj),
  averageAmountCentavos: boleto.valorCentavos,
  bancoCodigos: [boleto.bancoCodigo],
  expectedBillings: [
    {
      valorCentavos: boleto.valorCentavos,
      categoriaServico: boleto.categoriaServico,
      vencimento: boleto.vencimento,
    },
  ],
  ...overrides,
});

export const createHarness = (options: HarnessOptions = {}): Harness => {
  let currentNow = options.now ?? new Date(BASE_NOW.getTime());
  const recipients = new Map(Object.entries(options.recipients ?? {}));
  const paidLines = new Set(
    (options.paidLines ?? []).map((item) => tenantKey(item.tenantId, item.linhaDigitavel)),
  );
  const suppliers = new Map(
    (options.suppliers ?? []).map((item) => [
      tenantKey(item.tenantId, normalizeCnpj(item.supplier.cnpj)),
      item.supplier,
    ]),
  );
  const histories = new Map(
    (options.histories ?? []).map((item) => [
      tenantKey(item.tenantId, normalizeCnpj(item.history.cnpj)),
      item.history,
    ]),
  );
  const cache = new Map<string, CachedDossier>();
  for (const item of options.cached ?? []) {
    cache.set(tenantKey(item.tenantId, normalizeCnpj(item.cnpj)), {
      dossier: item.dossier,
      cachedAt: item.cachedAt,
      queryType: item.queryType ?? 'full',
    });
  }

  const state: Harness['state'] = {
    paidVerificationCalls: [],
    cacheGetCalls: [],
    cacheSetCalls: [],
    paidLookupCalls: [],
  };

  const clock: Harness['clock'] = {
    now: () => currentNow,
    set: (date) => {
      currentNow = date;
    },
    advance: (ms) => {
      currentNow = new Date(currentNow.getTime() + ms);
    },
  };

  const deps: AnalyzeBoletoDependencies = {
    clock,
    lineValidator: {
      isValid: options.lineValidator ?? (() => true),
    },
    recipientLookup: {
      findByLinhaDigitavel: async (linhaDigitavel) => recipients.get(linhaDigitavel) ?? null,
    },
    paidBoletoLookup: {
      isPaid: async (tenantId, linhaDigitavel) => {
        state.paidLookupCalls.push({ tenantId, linhaDigitavel });
        return paidLines.has(tenantKey(tenantId, linhaDigitavel));
      },
    },
    supplierLookup: {
      findByCnpj: async (tenantId, cnpj) =>
        suppliers.get(tenantKey(tenantId, normalizeCnpj(cnpj))) ?? null,
    },
    historyLookup: {
      findByCnpj: async (tenantId, cnpj) =>
        histories.get(tenantKey(tenantId, normalizeCnpj(cnpj))) ?? null,
    },
    dossierCache: {
      get: async (tenantId, cnpj) => {
        state.cacheGetCalls.push({ tenantId, cnpj });
        return cache.get(tenantKey(tenantId, normalizeCnpj(cnpj))) ?? null;
      },
      set: async (tenantId, cnpj, entry) => {
        state.cacheSetCalls.push({ tenantId, cnpj, entry });
        cache.set(tenantKey(tenantId, normalizeCnpj(cnpj)), entry);
      },
    },
    paidVerification: {
      verify: async (request) => {
        state.paidVerificationCalls.push(request);
        if (typeof options.paidVerification === 'function') {
          return options.paidVerification(request);
        }
        return options.paidVerification ?? null;
      },
    },
  };

  return { clock, deps, cache, state };
};

export const createMatchedHarness = (
  boleto: NormalizedBoleto = makeBoleto(),
  options: HarnessOptions = {},
): Harness =>
  createHarness({
    recipients: { [boleto.linhaDigitavel]: boleto.beneficiarioCnpj },
    suppliers: [{ tenantId: TENANT, supplier: supplierFor(boleto) }],
    histories: [{ tenantId: TENANT, history: historyFor(boleto) }],
    ...options,
  });
