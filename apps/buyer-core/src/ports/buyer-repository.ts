export interface Supplier {
  tenantId: string;
  nome: string;
  cnpj: string;
  bancoCodigo: string;
}

export interface PaymentHistoryEntry {
  tenantId: string;
  paymentId: string;
  supplierCnpj: string;
  linhaDigitavel: string;
  valorCentavos: number;
  paidAt: string;
}

export interface PayableBoleto {
  tenantId: string;
  linhaDigitavel: string;
  supplierCnpj: string;
  beneficiarioNome: string;
  valorCentavos: number;
  vencimento: string;
  categoriaServico: string;
}

export interface PaidBoletoRecord {
  tenantId: string;
  linhaDigitavel: string;
  paymentId: string;
  paidAt: string;
  valorCentavos: number;
}

export interface RecipientLookupEntry {
  linhaDigitavel: string;
  cnpjQueRecebe: string;
}

/**
 * Porta de leitura dos dados do tenant (ERP simulado). Implementações futuras
 * podem usar DynamoDB mantendo esta interface e sempre filtrando por tenantId.
 */
export interface BuyerRepository {
  listSuppliers(tenantId: string): Supplier[];
  findSupplierByCnpj(tenantId: string, cnpj: string): Supplier | undefined;
  listPaymentHistory(tenantId: string, supplierCnpj?: string): PaymentHistoryEntry[];
  getAveragePaymentValueCentavos(tenantId: string, supplierCnpj: string): number | null;
  listPayableBoletos(tenantId: string): PayableBoleto[];
  findPaidBoleto(tenantId: string, linhaDigitavel: string): PaidBoletoRecord | undefined;
}

/**
 * Base simulada de quem realmente recebe cada linha digitável (RF24).
 * Em produção viria do banco; por isso é global e não vem do corpo da requisição.
 */
export interface RecipientLookup {
  findCnpjQueRecebe(linhaDigitavel: string): string | null;
  listRecipients(): RecipientLookupEntry[];
}
