import type { AuditEvent } from '../../domain/audit';
import type { AuditFilter, AuditRepository } from '../../ports/audit-repository';
import { clone } from './keyed-mutex';

export class InMemoryAuditRepository implements AuditRepository {
  private readonly events: AuditEvent[] = [];

  async append(event: AuditEvent): Promise<void> {
    this.events.push(clone(event));
  }

  async list(companyId: string, filter: AuditFilter = {}): Promise<AuditEvent[]> {
    return this.events
      .filter((event) => event.companyId === companyId)
      .filter((event) => (filter.mandateId ? event.mandateId === filter.mandateId : true))
      .filter((event) => (filter.taskId ? event.taskId === filter.taskId : true))
      .filter((event) => (filter.toolUseId ? event.toolUseId === filter.toolUseId : true))
      .filter((event) => (filter.type ? event.type === filter.type : true))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((event) => clone(event));
  }
}
