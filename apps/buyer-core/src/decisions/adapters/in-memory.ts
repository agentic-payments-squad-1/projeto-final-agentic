import { randomUUID } from 'node:crypto';
import { normalizeLinhaDigitavel } from '../../parser/febraban';
import type {
  BoletoDecisionState,
  DecisionAuditEvent,
  TriageResult,
} from '../types';
import type {
  DecisionAuditStorePort,
  DecisionIdempotencyStorePort,
  DecisionRepositoryPort,
  NewDecisionAuditEvent,
  StoredIdempotencyRecord,
  TriageLookupPort,
} from '../ports';
import { validationError } from '../errors';
import type { TriageStatus } from '../types';

const MAX_LINHA_DIGITAVEL_LENGTH = 100;

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const normalizeIdentifier = (value: unknown, field: string): string => {
  if (!isNonEmptyString(value)) {
    throw validationError(`${field} é obrigatória`);
  }
  const normalized = normalizeLinhaDigitavel(value.trim());
  if (!normalized || normalized.length > MAX_LINHA_DIGITAVEL_LENGTH) {
    throw validationError(`${field} inválida`);
  }
  return normalized;
};

const cloneState = (state: BoletoDecisionState): BoletoDecisionState => ({ ...state });

const cloneEvent = (event: DecisionAuditEvent): DecisionAuditEvent => ({
  ...event,
  previousSnapshot: { ...event.previousSnapshot },
  newSnapshot: { ...event.newSnapshot },
});

const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export class InMemoryTriageLookup implements TriageLookupPort {
  private readonly items = new Map<string, TriageResult>();

  constructor(initial: TriageResult[] = []) {
    this.seed(initial);
  }

  seed(results: TriageResult[]): void {
    for (const result of results) {
      this.set(result);
    }
  }

  set(result: TriageResult): void {
    if (!isNonEmptyString(result.companyId)) {
      throw validationError('companyId é obrigatório');
    }
    const linhaDigitavel = normalizeIdentifier(result.linhaDigitavel, 'linhaDigitavel');
    this.items.set(this.key(result.companyId, linhaDigitavel), {
      ...result,
      linhaDigitavel,
    });
  }

  async save(result: TriageResult): Promise<void> {
    this.set(result);
  }

  async get(companyId: string, linhaDigitavel: string): Promise<TriageResult | null> {
    if (!isNonEmptyString(companyId)) {
      return null;
    }
    const identifier = normalizeIdentifier(linhaDigitavel, 'linhaDigitavel');
    const result = this.items.get(this.key(companyId, identifier));
    return result ? { ...result } : null;
  }

  async listByCompany(companyId: string): Promise<TriageResult[]> {
    return Array.from(this.items.values())
      .filter((result) => result.companyId === companyId)
      .sort((a, b) => a.linhaDigitavel.localeCompare(b.linhaDigitavel))
      .map((result) => ({ ...result }));
  }

  private key(companyId: string, linhaDigitavel: string): string {
    return `${companyId}:${linhaDigitavel}`;
  }
}

export class InMemoryDecisionRepository implements DecisionRepositoryPort {
  private readonly states = new Map<string, BoletoDecisionState>();

  async get(companyId: string, linhaDigitavel: string): Promise<BoletoDecisionState | null> {
    if (!isNonEmptyString(companyId)) {
      return null;
    }
    const identifier = normalizeIdentifier(linhaDigitavel, 'linhaDigitavel');
    const state = this.states.get(this.key(companyId, identifier));
    return state ? cloneState(state) : null;
  }

  async save(state: BoletoDecisionState): Promise<void> {
    if (!isNonEmptyString(state.companyId)) {
      throw validationError('companyId é obrigatório');
    }
    const linhaDigitavel = normalizeIdentifier(state.linhaDigitavel, 'linhaDigitavel');
    this.states.set(this.key(state.companyId, linhaDigitavel), {
      ...cloneState(state),
      linhaDigitavel,
    });
  }

  async listByCompany(companyId: string): Promise<BoletoDecisionState[]> {
    return Array.from(this.states.values())
      .filter((state) => state.companyId === companyId)
      .sort((a, b) => a.linhaDigitavel.localeCompare(b.linhaDigitavel))
      .map(cloneState);
  }

  private key(companyId: string, linhaDigitavel: string): string {
    return `${companyId}:${linhaDigitavel}`;
  }
}

export class InMemoryDecisionAuditStore implements DecisionAuditStorePort {
  private readonly events: DecisionAuditEvent[] = [];

  async append(event: NewDecisionAuditEvent): Promise<DecisionAuditEvent> {
    const linhaDigitavel = normalizeIdentifier(event.linhaDigitavel, 'linhaDigitavel');
    const stored: DecisionAuditEvent = {
      ...event,
      linhaDigitavel,
      previousSnapshot: { ...event.previousSnapshot },
      newSnapshot: { ...event.newSnapshot },
      id: randomUUID(),
    };
    this.events.push(stored);
    return cloneEvent(stored);
  }

  async listByBoleto(
    companyId: string,
    linhaDigitavel: string,
  ): Promise<DecisionAuditEvent[]> {
    if (!isNonEmptyString(companyId)) {
      return [];
    }
    const identifier = normalizeIdentifier(linhaDigitavel, 'linhaDigitavel');
    return this.events
      .filter(
        (event) => event.companyId === companyId && event.linhaDigitavel === identifier,
      )
      .map(cloneEvent);
  }

  async listByCompany(companyId: string): Promise<DecisionAuditEvent[]> {
    if (!isNonEmptyString(companyId)) {
      return [];
    }
    return this.events
      .filter((event) => event.companyId === companyId)
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))
      .map(cloneEvent);
  }
}

export class InMemoryDecisionIdempotencyStore implements DecisionIdempotencyStorePort {
  private readonly records = new Map<string, StoredIdempotencyRecord>();

  async get(companyId: string, key: string): Promise<StoredIdempotencyRecord | null> {
    const record = this.records.get(this.mapKey(companyId, key));
    return record ? cloneJson(record) : null;
  }

  async put(record: StoredIdempotencyRecord): Promise<void> {
    this.records.set(this.mapKey(record.companyId, record.key), cloneJson(record));
  }

  private mapKey(companyId: string, key: string): string {
    return `${companyId}:${key}`;
  }
}

export type { TriageStatus };
