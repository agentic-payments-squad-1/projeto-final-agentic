import type { BoletoRepositoryPort, CreateBoletoResult } from '../ports';
import type { BoletoRecord } from '../types';

const keyOf = (companyId: string, linhaDigitavel: string): string =>
  `${companyId}\u0000${linhaDigitavel}`;

const clone = (record: BoletoRecord): BoletoRecord =>
  JSON.parse(JSON.stringify(record)) as BoletoRecord;

export class InMemoryBoletoRepository implements BoletoRepositoryPort {
  private readonly items = new Map<string, BoletoRecord>();

  async get(companyId: string, linhaDigitavel: string): Promise<BoletoRecord | null> {
    if (!companyId || !linhaDigitavel) {
      return null;
    }
    const record = this.items.get(keyOf(companyId, linhaDigitavel));
    return record ? clone(record) : null;
  }

  async listByCompany(companyId: string): Promise<BoletoRecord[]> {
    if (!companyId) {
      return [];
    }
    return Array.from(this.items.values())
      .filter((record) => record.companyId === companyId)
      .sort(
        (a, b) =>
          b.incluidoEm.localeCompare(a.incluidoEm) ||
          a.linhaDigitavel.localeCompare(b.linhaDigitavel),
      )
      .map(clone);
  }

  async create(record: BoletoRecord): Promise<CreateBoletoResult> {
    const key = keyOf(record.companyId, record.linhaDigitavel);
    const existing = this.items.get(key);
    if (existing) {
      return { created: false, record: clone(existing) };
    }
    this.items.set(key, clone(record));
    return { created: true, record: clone(record) };
  }

  async save(record: BoletoRecord): Promise<void> {
    this.items.set(keyOf(record.companyId, record.linhaDigitavel), clone(record));
  }
}
