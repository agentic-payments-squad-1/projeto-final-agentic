import type { Comparison, TriageDecision, VerificationInfo } from '../triage/types';

export type Classification = 'Pode pagar' | 'Confirmar antes' | 'Não pagar';

export interface AnalyzeBoletoInput {
  source: string;
  linhaDigitavel: string;
  beneficiarioNome: string;
  beneficiarioCnpj: string;
  categoriaServico?: string | null;
  /**
   * Campos opcionais de conferência. Quando informados, precisam bater com o
   * que foi extraído da linha digitável; nunca substituem o parser.
   */
  bancoCodigo?: string;
  valorCentavos?: number;
  vencimento?: string;
}

export interface NormalizedBoleto {
  source: string;
  linhaDigitavel: string;
  beneficiarioNome: string;
  beneficiarioCnpj: string;
  bancoCodigo: string | null;
  valorCentavos: number | null;
  vencimento: string | null;
  categoriaServico: string | null;
}

export interface ParsedLinhaDigitavel {
  valid: boolean;
  linhaDigitavel: string;
  bancoCodigo: string | null;
  moeda: string | null;
  valorCentavos: number | null;
  vencimento: string | null;
  fatorVencimento: number | null;
  campoLivre: string | null;
  dvGeral: string | null;
  dvGeralCalculado: string | null;
  errors: string[];
}

export interface PaidBoletoInfo {
  isPaid: boolean;
  paidAt: string | null;
  paymentId: string | null;
}

export interface AnalyzeBoletoResponse {
  boleto: NormalizedBoleto;
  parsed: ParsedLinhaDigitavel;
  cnpjQueRecebe: string | null;
  paid: PaidBoletoInfo;
  /** Decisão final da triagem (REQUISITOS §6), mantida por compatibilidade. */
  classification: Classification;
  /** Códigos determinísticos de conferência (linha inválida, boleto já pago). */
  reasons: string[];
  decisao: TriageDecision;
  motivo: string;
  comparacao: Comparison;
  verificacaoPaga: VerificationInfo;
}
