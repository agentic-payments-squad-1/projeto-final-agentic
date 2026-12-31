import type { BoletoRecord } from './types';

export interface BoletoRepositoryPort {
  get(companyId: string, linhaDigitavel: string): Promise<BoletoRecord | null>;
  listByCompany(companyId: string): Promise<BoletoRecord[]>;
  save(record: BoletoRecord): Promise<void>;
}
