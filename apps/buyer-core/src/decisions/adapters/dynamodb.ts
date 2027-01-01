import { randomUUID } from 'node:crypto';
import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import {
  decisionAuditSk,
  decisionSk,
  companyPk,
  idempotencySk,
  isConditionalCheckFailed,
  triageSk,
  type DocumentClientLike,
} from '../../adapters/dynamodb/keys';
import { normalizeLinhaDigitavel } from '../../parser/febraban';
import { validationError } from '../errors';
import type {
  DecisionAuditStorePort,
  DecisionIdempotencyStorePort,
  DecisionRepositoryPort,
  NewDecisionAuditEvent,
  StoredIdempotencyRecord,
  TriageLookupPort,
} from '../ports';
import { DecisionService } from '../service';
import {
  isTriageStatus,
  type BoletoDecisionState,
  type DecisionAuditEvent,
  type TriageResult,
} from '../types';
import { MAX_LINHA_DIGITAVEL_LENGTH } from '../schemas';

const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const normalizeIdentifier = (value: string): string => {
  const normalized = normalizeLinhaDigitavel(value.trim());
  if (!normalized || normalized.length > MAX_LINHA_DIGITAVEL_LENGTH) {
    throw validationError('linhaDigitavel inválida');
  }
  return normalized;
};

const stripMeta = (item: Record<string, unknown>): Record<string, unknown> => {
  const { pk: _pk, sk: _sk, entityType: _entityType, ...rest } = item;
  return rest;
};

const queryAll = async (
  client: DocumentClientLike,
  tableName: string,
  companyId: string,
  prefix: string,
): Promise<Record<string, unknown>[]> => {
  const items: Record<string, unknown>[] = [];
  let exclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const result = (await client.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
        ExpressionAttributeValues: {
          ':pk': companyPk(companyId),
          ':prefix': prefix,
        },
        ExclusiveStartKey: exclusiveStartKey,
      }),
    )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
    items.push(...(result.Items ?? []));
    exclusiveStartKey = result.LastEvaluatedKey;
  } while (exclusiveStartKey);
  return items;
};

export class DynamoTriageLookup implements TriageLookupPort {
  constructor(
    private readonly client: DocumentClientLike,
    private readonly tableName: string,
  ) {}

  async get(companyId: string, linhaDigitavel: string): Promise<TriageResult | null> {
    if (!companyId) {
      return null;
    }
    const identifier = normalizeIdentifier(linhaDigitavel);
    const result = (await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { pk: companyPk(companyId), sk: triageSk(identifier) },
      }),
    )) as { Item?: Record<string, unknown> };
    if (!result.Item) {
      return null;
    }
    const item = stripMeta(result.Item);
    return {
      companyId: String(item.companyId),
      linhaDigitavel: String(item.linhaDigitavel),
      status: item.status as TriageResult['status'],
    };
  }

  async save(result: TriageResult): Promise<void> {
    if (!result.companyId?.trim()) {
      throw validationError('companyId é obrigatório');
    }
    const linhaDigitavel = normalizeIdentifier(result.linhaDigitavel);
    if (!isTriageStatus(result.status)) {
      throw validationError('status de triagem inválido');
    }
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          pk: companyPk(result.companyId),
          sk: triageSk(linhaDigitavel),
          entityType: 'TRIAGE',
          companyId: result.companyId,
          linhaDigitavel,
          status: result.status,
        },
      }),
    );
  }

  async listByCompany(companyId: string): Promise<TriageResult[]> {
    if (!companyId) {
      return [];
    }
    const items = await queryAll(this.client, this.tableName, companyId, 'TRIAGE#');
    return items
      .map((item) => stripMeta(item))
      .map((item) => ({
        companyId: String(item.companyId),
        linhaDigitavel: String(item.linhaDigitavel),
        status: item.status as TriageResult['status'],
      }))
      .sort((a, b) => a.linhaDigitavel.localeCompare(b.linhaDigitavel));
  }
}

export class DynamoDecisionRepository implements DecisionRepositoryPort {
  constructor(
    private readonly client: DocumentClientLike,
    private readonly tableName: string,
  ) {}

  async get(companyId: string, linhaDigitavel: string): Promise<BoletoDecisionState | null> {
    if (!companyId) {
      return null;
    }
    const identifier = normalizeIdentifier(linhaDigitavel);
    const result = (await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { pk: companyPk(companyId), sk: decisionSk(identifier) },
      }),
    )) as { Item?: Record<string, unknown> };
    if (!result.Item) {
      return null;
    }
    return stripMeta(result.Item) as unknown as BoletoDecisionState;
  }

  async save(state: BoletoDecisionState): Promise<void> {
    if (!state.companyId?.trim()) {
      throw validationError('companyId é obrigatório');
    }
    const linhaDigitavel = normalizeIdentifier(state.linhaDigitavel);
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          pk: companyPk(state.companyId),
          sk: decisionSk(linhaDigitavel),
          entityType: 'DECISION',
          ...cloneJson({ ...state, linhaDigitavel }),
        },
      }),
    );
  }

  async listByCompany(companyId: string): Promise<BoletoDecisionState[]> {
    if (!companyId) {
      return [];
    }
    const items = await queryAll(this.client, this.tableName, companyId, 'DECISION#');
    return items
      .map((item) => stripMeta(item) as unknown as BoletoDecisionState)
      .sort((a, b) => a.linhaDigitavel.localeCompare(b.linhaDigitavel));
  }
}

export class DynamoDecisionAuditStore implements DecisionAuditStorePort {
  constructor(
    private readonly client: DocumentClientLike,
    private readonly tableName: string,
  ) {}

  async append(event: NewDecisionAuditEvent): Promise<DecisionAuditEvent> {
    const linhaDigitavel = normalizeIdentifier(event.linhaDigitavel);
    const stored: DecisionAuditEvent = {
      ...cloneJson(event),
      linhaDigitavel,
      id: randomUUID(),
    };
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          pk: companyPk(stored.companyId),
          sk: decisionAuditSk(linhaDigitavel, stored.occurredAt, stored.id),
          entityType: 'DECISION_AUDIT',
          ...stored,
        },
      }),
    );
    return cloneJson(stored);
  }

  async listByBoleto(
    companyId: string,
    linhaDigitavel: string,
  ): Promise<DecisionAuditEvent[]> {
    if (!companyId) {
      return [];
    }
    const identifier = normalizeIdentifier(linhaDigitavel);
    const items = await queryAll(
      this.client,
      this.tableName,
      companyId,
      `DECISION_AUDIT#${encodeURIComponent(identifier)}#`,
    );
    return items
      .map((item) => stripMeta(item) as unknown as DecisionAuditEvent)
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
  }

  async listByCompany(companyId: string): Promise<DecisionAuditEvent[]> {
    if (!companyId) {
      return [];
    }
    const items = await queryAll(this.client, this.tableName, companyId, 'DECISION_AUDIT#');
    return items
      .map((item) => stripMeta(item) as unknown as DecisionAuditEvent)
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
  }
}

export class DynamoDecisionIdempotencyStore implements DecisionIdempotencyStorePort {
  constructor(
    private readonly client: DocumentClientLike,
    private readonly tableName: string,
  ) {}

  async get(companyId: string, key: string): Promise<StoredIdempotencyRecord | null> {
    if (!companyId) {
      return null;
    }
    const result = (await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { pk: companyPk(companyId), sk: idempotencySk(key) },
      }),
    )) as { Item?: Record<string, unknown> };
    if (!result.Item) {
      return null;
    }
    return stripMeta(result.Item) as unknown as StoredIdempotencyRecord;
  }

  async put(record: StoredIdempotencyRecord): Promise<void> {
    if (!record.companyId?.trim()) {
      throw validationError('companyId é obrigatório');
    }
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            pk: companyPk(record.companyId),
            sk: idempotencySk(record.key),
            entityType: 'IDEMPOTENCY',
            ...cloneJson(record),
          },
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      );
    } catch (error) {
      if (!isConditionalCheckFailed(error)) {
        throw error;
      }
    }
  }
}

export interface DynamoDecisionSystem {
  service: DecisionService;
  triage: DynamoTriageLookup;
  repository: DynamoDecisionRepository;
  audit: DynamoDecisionAuditStore;
  idempotency: DynamoDecisionIdempotencyStore;
}

export const createDynamoDecisionSystem = (
  client: DocumentClientLike,
  tableName: string,
  now?: () => Date,
): DynamoDecisionSystem => {
  const triage = new DynamoTriageLookup(client, tableName);
  const repository = new DynamoDecisionRepository(client, tableName);
  const audit = new DynamoDecisionAuditStore(client, tableName);
  const idempotency = new DynamoDecisionIdempotencyStore(client, tableName);
  const service = new DecisionService({
    triageLookup: triage,
    repository,
    auditStore: audit,
    idempotencyStore: idempotency,
    now,
  });
  return { service, triage, repository, audit, idempotency };
};
