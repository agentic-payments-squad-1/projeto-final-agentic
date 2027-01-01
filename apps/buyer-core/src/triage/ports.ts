import type {
  CachedDossier,
  DossierQueryType,
  NormalizedBoleto,
  PaidVerificationResult,
  SupplierHistory,
  SupplierRecord,
  TriageResult,
  VerificationContext,
} from './types';

export interface Clock {
  now(): Date;
}

export interface BoletoLineValidator {
  isValid(linhaDigitavel: string): boolean;
}

export interface RecipientLookup {
  findByLinhaDigitavel(linhaDigitavel: string): Promise<string | null>;
}

export interface PaidBoletoLookup {
  isPaid(tenantId: string, linhaDigitavel: string): Promise<boolean>;
}

export interface SupplierLookup {
  findByCnpj(tenantId: string, cnpj: string): Promise<SupplierRecord | null>;
}

export interface SupplierHistoryLookup {
  findByCnpj(tenantId: string, cnpj: string): Promise<SupplierHistory | null>;
}

export interface DossierCache {
  get(tenantId: string, cnpj: string): Promise<CachedDossier | null>;
  set(tenantId: string, cnpj: string, entry: CachedDossier): Promise<void>;
}

export interface PaidVerificationRequest {
  tenantId: string;
  boleto: NormalizedBoleto;
  cnpj: string;
  motivo: string;
  contexto: VerificationContext;
  queryType: DossierQueryType;
}

export interface PaidVerificationPort {
  verify(request: PaidVerificationRequest): Promise<PaidVerificationResult | null>;
}

export interface TriageDependencies {
  clock: Clock;
  lineValidator: BoletoLineValidator;
  recipientLookup: RecipientLookup;
  paidBoletoLookup: PaidBoletoLookup;
  supplierLookup: SupplierLookup;
  historyLookup: SupplierHistoryLookup;
  dossierCache: DossierCache;
}

export interface AnalyzeBoletoDependencies extends TriageDependencies {
  paidVerification: PaidVerificationPort;
}

export type BoletoAnalyzer = (
  tenantId: string,
  boleto: NormalizedBoleto,
) => Promise<TriageResult>;
