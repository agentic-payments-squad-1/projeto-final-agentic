import { describe, expect, it } from 'vitest';
import { DynamoAuditRepository } from '../src/adapters/dynamodb/audit-repository';
import { DynamoBoletoRepository } from '../src/adapters/dynamodb/boleto-repository';
import type { DocumentClientLike } from '../src/adapters/dynamodb/keys';
import { DynamoLedgerRepository } from '../src/adapters/dynamodb/ledger-repository';
import { DynamoMandateRepository } from '../src/adapters/dynamodb/mandate-repository';
import { BoletosService } from '../src/boletos/service';
import type { BoletoRecord } from '../src/boletos/types';
import {
  DynamoDecisionIdempotencyStore,
  createDynamoDecisionSystem,
} from '../src/decisions/adapters/dynamodb';
import type { Mandate } from '../src/domain/mandate';
import { ConflictError } from '../src/domain/errors';
import { seedLines } from '../src/seed/seed-data';

type Handler = (command: any) => any;

class FakeDocumentClient implements DocumentClientLike {
  readonly calls: Array<{ name: string; input: any }> = [];
  private readonly queue: Handler[];

  constructor(...handlers: Handler[]) {
    this.queue = [...handlers];
  }

  async send(command: any): Promise<any> {
    this.calls.push({ name: command.constructor.name, input: command.input });
    const handler = this.queue.shift();
    if (!handler) {
      throw new Error(`Chamada inesperada ao Dynamo: ${command.constructor.name}`);
    }
    return handler(command);
  }
}

const transactionCanceled = (reasons: Array<{ Code?: string }>) =>
  Object.assign(new Error('Transaction cancelled'), {
    name: 'TransactionCanceledException',
    CancellationReasons: reasons,
  });

const conditionalCheckFailed = () =>
  Object.assign(new Error('Conditional check failed'), {
    name: 'ConditionalCheckFailedException',
  });

const NOW = new Date('2026-12-30T12:00:00.000Z');

const reserveInput = {
  companyId: 'company-a',
  mandateId: 'mand-1',
  month: '2026-12',
  monthlyCapCentavos: 50000,
  taskId: 'task-1',
  toolUseId: 'tool-1',
  providerId: 'seller',
  amountCentavos: 1000,
  now: NOW,
};

const reservationItem = (overrides: Record<string, unknown> = {}) => ({
  pk: 'COMPANY#company-a',
  sk: 'RESERVATION#task-1#tool-1',
  entityType: 'RESERVATION',
  id: 'res-1',
  companyId: 'company-a',
  mandateId: 'mand-1',
  taskId: 'task-1',
  toolUseId: 'tool-1',
  providerId: 'seller',
  amountCentavos: 1000,
  month: '2026-12',
  state: 'RESERVED',
  attempts: 1,
  expiresAt: '2026-12-30T12:00:30.000Z',
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  ...overrides,
});

describe('DynamoLedgerRepository (escritas condicionais / ConditionExpression)', () => {
  it('reserva com TransactWrite condicional no saldo mensal e na idempotência', async () => {
    const client = new FakeDocumentClient(
      () => ({}),
      () => ({}),
    );
    const repo = new DynamoLedgerRepository(client, 'buyer-table');

    const result = await repo.reserve(reserveInput);

    expect(result.outcome).toBe('reserved');
    expect(client.calls.map((call) => call.name)).toEqual(['GetCommand', 'TransactWriteCommand']);
    const transact = client.calls[1].input;
    expect(transact.TransactItems).toHaveLength(2);

    const put = transact.TransactItems[0].Put;
    expect(put.ConditionExpression).toBe('attribute_not_exists(pk)');
    expect(put.Item.entityType).toBe('RESERVATION');
    expect(put.Item.sk).toBe('RESERVATION#task-1#tool-1');
    expect(put.Item.state).toBe('RESERVED');
    expect(put.Item.amountCentavos).toBe(1000);

    const update = transact.TransactItems[1].Update;
    expect(update.TableName).toBe('buyer-table');
    expect(update.Key.pk).toBe('COMPANY#company-a');
    expect(update.Key.sk).toBe('LEDGER#2026-12');
    expect(update.ConditionExpression).toBe(
      'attribute_not_exists(#remaining) OR #remaining >= :amount',
    );
    expect(update.ExpressionAttributeNames['#remaining']).toBe('remainingCentavos');
    expect(update.UpdateExpression).toContain(
      'remainingCentavos = if_not_exists(remainingCentavos, :cap) - :amount',
    );
    expect(update.UpdateExpression).toContain(
      'reservedCentavos = if_not_exists(reservedCentavos, :zero) + :amount',
    );
    expect(update.ExpressionAttributeValues).toMatchObject({
      ':cap': 50000,
      ':amount': 1000,
    });
  });

  it('traduz falha condicional do ledger em MONTHLY_CAP_EXCEEDED', async () => {
    const client = new FakeDocumentClient(
      () => ({}),
      () => {
        throw transactionCanceled([{ Code: 'None' }, { Code: 'ConditionalCheckFailed' }]);
      },
    );
    const repo = new DynamoLedgerRepository(client, 'buyer-table');

    const result = await repo.reserve(reserveInput);
    expect(result).toEqual({ outcome: 'blocked', reason: 'MONTHLY_CAP_EXCEEDED' });
  });

  it('traduz corrida no put da reserva em replay idempotente', async () => {
    const client = new FakeDocumentClient(
      () => ({}),
      () => {
        throw transactionCanceled([{ Code: 'ConditionalCheckFailed' }, { Code: 'None' }]);
      },
      () => ({ Item: reservationItem() }),
    );
    const repo = new DynamoLedgerRepository(client, 'buyer-table');

    const result = await repo.reserve(reserveInput);
    expect(result.outcome).toBe('idempotent');
    if (result.outcome === 'idempotent') {
      expect(result.reservation.id).toBe('res-1');
    }
    expect(client.calls[2].name).toBe('GetCommand');
  });

  it('detecta conflito de idempotência antes de escrever no ledger', async () => {
    const client = new FakeDocumentClient(() => ({
      Item: reservationItem({ amountCentavos: 900 }),
    }));
    const repo = new DynamoLedgerRepository(client, 'buyer-table');

    const result = await repo.reserve(reserveInput);
    expect(result).toMatchObject({ outcome: 'blocked', reason: 'IDEMPOTENCY_CONFLICT' });
    expect(client.calls).toHaveLength(1);
  });

  it('settle confirma a reserva com condição de estado e atualiza o ledger atomicamente', async () => {
    const client = new FakeDocumentClient(
      () => ({ Item: reservationItem() }),
      () => ({}),
    );
    const repo = new DynamoLedgerRepository(client, 'buyer-table');

    const result = await repo.settle({
      companyId: 'company-a',
      taskId: 'task-1',
      toolUseId: 'tool-1',
      now: NOW,
    });

    expect(result.outcome).toBe('settled');
    if (result.outcome === 'settled') {
      expect(result.reservation.state).toBe('SETTLED');
      expect(result.reservation.settledAt).toBe(NOW.toISOString());
    }

    const transact = client.calls[1].input;
    const reservationUpdate = transact.TransactItems[0].Update;
    const ledgerUpdate = transact.TransactItems[1].Update;
    expect(reservationUpdate.ConditionExpression).toBe('#state = :reserved');
    expect(reservationUpdate.ExpressionAttributeValues).toMatchObject({
      ':settled': 'SETTLED',
      ':reserved': 'RESERVED',
    });
    expect(ledgerUpdate.ConditionExpression).toBe(
      'attribute_exists(pk) AND reservedCentavos >= :amount',
    );
    expect(ledgerUpdate.UpdateExpression).toContain(
      'reservedCentavos = reservedCentavos - :amount',
    );
    expect(ledgerUpdate.UpdateExpression).toContain(
      'settledCentavos = settledCentavos + :amount',
    );
    expect(ledgerUpdate.Key.sk).toBe('LEDGER#2026-12');
  });

  it('release devolve o saldo com condição de estado e atualiza o ledger atomicamente', async () => {
    const client = new FakeDocumentClient(
      () => ({ Item: reservationItem() }),
      () => ({}),
    );
    const repo = new DynamoLedgerRepository(client, 'buyer-table');

    const result = await repo.release({
      companyId: 'company-a',
      taskId: 'task-1',
      toolUseId: 'tool-1',
      reason: 'EXPIRED_NONCE',
      now: NOW,
    });

    expect(result.outcome).toBe('released');
    if (result.outcome === 'released') {
      expect(result.reservation.state).toBe('RELEASED');
      expect(result.reservation.releaseReason).toBe('EXPIRED_NONCE');
    }

    const transact = client.calls[1].input;
    const reservationUpdate = transact.TransactItems[0].Update;
    const ledgerUpdate = transact.TransactItems[1].Update;
    expect(reservationUpdate.ConditionExpression).toBe('#state = :reserved');
    expect(reservationUpdate.ExpressionAttributeValues).toMatchObject({
      ':released': 'RELEASED',
      ':reason': 'EXPIRED_NONCE',
    });
    expect(ledgerUpdate.UpdateExpression).toContain(
      'remainingCentavos = remainingCentavos + :amount',
    );
    expect(ledgerUpdate.UpdateExpression).toContain(
      'reservedCentavos = reservedCentavos - :amount',
    );
  });

  it('settle/release são idempotentes para estados já finais', async () => {
    const settleClient = new FakeDocumentClient(() => ({
      Item: reservationItem({ state: 'SETTLED' }),
    }));
    const settleRepo = new DynamoLedgerRepository(settleClient, 'buyer-table');
    const alreadySettled = await settleRepo.settle({
      companyId: 'company-a',
      taskId: 'task-1',
      toolUseId: 'tool-1',
      now: NOW,
    });
    expect(alreadySettled.outcome).toBe('already_settled');
    expect(settleClient.calls).toHaveLength(1);

    const releaseClient = new FakeDocumentClient(() => ({
      Item: reservationItem({ state: 'SETTLED' }),
    }));
    const releaseRepo = new DynamoLedgerRepository(releaseClient, 'buyer-table');
    const blockedRelease = await releaseRepo.release({
      companyId: 'company-a',
      taskId: 'task-1',
      toolUseId: 'tool-1',
      reason: 'CANCELLED',
      now: NOW,
    });
    expect(blockedRelease).toMatchObject({
      outcome: 'blocked',
      reason: 'RESERVATION_ALREADY_SETTLED',
    });
  });

  it('applyMonthlyCap calcula o saldo no código e grava com condição de concorrência', async () => {
    const bucketItem = {
      pk: 'COMPANY#company-a',
      sk: 'LEDGER#2026-12',
      entityType: 'LEDGER',
      companyId: 'company-a',
      month: '2026-12',
      monthlyCapCentavos: 50000,
      reservedCentavos: 1000,
      settledCentavos: 2000,
      remainingCentavos: 47000,
      updatedAt: NOW.toISOString(),
    };
    const client = new FakeDocumentClient(
      () => ({ Item: bucketItem }),
      () => ({}),
    );
    const repo = new DynamoLedgerRepository(client, 'buyer-table');
    await repo.applyMonthlyCap('company-a', '2026-12', 30000, NOW);

    expect(client.calls.map((call) => call.name)).toEqual(['GetCommand', 'UpdateCommand']);
    expect(client.calls[0].input.ConsistentRead).toBe(true);
    expect(client.calls[1].input.Key).toEqual({
      pk: 'COMPANY#company-a',
      sk: 'LEDGER#2026-12',
    });
    expect(client.calls[1].input.UpdateExpression).toBe(
      'SET monthlyCapCentavos = :cap, remainingCentavos = :remaining, updatedAt = :now',
    );
    expect(client.calls[1].input.ConditionExpression).toBe(
      'attribute_exists(pk) AND reservedCentavos = :reserved AND settledCentavos = :settled',
    );
    expect(client.calls[1].input.ExpressionAttributeValues).toMatchObject({
      ':cap': 30000,
      ':remaining': 27000,
      ':reserved': 1000,
      ':settled': 2000,
    });

    const missingClient = new FakeDocumentClient(() => ({ Item: undefined }));
    const missingRepo = new DynamoLedgerRepository(missingClient, 'buyer-table');
    await expect(
      missingRepo.applyMonthlyCap('company-a', '2026-12', 3000, NOW),
    ).resolves.toBeUndefined();
    expect(missingClient.calls.map((call) => call.name)).toEqual(['GetCommand']);
  });

  it('applyMonthlyCap tenta novamente em conflito e falha após três tentativas', async () => {
    const bucketItem = {
      pk: 'COMPANY#company-a',
      sk: 'LEDGER#2026-12',
      entityType: 'LEDGER',
      companyId: 'company-a',
      month: '2026-12',
      monthlyCapCentavos: 50000,
      reservedCentavos: 1000,
      settledCentavos: 2000,
      remainingCentavos: 47000,
      updatedAt: NOW.toISOString(),
    };
    const retryClient = new FakeDocumentClient(
      () => ({ Item: bucketItem }),
      () => {
        throw conditionalCheckFailed();
      },
      () => ({ Item: bucketItem }),
      () => ({}),
    );
    const retryRepo = new DynamoLedgerRepository(retryClient, 'buyer-table');
    await expect(retryRepo.applyMonthlyCap('company-a', '2026-12', 30000, NOW)).resolves.toBeUndefined();
    expect(retryClient.calls.map((call) => call.name)).toEqual([
      'GetCommand',
      'UpdateCommand',
      'GetCommand',
      'UpdateCommand',
    ]);

    const conflictClient = new FakeDocumentClient(
      () => ({ Item: bucketItem }),
      () => {
        throw conditionalCheckFailed();
      },
      () => ({ Item: bucketItem }),
      () => {
        throw conditionalCheckFailed();
      },
      () => ({ Item: bucketItem }),
      () => {
        throw conditionalCheckFailed();
      },
    );
    const conflictRepo = new DynamoLedgerRepository(conflictClient, 'buyer-table');
    await expect(
      conflictRepo.applyMonthlyCap('company-a', '2026-12', 30000, NOW),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('mapeia getUsage existente e sintetiza bucket vazio', async () => {
    const existingClient = new FakeDocumentClient(() => ({
      Item: {
        pk: 'COMPANY#company-a',
        sk: 'LEDGER#2026-12',
        entityType: 'LEDGER',
        companyId: 'company-a',
        month: '2026-12',
        monthlyCapCentavos: 50000,
        reservedCentavos: 1000,
        settledCentavos: 2000,
        remainingCentavos: 47000,
        updatedAt: NOW.toISOString(),
      },
    }));
    const existingRepo = new DynamoLedgerRepository(existingClient, 'buyer-table');
    const usage = await existingRepo.getUsage('company-a', '2026-12', 50000);
    expect(usage).toMatchObject({
      reservedCentavos: 1000,
      settledCentavos: 2000,
      committedCentavos: 3000,
      remainingCentavos: 47000,
    });

    const emptyClient = new FakeDocumentClient(() => ({}));
    const emptyRepo = new DynamoLedgerRepository(emptyClient, 'buyer-table');
    const empty = await emptyRepo.getUsage('company-a', '2026-12', 50000);
    expect(empty).toMatchObject({
      reservedCentavos: 0,
      settledCentavos: 0,
      committedCentavos: 0,
      remainingCentavos: 50000,
    });
  });
});

describe('DynamoMandateRepository / DynamoAuditRepository', () => {
  const mandate: Mandate = {
    id: 'mand-1',
    companyId: 'company-a',
    status: 'ACTIVE',
    maxPerQueryCentavos: 1500,
    monthlyCapCentavos: 50000,
    allowedProviders: ['seller'],
    validUntil: '2027-01-15T23:59:59.000Z',
    createdAt: NOW.toISOString(),
    createdBy: 'manager-a',
    updatedAt: NOW.toISOString(),
    version: 2,
  };

  it('cria mandato com attribute_not_exists(pk) e traduz conflito', async () => {
    const okClient = new FakeDocumentClient(() => ({}));
    const okRepo = new DynamoMandateRepository(okClient, 'buyer-table');
    await okRepo.create(mandate);

    expect(okClient.calls[0].name).toBe('PutCommand');
    expect(okClient.calls[0].input.ConditionExpression).toBe('attribute_not_exists(pk)');
    expect(okClient.calls[0].input.Item).toMatchObject({
      pk: 'COMPANY#company-a',
      sk: 'MANDATE#mand-1',
      entityType: 'MANDATE',
      companyId: 'company-a',
    });

    const conflictClient = new FakeDocumentClient(() => {
      throw conditionalCheckFailed();
    });
    const conflictRepo = new DynamoMandateRepository(conflictClient, 'buyer-table');
    await expect(conflictRepo.create(mandate)).rejects.toBeInstanceOf(ConflictError);
  });

  it('salva mandato somente se já existir e consulta por chave do tenant', async () => {
    const client = new FakeDocumentClient(
      () => ({}),
      () => ({
        Item: {
          pk: 'COMPANY#company-a',
          sk: 'MANDATE#mand-1',
          entityType: 'MANDATE',
          ...mandate,
        },
      }),
    );
    const repo = new DynamoMandateRepository(client, 'buyer-table');

    await repo.save(mandate);
    expect(client.calls[0].input.ConditionExpression).toBe(
      'attribute_exists(pk) AND #version = :expectedVersion',
    );
    expect(client.calls[0].input.ExpressionAttributeNames).toEqual({ '#version': 'version' });
    expect(client.calls[0].input.ExpressionAttributeValues).toEqual({ ':expectedVersion': 1 });

    const loaded = await repo.get('company-a', 'mand-1');
    expect(loaded).toEqual(mandate);
    expect(client.calls[1].input.Key).toEqual({
      pk: 'COMPANY#company-a',
      sk: 'MANDATE#mand-1',
    });
  });

  it('grava auditoria com chave por empresa e filtra por tarefa', async () => {
    const event = {
      id: 'evt-1',
      companyId: 'company-a',
      type: 'RESERVATION_CREATED' as const,
      outcome: 'RESERVED' as const,
      actorId: 'manager-a',
      createdAt: NOW.toISOString(),
      mandateId: 'mand-1',
      taskId: 'task-1',
      toolUseId: 'tool-1',
      amountCentavos: 1000,
    };
    const item = {
      pk: 'COMPANY#company-a',
      sk: `AUDIT#${event.createdAt}#${event.id}`,
      entityType: 'AUDIT',
      ...event,
    };
    const client = new FakeDocumentClient(
      () => ({}),
      () => ({ Items: [item] }),
    );
    const repo = new DynamoAuditRepository(client, 'buyer-table');

    await repo.append(event);
    expect(client.calls[0].name).toBe('PutCommand');
    expect(client.calls[0].input.Item).toMatchObject({
      pk: 'COMPANY#company-a',
      entityType: 'AUDIT',
      taskId: 'task-1',
    });

    const events = await repo.list('company-a', { taskId: 'task-1' });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ id: 'evt-1', mandateId: 'mand-1', amountCentavos: 1000 });
    expect(client.calls[1].name).toBe('QueryCommand');
    expect(client.calls[1].input.ExpressionAttributeValues).toMatchObject({
      ':pk': 'COMPANY#company-a',
      ':prefix': 'AUDIT#',
    });
  });
});

describe('DynamoBoletoRepository / DynamoDecisionIdempotencyStore (escritas condicionais)', () => {
  const boleto: BoletoRecord = {
    companyId: 'company-a',
    linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
    source: 'PORTAL',
    beneficiarioNome: 'Distribuidora Alfa Ltda',
    beneficiarioCnpj: '11222333000181',
    bancoCodigo: '001',
    valorCentavos: 160000,
    vencimento: '2027-01-15',
    categoriaServico: 'insumos',
    incluidoPor: 'analyst-a',
    incluidoEm: NOW.toISOString(),
    analise: null,
    analisadoEm: null,
    triageStatus: null,
    triageMotivo: null,
  };

  const boletoItem = () => ({
    pk: 'COMPANY#company-a',
    sk: `BOLETO#${encodeURIComponent(boleto.linhaDigitavel)}`,
    entityType: 'BOLETO',
    ...boleto,
  });

  it('cria boleto com attribute_not_exists(pk)', async () => {
    const client = new FakeDocumentClient(() => ({}));
    const repo = new DynamoBoletoRepository(client, 'buyer-table');

    const result = await repo.create(boleto);

    expect(result.created).toBe(true);
    expect(result.record.linhaDigitavel).toBe(boleto.linhaDigitavel);
    expect(client.calls[0].name).toBe('PutCommand');
    expect(client.calls[0].input.ConditionExpression).toBe('attribute_not_exists(pk)');
    expect(client.calls[0].input.Item).toMatchObject({
      pk: 'COMPANY#company-a',
      entityType: 'BOLETO',
    });
  });

  it('retorna o boleto existente quando a escrita condicional perde uma corrida', async () => {
    const client = new FakeDocumentClient(
      () => {
        throw conditionalCheckFailed();
      },
      () => ({ Item: boletoItem() }),
    );
    const repo = new DynamoBoletoRepository(client, 'buyer-table');

    const result = await repo.create(boleto);

    expect(result.created).toBe(false);
    expect(result.record).toMatchObject({
      companyId: 'company-a',
      linhaDigitavel: boleto.linhaDigitavel,
    });
    expect(client.calls.map((call) => call.name)).toEqual(['PutCommand', 'GetCommand']);
  });

  it('ingestão devolve o boleto existente em corrida sem sobrescrever o vencedor', async () => {
    const existing = { ...boletoItem(), incluidoPor: 'winner-analyst', source: 'PORTAL' };
    existing.companyId = 'company-a';
    const client = new FakeDocumentClient(
      () => ({}),
      () => {
        throw conditionalCheckFailed();
      },
      () => ({ Item: existing }),
    );
    const decisionSystem = createDynamoDecisionSystem(new FakeDocumentClient(), 'buyer-table');
    const service = new BoletosService({
      repository: new DynamoBoletoRepository(client, 'buyer-table'),
      decisionRepository: decisionSystem.repository,
      decisionAuditStore: decisionSystem.audit,
      triageStore: decisionSystem.triage,
      now: () => NOW,
    });

    const result = await service.ingest(
      { companyId: 'company-a', actorId: 'analyst-a' },
      {
        linhaDigitavel: boleto.linhaDigitavel,
        beneficiarioNome: boleto.beneficiarioNome,
        beneficiarioCnpj: boleto.beneficiarioCnpj,
        categoriaServico: boleto.categoriaServico,
      },
    );

    expect(result.boleto.linhaDigitavel).toBe(boleto.linhaDigitavel);
    expect(result.boleto.incluidoPor).toBe('winner-analyst');
    expect(client.calls.map((call) => call.name)).toEqual([
      'GetCommand',
      'PutCommand',
      'GetCommand',
    ]);
  });

  it('idempotência impede sobrescrita concorrente com attribute_not_exists(pk)', async () => {
    const client = new FakeDocumentClient(() => ({}));
    const store = new DynamoDecisionIdempotencyStore(client, 'buyer-table');

    await store.put({
      companyId: 'company-a',
      key: 'release-1',
      operation: 'RELEASE',
      fingerprint: 'fp',
      result: {},
      storedAt: NOW.toISOString(),
    });

    expect(client.calls[0].name).toBe('PutCommand');
    expect(client.calls[0].input.ConditionExpression).toBe('attribute_not_exists(pk)');

    const raceClient = new FakeDocumentClient(() => {
      throw conditionalCheckFailed();
    });
    const raceStore = new DynamoDecisionIdempotencyStore(raceClient, 'buyer-table');
    await expect(
      raceStore.put({
        companyId: 'company-a',
        key: 'release-1',
        operation: 'RELEASE',
        fingerprint: 'fp',
        result: {},
        storedAt: NOW.toISOString(),
      }),
    ).resolves.toBeUndefined();
  });
});
