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
  /**
   * Preenchido apenas quando a fundação determinística já consegue classificar
   * como "Não pagar" (linha inválida ou boleto já pago). A triagem completa
   * (RN01-RN03, RF07/RF11/RF12/RF14) fica para a issue #15.
   */
  classification: Classification | null;
  reasons: string[];
}
