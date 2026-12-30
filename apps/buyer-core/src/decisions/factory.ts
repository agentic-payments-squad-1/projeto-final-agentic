import type { TriageResult } from './types';
import {
  InMemoryDecisionAuditStore,
  InMemoryDecisionIdempotencyStore,
  InMemoryDecisionRepository,
  InMemoryTriageLookup,
} from './adapters/in-memory';
import { DecisionService } from './service';

export interface InMemoryDecisionSystemOptions {
  initialTriage?: TriageResult[];
  now?: () => Date;
}

export interface InMemoryDecisionSystem {
  service: DecisionService;
  triage: InMemoryTriageLookup;
  repository: InMemoryDecisionRepository;
  audit: InMemoryDecisionAuditStore;
  idempotency: InMemoryDecisionIdempotencyStore;
}

export const createInMemoryDecisionSystem = (
  options: InMemoryDecisionSystemOptions = {},
): InMemoryDecisionSystem => {
  const triage = new InMemoryTriageLookup(options.initialTriage ?? []);
  const repository = new InMemoryDecisionRepository();
  const audit = new InMemoryDecisionAuditStore();
  const idempotency = new InMemoryDecisionIdempotencyStore();
  const service = new DecisionService({
    triageLookup: triage,
    repository,
    auditStore: audit,
    idempotencyStore: idempotency,
    now: options.now,
  });
  return { service, triage, repository, audit, idempotency };
};
