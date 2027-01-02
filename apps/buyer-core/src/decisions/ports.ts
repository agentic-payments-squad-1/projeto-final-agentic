import type {
  BoletoDecisionState,
  DecisionAuditEvent,
  TriageResult,
} from './types';

export interface TriageLookupPort {
  get(companyId: string, linhaDigitavel: string): Promise<TriageResult | null>;
  listByCompany(companyId: string): Promise<TriageResult[]>;
  save(result: TriageResult): Promise<void>;
}

export interface DecisionRepositoryPort {
  get(companyId: string, linhaDigitavel: string): Promise<BoletoDecisionState | null>;
  save(state: BoletoDecisionState): Promise<void>;
  listByCompany(companyId: string): Promise<BoletoDecisionState[]>;
}

export type NewDecisionAuditEvent = Omit<DecisionAuditEvent, 'id'>;

export interface DecisionAuditStorePort {
  append(event: NewDecisionAuditEvent): Promise<DecisionAuditEvent>;
  listByBoleto(companyId: string, linhaDigitavel: string): Promise<DecisionAuditEvent[]>;
  listByCompany(companyId: string): Promise<DecisionAuditEvent[]>;
}

export interface StoredIdempotencyRecord {
  companyId: string;
  key: string;
  operation: string;
  fingerprint: string;
  result: unknown;
  storedAt: string;
}

export interface DecisionIdempotencyStorePort {
  get(companyId: string, key: string): Promise<StoredIdempotencyRecord | null>;
  put(record: StoredIdempotencyRecord): Promise<void>;
}
