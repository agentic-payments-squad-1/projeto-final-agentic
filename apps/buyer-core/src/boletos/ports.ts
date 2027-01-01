import type { BoletoRecord } from './types';

export interface CreateBoletoResult {
  created: boolean;
  record: BoletoRecord;
}

export interface BoletoRepositoryPort {
  get(companyId: string, linhaDigitavel: string): Promise<BoletoRecord | null>;
  listByCompany(companyId: string): Promise<BoletoRecord[]>;
  create(record: BoletoRecord): Promise<CreateBoletoResult>;
  save(record: BoletoRecord): Promise<void>;
}
