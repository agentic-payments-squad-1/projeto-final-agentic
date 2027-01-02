import type {
  DecisionAuditStorePort,
  DecisionIdempotencyStorePort,
  DecisionRepositoryPort,
  TriageLookupPort,
} from './ports';

export interface ServiceDependencies {
  triageLookup: TriageLookupPort;
  repository: DecisionRepositoryPort;
  auditStore: DecisionAuditStorePort;
  idempotencyStore: DecisionIdempotencyStorePort;
  now?: () => Date;
}
