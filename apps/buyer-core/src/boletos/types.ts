import type { AnalyzeBoletoResponse } from '../domain/boleto';
import type {
  DecisionAuditEvent,
  DecisionSnapshot,
  DecisionStatus,
  TriageStatus,
} from '../decisions/types';
import type { TenantContext } from '../tenant/tenant-context';

export interface BoletoRecord {
  companyId: string;
  linhaDigitavel: string;
  source: string;
  beneficiarioNome: string;
  beneficiarioCnpj: string;
  bancoCodigo: string | null;
  valorCentavos: number | null;
  vencimento: string | null;
  categoriaServico: string | null;
  incluidoPor: string | null;
  incluidoEm: string;
  analise: AnalyzeBoletoResponse | null;
  analisadoEm: string | null;
  triageStatus: TriageStatus | null;
  triageMotivo: string | null;
}

export interface BoletoTriageView {
  status: TriageStatus;
  motivo: string;
  analisadoEm: string;
}

export interface BoletoDecisionView extends DecisionSnapshot {
  triageStatus: TriageStatus | null;
}

export interface BoletoView {
  companyId: string;
  linhaDigitavel: string;
  source: string;
  beneficiarioNome: string;
  beneficiarioCnpj: string;
  bancoCodigo: string | null;
  valorCentavos: number | null;
  vencimento: string | null;
  categoriaServico: string | null;
  incluidoPor: string | null;
  incluidoEm: string;
  triagem: BoletoTriageView | null;
  decisao: BoletoDecisionView;
}

export interface BoletoDetailView extends BoletoView {
  analise: AnalyzeBoletoResponse | null;
  auditoria: DecisionAuditEvent[];
}

export interface LoteView {
  boletos: BoletoView[];
  verificadoAs: string | null;
}

export interface IngestBoletoInput {
  source?: string;
  linhaDigitavel: string;
  beneficiarioNome: string;
  beneficiarioCnpj: string;
  categoriaServico?: string | null;
}

export interface BoletoListFilter {
  status?: TriageStatus;
  decisao?: DecisionStatus;
  source?: string;
  search?: string;
}

export interface IngestBoletoResult {
  boleto: BoletoView;
}

export type BoletoTenant = TenantContext;
