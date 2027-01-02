import type {
  BuyerRepository,
  PaidBoletoRecord,
  PayableBoleto,
  PaymentHistoryEntry,
  Supplier,
} from '../ports/buyer-repository';

export interface BuyerSeedData {
  suppliers: Supplier[];
  paymentHistory: PaymentHistoryEntry[];
  payableBoletos: PayableBoleto[];
  paidBoletos: PaidBoletoRecord[];
  recipients: Array<{ linhaDigitavel: string; cnpjQueRecebe: string }>;
}

const normalizeKey = (linhaDigitavel: string): string => linhaDigitavel.replace(/[\s.-]/g, '');

export class InMemoryBuyerRepository implements BuyerRepository {
  private readonly suppliersByTenant = new Map<string, Supplier[]>();
  private readonly historyByTenant = new Map<string, PaymentHistoryEntry[]>();
  private readonly payablesByTenant = new Map<string, PayableBoleto[]>();
  private readonly paidByTenant = new Map<string, Map<string, PaidBoletoRecord>>();

  constructor(seed: BuyerSeedData) {
    for (const supplier of seed.suppliers) {
      const list = this.suppliersByTenant.get(supplier.tenantId) ?? [];
      list.push({ ...supplier });
      this.suppliersByTenant.set(supplier.tenantId, list);
    }

    for (const entry of seed.paymentHistory) {
      const list = this.historyByTenant.get(entry.tenantId) ?? [];
      list.push({ ...entry });
      this.historyByTenant.set(entry.tenantId, list);
    }

    for (const payable of seed.payableBoletos) {
      const list = this.payablesByTenant.get(payable.tenantId) ?? [];
      list.push({ ...payable });
      this.payablesByTenant.set(payable.tenantId, list);
    }

    for (const paid of seed.paidBoletos) {
      const byLine = this.paidByTenant.get(paid.tenantId) ?? new Map<string, PaidBoletoRecord>();
      byLine.set(normalizeKey(paid.linhaDigitavel), { ...paid });
      this.paidByTenant.set(paid.tenantId, byLine);
    }
  }

  listSuppliers(tenantId: string): Supplier[] {
    return (this.suppliersByTenant.get(tenantId) ?? []).map((supplier) => ({ ...supplier }));
  }

  findSupplierByCnpj(tenantId: string, cnpj: string): Supplier | undefined {
    const normalizedCnpj = cnpj.replace(/\D/g, '');
    const found = (this.suppliersByTenant.get(tenantId) ?? []).find(
      (supplier) => supplier.cnpj === normalizedCnpj,
    );
    return found ? { ...found } : undefined;
  }

  listPaymentHistory(tenantId: string, supplierCnpj?: string): PaymentHistoryEntry[] {
    const normalizedCnpj = supplierCnpj?.replace(/\D/g, '');
    return (this.historyByTenant.get(tenantId) ?? [])
      .filter((entry) => !normalizedCnpj || entry.supplierCnpj === normalizedCnpj)
      .map((entry) => ({ ...entry }));
  }

  getAveragePaymentValueCentavos(tenantId: string, supplierCnpj: string): number | null {
    const history = this.listPaymentHistory(tenantId, supplierCnpj);
    if (history.length === 0) {
      return null;
    }
    const total = history.reduce((sum, entry) => sum + entry.valorCentavos, 0);
    return Math.round(total / history.length);
  }

  listPayableBoletos(tenantId: string): PayableBoleto[] {
    return (this.payablesByTenant.get(tenantId) ?? []).map((payable) => ({ ...payable }));
  }

  findPaidBoleto(tenantId: string, linhaDigitavel: string): PaidBoletoRecord | undefined {
    const found = this.paidByTenant.get(tenantId)?.get(normalizeKey(linhaDigitavel));
    return found ? { ...found } : undefined;
  }
}
