import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { DynamoBoletoRepository } from '../src/adapters/dynamodb/boleto-repository';
import type { DocumentClientLike } from '../src/adapters/dynamodb/keys';
import { BoletosService } from '../src/boletos/service';
import { createDynamoDecisionSystem } from '../src/decisions/adapters/dynamodb';
import { InMemoryBuyerRepository } from '../src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../src/repositories/in-memory-recipient-lookup';
import { TENANT_ALPHA, createSeedData, seedLines } from '../src/seed/seed-data';

const TABLE = 'buyer-table';
const ACTOR = 'analyst-a';
const NOW = '2026-12-30T12:00:00.000Z';

class InMemoryDynamoClient implements DocumentClientLike {
  private readonly items = new Map<string, Record<string, unknown>>();

  snapshotKeys(): string[] {
    return Array.from(this.items.values())
      .map((item) => String(item.sk))
      .sort();
  }

  async send(command: any): Promise<any> {
    const name = command.constructor.name as string;
    const input = command.input;
    if (name === 'PutCommand') {
      const item = JSON.parse(JSON.stringify(input.Item)) as Record<string, unknown>;
      const key = `${String(item.pk)}|${String(item.sk)}`;
      if (
        input.ConditionExpression === 'attribute_not_exists(pk)' &&
        this.items.has(key)
      ) {
        throw Object.assign(new Error('Conditional check failed'), {
          name: 'ConditionalCheckFailedException',
        });
      }
      this.items.set(key, item);
      return {};
    }
    if (name === 'GetCommand') {
      const item = this.items.get(`${String(input.Key.pk)}|${String(input.Key.sk)}`);
      return item ? { Item: JSON.parse(JSON.stringify(item)) } : {};
    }
    if (name === 'QueryCommand') {
      const pk = input.ExpressionAttributeValues[':pk'];
      const prefix = String(input.ExpressionAttributeValues[':prefix']);
      const items = Array.from(this.items.values())
        .filter(
          (item) =>
            item.pk === pk &&
            typeof item.sk === 'string' &&
            item.sk.startsWith(prefix),
        )
        .sort((a, b) => String(a.sk).localeCompare(String(b.sk)))
        .map((item) => JSON.parse(JSON.stringify(item)) as Record<string, unknown>);
      return { Items: items };
    }
    throw new Error(`Comando inesperado: ${name}`);
  }
}

const buildApp = (client: DocumentClientLike) => {
  const seed = createSeedData();
  const decisionSystem = createDynamoDecisionSystem(client, TABLE, () => new Date(NOW));
  const boletosService = new BoletosService({
    repository: new DynamoBoletoRepository(client, TABLE),
    decisionRepository: decisionSystem.repository,
    decisionAuditStore: decisionSystem.audit,
    triageStore: decisionSystem.triage,
    now: () => new Date(NOW),
  });
  return createApp({
    repository: new InMemoryBuyerRepository(seed),
    recipientLookup: new InMemoryRecipientLookup(seed.recipients),
    clock: () => new Date(NOW),
    decisionService: decisionSystem.service,
    boletosService,
  });
};

const asTenant = (req: request.Test): request.Test =>
  req.set('x-company-id', TENANT_ALPHA).set('x-actor-id', ACTOR);

const payload = {
  linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
  beneficiarioNome: 'Distribuidora Alfa Ltda',
  beneficiarioCnpj: '11.222.333/0001-81',
  categoriaServico: 'insumos',
};

describe('persistência DynamoDB de boletos e decisões', () => {
  it('mantém lote, triagem, decisão, auditoria e idempotência entre instâncias', async () => {
    const client = new InMemoryDynamoClient();
    const appA = buildApp(client);

    const ingest = await asTenant(request(appA).post('/v1/boletos').send(payload));
    expect(ingest.status).toBe(201);

    const analyze = await asTenant(
      request(appA).post('/v1/boletos/analyze').send({
        source: 'ERP',
        linhaDigitavel: payload.linhaDigitavel,
        beneficiarioNome: payload.beneficiarioNome,
        beneficiarioCnpj: payload.beneficiarioCnpj,
        categoriaServico: payload.categoriaServico,
        bancoCodigo: '001',
        valorCentavos: 160_000,
        vencimento: '2027-01-15',
      }),
    );
    expect(analyze.status).toBe(200);
    expect(analyze.body.decisao).toBe('Pode pagar');

    const release = await asTenant(
      request(appA)
        .post('/v1/decisions/batch-release')
        .send({ scope: 'COMPANY', idempotencyKey: 'release-lote-1' }),
    );
    expect(release.status).toBe(200);
    expect(release.body.releasedCount).toBe(1);
    expect(release.body.idempotentReplay).toBe(false);

    const keys = client.snapshotKeys();
    expect(keys).toContain(`BOLETO#${seedLines.ALPHA_OPEN_LINE_1}`);
    expect(keys).toContain(`TRIAGE#${seedLines.ALPHA_OPEN_LINE_1}`);
    expect(keys).toContain(`DECISION#${seedLines.ALPHA_OPEN_LINE_1}`);
    expect(keys.some((key) => key.startsWith(`DECISION_AUDIT#${seedLines.ALPHA_OPEN_LINE_1}#`))).toBe(true);
    expect(keys).toContain('IDEMPOTENCY#release-lote-1');

    const appB = buildApp(client);
    const lote = await asTenant(request(appB).get('/v1/boletos'));
    expect(lote.status).toBe(200);
    expect(lote.body.verificadoAs).toBe(NOW);
    expect(lote.body.boletos[0]).toMatchObject({
      linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
      triagem: { status: 'Pode pagar', analisadoEm: NOW },
      decisao: { status: 'RELEASED', decidedBy: ACTOR },
    });

    const detail = await asTenant(
      request(appB).get(`/v1/boletos/${seedLines.ALPHA_OPEN_LINE_1}`),
    );
    expect(detail.status).toBe(200);
    expect(detail.body.boleto.analise.decisao).toBe('Pode pagar');
    expect(detail.body.boleto.auditoria).toHaveLength(1);

    const history = await asTenant(request(appB).get('/v1/decisions'));
    expect(history.status).toBe(200);
    expect(history.body.total).toBe(1);
    expect(history.body.events[0]).toMatchObject({
      action: 'RELEASE',
      linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
      newStatus: 'RELEASED',
    });

    const replay = await asTenant(
      request(appB)
        .post('/v1/decisions/batch-release')
        .send({ scope: 'COMPANY', idempotencyKey: 'release-lote-1' }),
    );
    expect(replay.status).toBe(200);
    expect(replay.body.idempotentReplay).toBe(true);
  });
});
