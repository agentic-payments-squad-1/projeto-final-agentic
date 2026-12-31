import { DECISIONS, type TriageDecision } from '../triage/types';

export const TRIAGE_STATUSES = [
  DECISIONS.podePagar,
  DECISIONS.confirmarAntes,
  DECISIONS.naoPagar,
] as const;

export type TriageStatus = TriageDecision;

export const DECISION_STATUSES = ['PENDING', 'RELEASED', 'HELD'] as const;

export type DecisionStatus = (typeof DECISION_STATUSES)[number];

export const DECISION_ACTIONS = ['RELEASE', 'HOLD', 'UNDO'] as const;

export type DecisionAction = (typeof DECISION_ACTIONS)[number];

/**
 * Contexto de decisão resolvido exclusivamente no servidor (tenant middleware).
 * O identificador do boleto é a linha digitável normalizada, alinhado ao
 * parser/triagem do #36/#15 (não há IDs numéricos no domínio do Buyer Core).
 */
export interface DecisionContext {
  companyId: string;
  actorId: string;
}

export interface TriageResult {
  linhaDigitavel: string;
  companyId: string;
  status: TriageStatus;
}

export interface DecisionSnapshot {
  status: DecisionStatus;
  justification: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface BoletoDecisionState extends DecisionSnapshot {
  companyId: string;
  linhaDigitavel: string;
  updatedAt: string;
}

export interface DecisionAuditEvent {
  id: string;
  companyId: string;
  linhaDigitavel: string;
  actorId: string;
  action: DecisionAction;
  reason: string | null;
  triageStatus: TriageStatus;
  previousStatus: DecisionStatus;
  newStatus: DecisionStatus;
  previousSnapshot: DecisionSnapshot;
  newSnapshot: DecisionSnapshot;
  occurredAt: string;
  targetEventId: string | null;
}

export type BatchRejectionReason =
  | 'TRIAGE_STATUS_NOT_RELEASABLE'
  | 'ALREADY_RELEASED'
  | 'BOLETO_HELD'
  | 'TRIAGE_NOT_FOUND'
  | 'INVALID_TRIAGE_STATUS';

export interface BatchReleaseRejected {
  linhaDigitavel: string;
  triageStatus: TriageStatus | null;
  currentStatus: DecisionStatus | null;
  reason: BatchRejectionReason;
  message: string;
}

export interface BatchReleaseResult {
  companyId: string;
  actorId: string;
  scope: 'BOLETO_IDS' | 'COMPANY';
  released: Array<{
    linhaDigitavel: string;
    triageStatus: TriageStatus;
    status: 'RELEASED';
    justification: string | null;
    auditEventId: string;
  }>;
  rejected: BatchReleaseRejected[];
  releasedCount: number;
  rejectedCount: number;
  idempotentReplay: boolean;
}

export type DecisionOutcome =
  | 'RELEASED'
  | 'HELD'
  | 'UNDONE'
  | 'ALREADY_RELEASED'
  | 'ALREADY_HELD';

export interface BoletoDecisionResult {
  companyId: string;
  linhaDigitavel: string;
  status: DecisionStatus;
  triageStatus: TriageStatus;
  justification: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  outcome: DecisionOutcome;
  changed: boolean;
  auditEventId: string | null;
  idempotentReplay: boolean;
}

export interface DecisionHistoryQuery {
  from?: string;
  to?: string;
  actorId?: string;
  action?: DecisionAction;
  result?: TriageStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface DecisionHistoryPage {
  companyId: string;
  events: DecisionAuditEvent[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  actors: string[];
  totals: Record<DecisionAction, number>;
}

export const isTriageStatus = (value: unknown): value is TriageStatus =>
  typeof value === 'string' && (TRIAGE_STATUSES as readonly string[]).includes(value);
