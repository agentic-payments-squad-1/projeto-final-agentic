import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { BoletoRepositoryPort, CreateBoletoResult } from '../../boletos/ports';
import type { BoletoRecord } from '../../boletos/types';
import { boletoSk, companyPk, isConditionalCheckFailed, type DocumentClientLike } from './keys';

const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const toItem = (record: BoletoRecord): Record<string, unknown> => ({
  pk: companyPk(record.companyId),
  sk: boletoSk(record.linhaDigitavel),
  entityType: 'BOLETO',
  ...cloneJson(record),
});

const fromItem = (item: Record<string, unknown>): BoletoRecord => {
  const { pk: _pk, sk: _sk, entityType: _entityType, ...record } = item;
  return record as unknown as BoletoRecord;
};

export class DynamoBoletoRepository implements BoletoRepositoryPort {
  constructor(
    private readonly client: DocumentClientLike,
    private readonly tableName: string,
  ) {}

  async get(companyId: string, linhaDigitavel: string): Promise<BoletoRecord | null> {
    if (!companyId || !linhaDigitavel) {
      return null;
    }
    const result = (await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { pk: companyPk(companyId), sk: boletoSk(linhaDigitavel) },
      }),
    )) as { Item?: Record<string, unknown> };
    return result.Item ? fromItem(result.Item) : null;
  }

  async listByCompany(companyId: string): Promise<BoletoRecord[]> {
    if (!companyId) {
      return [];
    }
    const records: BoletoRecord[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const result = (await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: {
            ':pk': companyPk(companyId),
            ':prefix': 'BOLETO#',
          },
          ExclusiveStartKey: exclusiveStartKey,
        }),
      )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
      for (const item of result.Items ?? []) {
        records.push(fromItem(item));
      }
      exclusiveStartKey = result.LastEvaluatedKey;
    } while (exclusiveStartKey);

    return records.sort(
      (a, b) =>
        b.incluidoEm.localeCompare(a.incluidoEm) ||
        a.linhaDigitavel.localeCompare(b.linhaDigitavel),
    );
  }

  async create(record: BoletoRecord): Promise<CreateBoletoResult> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: toItem(record),
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      );
      return { created: true, record: cloneJson(record) };
    } catch (error) {
      if (isConditionalCheckFailed(error)) {
        const existing = await this.get(record.companyId, record.linhaDigitavel);
        if (existing) {
          return { created: false, record: existing };
        }
      }
      throw error;
    }
  }

  async save(record: BoletoRecord): Promise<void> {
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: toItem(record),
      }),
    );
  }
}
