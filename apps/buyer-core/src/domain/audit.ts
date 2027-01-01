export type AuditEventType =
  | 'MANDATE_CREATED'
  | 'MANDATE_SIGNED'
  | 'MANDATE_REVOKED'
  | 'AUTHORIZATION_ALLOWED'
  | 'AUTHORIZATION_BLOCKED'
  | 'RESERVATION_CREATED'
  | 'RESERVATION_IDEMPOTENT'
  | 'RESERVATION_BLOCKED'
  | 'RESERVATION_SETTLED'
  | 'RESERVATION_RELEASED'
  | 'RESERVATION_SETTLE_BLOCKED'
  | 'RESERVATION_RELEASE_BLOCKED';

export type AuditOutcome =
  | 'ALLOWED'
  | 'BLOCKED'
  | 'CREATED'
  | 'SIGNED'
  | 'REVOKED'
  | 'RESERVED'
  | 'SETTLED'
  | 'RELEASED'
  | 'IDEMPOTENT';

export interface AuditEvent {
  id: string;
  companyId: string;
  type: AuditEventType;
  outcome: AuditOutcome;
  actorId: string;
  createdAt: string;
  mandateId?: string;
  mandateDigest?: string;
  taskId?: string;
  toolUseId?: string;
  providerId?: string;
  amountCentavos?: number;
  reason?: string;
  reservationId?: string;
  state?: string;
  metadata?: Record<string, unknown>;
}
