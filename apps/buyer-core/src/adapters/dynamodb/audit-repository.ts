import { PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { AuditEvent } from '../../domain/audit';
import type { AuditFilter, AuditRepository } from '../../ports/audit-repository';
import {
  auditSk,
  companyPk,
  STRIP_UNDEFINED,
  type DocumentClientLike,
} from './keys';

const toItem = (event: AuditEvent): Record<string, unknown> => ({
  pk: companyPk(event.companyId),
  sk: auditSk(event.createdAt, event.id),
  entityType: 'AUDIT',
  ...STRIP_UNDEFINED(event as unknown as Record<string, unknown>),
});

const fromItem = (item: Record<string, unknown>): AuditEvent => {
  const { pk: _pk, sk: _sk, entityType: _entityType, ...event } = item;
  return event as unknown as AuditEvent;
};

export class DynamoAuditRepository implements AuditRepository {
  constructor(
    private readonly client: DocumentClientLike,
    private readonly tableName: string,
  ) {}

  async append(event: AuditEvent): Promise<void> {
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: toItem(event),
      }),
    );
  }

  async list(companyId: string, filter: AuditFilter = {}): Promise<AuditEvent[]> {
    const events: AuditEvent[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const result = (await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: {
            ':pk': companyPk(companyId),
            ':prefix': 'AUDIT#',
          },
          ExclusiveStartKey: exclusiveStartKey,
        }),
      )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
      for (const item of result.Items ?? []) {
        events.push(fromItem(item));
      }
      exclusiveStartKey = result.LastEvaluatedKey;
    } while (exclusiveStartKey);

    return events
      .filter((event) => (filter.mandateId ? event.mandateId === filter.mandateId : true))
      .filter((event) => (filter.taskId ? event.taskId === filter.taskId : true))
      .filter((event) => (filter.toolUseId ? event.toolUseId === filter.toolUseId : true))
      .filter((event) => (filter.type ? event.type === filter.type : true))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }
}
