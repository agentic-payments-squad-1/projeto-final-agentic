import type { AuditEvent, AuditEventType } from '../domain/audit';

export interface AuditFilter {
  mandateId?: string;
  taskId?: string;
  toolUseId?: string;
  type?: AuditEventType;
}

export interface AuditRepository {
  append(event: AuditEvent): Promise<void>;
  list(companyId: string, filter?: AuditFilter): Promise<AuditEvent[]>;
}
