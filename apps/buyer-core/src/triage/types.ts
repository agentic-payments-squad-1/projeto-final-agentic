export const BUSINESS_RULES = {
  maxValueVariationPercent: 15,
  highValueThresholdCentavos: 1_000_000,
  minValueForPaidVerificationCentavos: 14_000,
  dossierCacheTtlDays: 30,
  dossierCacheTtlMs: 30 * 24 * 60 * 60 * 1000,
} as const;

export const DECISIONS = {
  podePagar: 'Pode pagar',
  confirmarAntes: 'Confirmar antes',
  naoPagar: 'Não pagar',
} as const;

export type TriageDecision = (typeof DECISIONS)[keyof typeof DECISIONS];

export interface NormalizedBoleto {
  source: string;
  linhaDigitavel: string;
  beneficiarioNome: string;
  beneficiarioCnpj: string;
  bancoCodigo: string;
  valorCentavos: number;
  vencimento: string;
  categoriaServico: string;
}

export interface ExpectedBilling {
  valorCentavos: number;
  categoriaServico?: string;
  vencimento?: string;
}

export interface SupplierRecord {
  cnpj: string;
  nome: string;
  bancoCodigo?: string;
  expectedBilling?: ExpectedBilling | null;
}

export interface SupplierHistory {
  cnpj: string;
  averageAmountCentavos: number | null;
  bancoCodigos: string[];
  expectedBillings?: ExpectedBilling[];
}

export type DossierRiskLevel = 'low' | 'high';

export type DossierQueryType = 'basic' | 'full';

export interface PaidDossierResult {
  cnpj: string;
  riskLevel: DossierRiskLevel;
  summary?: string;
  checkedAt?: string;
}

export interface PaidVerificationResult {
  dossier: PaidDossierResult;
  costCentavos: number;
}

export interface CachedDossier {
  dossier: PaidDossierResult;
  cachedAt: string;
  queryType: DossierQueryType;
}

export type DivergenceField = 'fornecedor' | 'banco' | 'valor' | 'cobrancaEsperada';

export interface Divergence {
  campo: DivergenceField;
  descricao: string;
  valorBoleto: string | number | null;
  valorEsperado: string | number | null;
}

export interface Comparison {
  cnpjImpresso: string;
  cnpjQueRecebe: string | null;
  cnpjConfere: boolean | null;
  fornecedor: {
    conhecido: boolean;
    nome: string | null;
  };
  banco: {
    informado: string;
    esperados: string[];
    confere: boolean | null;
  };
  valor: {
    informadoCentavos: number;
    mediaCentavos: number | null;
    variacaoPercentual: number | null;
    limitePercentual: number;
    dentroDoLimite: boolean | null;
    valorAlto: boolean;
  };
  cobrancaEsperada: {
    esperadas: ExpectedBilling[];
    confere: boolean | null;
  };
  divergencias: Divergence[];
}

export interface VerificationContext {
  fornecedorDesconhecido: boolean;
  divergente: boolean;
  valorAlto: boolean;
}

export interface VerificationInfo {
  necessaria: boolean;
  deveComprar: boolean;
  motivo: string;
  motivoNaoComprar: string | null;
  contexto: VerificationContext;
  cache: {
    consultado: boolean;
    utilizado: boolean;
    idadeDias: number | null;
  };
  dossie: {
    utilizado: boolean;
    origem: 'cache' | 'consulta' | null;
    risco: DossierRiskLevel | null;
  };
  custoCentavos: number;
}

export interface TriageResult {
  decisao: TriageDecision;
  motivo: string;
  comparacao: Comparison;
  verificacaoPaga: VerificationInfo;
}

export interface TriageOptions {
  paidVerification?: PaidVerificationResult | null;
}
