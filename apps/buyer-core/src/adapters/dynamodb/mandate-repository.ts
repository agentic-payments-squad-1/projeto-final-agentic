import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ConflictError } from '../../domain/errors';
import type { Mandate } from '../../domain/mandate';
import type { MandateRepository } from '../../ports/mandate-repository';
import {
  companyPk,
  isConditionalCheckFailed,
  mandateSk,
  STRIP_UNDEFINED,
  type DocumentClientLike,
} from './keys';

const toItem = (mandate: Mandate): Record<string, unknown> => ({
  pk: companyPk(mandate.companyId),
  sk: mandateSk(mandate.id),
  entityType: 'MANDATE',
  ...STRIP_UNDEFINED(mandate as unknown as Record<string, unknown>),
});

const fromItem = (item: Record<string, unknown>): Mandate => {
  const { pk: _pk, sk: _sk, entityType: _entityType, ...mandate } = item;
  return mandate as unknown as Mandate;
};

export class DynamoMandateRepository implements MandateRepository {
  constructor(
    private readonly client: DocumentClientLike,
    private readonly tableName: string,
  ) {}

  async create(mandate: Mandate): Promise<void> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: toItem(mandate),
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      );
    } catch (error) {
      if (isConditionalCheckFailed(error)) {
        throw new ConflictError('MANDATE_ALREADY_EXISTS', 'Mandato já existe.');
      }
      throw error;
    }
  }

  async get(companyId: string, mandateId: string): Promise<Mandate | undefined> {
    const result = (await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { pk: companyPk(companyId), sk: mandateSk(mandateId) },
      }),
    )) as { Item?: Record<string, unknown> };
    return result.Item ? fromItem(result.Item) : undefined;
  }

  async list(companyId: string): Promise<Mandate[]> {
    const items: Mandate[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const result = (await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: {
            ':pk': companyPk(companyId),
            ':prefix': 'MANDATE#',
          },
          ExclusiveStartKey: exclusiveStartKey,
        }),
      )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
      for (const item of result.Items ?? []) {
        items.push(fromItem(item));
      }
      exclusiveStartKey = result.LastEvaluatedKey;
    } while (exclusiveStartKey);

    return items.sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
  }

  async save(mandate: Mandate): Promise<void> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: toItem(mandate),
          ConditionExpression: 'attribute_exists(pk) AND #version = :expectedVersion',
          ExpressionAttributeNames: { '#version': 'version' },
          ExpressionAttributeValues: { ':expectedVersion': mandate.version - 1 },
        }),
      );
    } catch (error) {
      if (isConditionalCheckFailed(error)) {
        throw new ConflictError(
          'MANDATE_VERSION_CONFLICT',
          'Mandato foi alterado concorrentemente; recarregue o estado.',
        );
      }
      throw error;
    }
  }
}
