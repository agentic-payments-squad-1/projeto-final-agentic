import {
  createInMemoryDecisionSystem,
  type DecisionContext,
  type DecisionService,
  type InMemoryDecisionAuditStore,
  type InMemoryDecisionIdempotencyStore,
  type InMemoryDecisionRepository,
  type InMemoryTriageLookup,
  type TriageResult,
} from '../../src/decisions';

export const COMPANY_A = 'company-a';
export const COMPANY_B = 'company-b';
export const ACTOR_A = 'analyst-a';
export const ACTOR_B = 'analyst-b';

export const contextA: DecisionContext = { companyId: COMPANY_A, actorId: ACTOR_A };
export const contextB: DecisionContext = { companyId: COMPANY_B, actorId: ACTOR_B };

/** Identificador estável do boleto: linha digitável normalizada (47 dígitos). */
export const line = (n: number): string => String(n).padStart(47, '0');

export interface TestSystem {
  service: DecisionService;
  triage: InMemoryTriageLookup;
  repository: InMemoryDecisionRepository;
  audit: InMemoryDecisionAuditStore;
  idempotency: InMemoryDecisionIdempotencyStore;
}

export const createTestSystem = (
  seed: TriageResult[] = [],
  now?: () => Date,
): TestSystem => {
  const system = createInMemoryDecisionSystem({
    initialTriage: seed,
    now: now ?? (() => new Date('2026-12-30T12:00:00.000Z')),
  });
  return system;
};

export const triageOf = (
  companyId: string,
  linhaDigitavel: string,
  status: TriageResult['status'],
): TriageResult => ({ companyId, linhaDigitavel, status });

export const baseSeed = (): TriageResult[] => [
  triageOf(COMPANY_A, line(101), 'Pode pagar'),
  triageOf(COMPANY_A, line(102), 'Confirmar antes'),
  triageOf(COMPANY_A, line(103), 'Não pagar'),
  triageOf(COMPANY_A, line(104), 'Pode pagar'),
  triageOf(COMPANY_B, line(201), 'Pode pagar'),
];
