import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { InMemoryBuyerRepository } from '../../src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../../src/repositories/in-memory-recipient-lookup';
import { createSeedData } from '../../src/seed/seed-data';
import {
  ACTOR_A,
  ACTOR_B,
  COMPANY_A,
  COMPANY_B,
  baseSeed,
  createTestSystem,
  line,
  triageOf,
} from './helpers';

const L = line;

const buildApp = (system: ReturnType<typeof createTestSystem>) => {
  const seed = createSeedData();
  return createApp({
    repository: new InMemoryBuyerRepository(seed),
    recipientLookup: new InMemoryRecipientLookup(seed.recipients),
    clock: () => new Date('2026-12-30T12:00:00.000Z'),
    decisionService: system.service,
  });
};

const asCompanyA = (req: request.Test): request.Test =>
  req.set('x-company-id', COMPANY_A).set('x-actor-id', ACTOR_A);

const asCompanyB = (req: request.Test): request.Test =>
  req.set('x-company-id', COMPANY_B).set('x-actor-id', ACTOR_B);

describe('rotas de decisão humana', () => {
  it('responde health check e mantém rotas base montadas', async () => {
    const system = createTestSystem();
    const app = buildApp(system);

    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', service: 'confere-buyer' });

    const unauthorized = await request(app).get('/v1/mandates');
    expect(unauthorized.status).toBe(401);
  });

  it('expõe estado inicial PENDING com o status da triagem', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    const response = await asCompanyA(request(app).get(`/v1/decisions/${L(101)}`));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      companyId: COMPANY_A,
      linhaDigitavel: L(101),
      status: 'PENDING',
      triageStatus: 'Pode pagar',
      justification: null,
      decidedBy: null,
      decidedAt: null,
    });
  });

  it('libera em lote somente Pode pagar e devolve rejeições com motivo', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    const response = await asCompanyA(
      request(app)
        .post('/v1/decisions/batch-release')
        .send({ linhasDigitaveis: [L(101), L(102), L(103)] }),
    );

    expect(response.status).toBe(200);
    expect(
      response.body.released.map((item: { linhaDigitavel: string }) => item.linhaDigitavel),
    ).toEqual([L(101)]);
    expect(response.body.releasedCount).toBe(1);
    expect(
      response.body.rejected.map((item: { linhaDigitavel: string }) => item.linhaDigitavel),
    ).toEqual([L(102), L(103)]);
    expect(
      response.body.rejected.every(
        (item: { reason: string }) => item.reason === 'TRIAGE_STATUS_NOT_RELEASABLE',
      ),
    ).toBe(true);
    expect(response.body.idempotentReplay).toBe(false);

    const auditResponse = await asCompanyA(
      request(app).get(`/v1/decisions/${L(101)}/audit`),
    );
    expect(auditResponse.status).toBe(200);
    expect(auditResponse.body.events).toHaveLength(1);
    expect(auditResponse.body.events[0]).toMatchObject({
      companyId: COMPANY_A,
      linhaDigitavel: L(101),
      actorId: ACTOR_A,
      action: 'RELEASE',
      previousStatus: 'PENDING',
      newStatus: 'RELEASED',
    });
  });

  it('aceita escopo COMPANY sem tocar outra empresa', async () => {
    const system = createTestSystem([
      triageOf(COMPANY_A, L(1), 'Pode pagar'),
      triageOf(COMPANY_A, L(2), 'Confirmar antes'),
      triageOf(COMPANY_B, L(3), 'Pode pagar'),
    ]);
    const app = buildApp(system);

    const response = await asCompanyA(
      request(app).post('/v1/decisions/batch-release').send({ scope: 'COMPANY' }),
    );

    expect(response.status).toBe(200);
    expect(response.body.scope).toBe('COMPANY');
    expect(
      response.body.released.map((item: { linhaDigitavel: string }) => item.linhaDigitavel),
    ).toEqual([L(1)]);
    expect(
      response.body.rejected.map((item: { linhaDigitavel: string }) => item.linhaDigitavel),
    ).toEqual([L(2)]);

    const otherCompany = await asCompanyB(request(app).get(`/v1/decisions/${L(3)}`));
    expect(otherCompany.status).toBe(200);
    expect(otherCompany.body.status).toBe('PENDING');
  });

  it('exige contexto de empresa e usuário no seam de tenant do servidor', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    const missing = await request(app)
      .post('/v1/decisions/batch-release')
      .send({ linhasDigitaveis: [L(101)] });
    expect(missing.status).toBe(401);
    expect(missing.body.error).toBe('TENANT_NAO_IDENTIFICADO');

    const missingActor = await request(app)
      .get(`/v1/decisions/${L(101)}`)
      .set('x-company-id', COMPANY_A);
    expect(missingActor.status).toBe(401);
    expect(missingActor.body.error.code).toBe('CONTEXT_REQUIRED');

    const blankActor = await request(app)
      .get(`/v1/decisions/${L(101)}`)
      .set('x-company-id', COMPANY_A)
      .set('x-actor-id', '   ');
    expect(blankActor.status).toBe(401);
    expect(blankActor.body.error.code).toBe('CONTEXT_REQUIRED');

    const blankCompany = await request(app)
      .get(`/v1/decisions/${L(101)}`)
      .set('x-company-id', '   ')
      .set('x-actor-id', ACTOR_A);
    expect(blankCompany.status).toBe(401);
    expect(blankCompany.body.error).toBe('TENANT_NAO_IDENTIFICADO');
  });

  it('rejeita companyId/actorId no payload e não permite acesso entre empresas', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    const spoofed = await asCompanyA(
      request(app)
        .post(`/v1/decisions/${L(101)}/release`)
        .send({ companyId: COMPANY_B, actorId: ACTOR_B }),
    );
    expect(spoofed.status).toBe(400);
    expect(spoofed.body.error.code).toBe('VALIDATION_ERROR');

    const foreign = await asCompanyB(
      request(app).post(`/v1/decisions/${L(101)}/hold`).send({}),
    );
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe('BOLETO_NOT_FOUND');

    const foreignAudit = await asCompanyB(
      request(app).get(`/v1/decisions/${L(101)}/audit`),
    );
    expect(foreignAudit.status).toBe(404);

    const audit = await asCompanyA(request(app).get(`/v1/decisions/${L(101)}/audit`));
    expect(audit.status).toBe(200);
    expect(audit.body.events).toEqual([]);
  });

  it('exige justificativa em Confirmar antes e Não pagar via HTTP', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    const missing = await asCompanyA(
      request(app).post(`/v1/decisions/${L(102)}/release`).send({}),
    );
    expect(missing.status).toBe(422);
    expect(missing.body.error.code).toBe('JUSTIFICATION_REQUIRED');

    const blank = await asCompanyA(
      request(app)
        .post(`/v1/decisions/${L(103)}/release`)
        .send({ justification: '   ' }),
    );
    expect(blank.status).toBe(422);
    expect(blank.body.error.code).toBe('JUSTIFICATION_REQUIRED');

    const view = await asCompanyA(request(app).get(`/v1/decisions/${L(102)}`));
    expect(view.body.status).toBe('PENDING');
    const audit = await asCompanyA(request(app).get(`/v1/decisions/${L(102)}/audit`));
    expect(audit.body.events).toEqual([]);
  });

  it('persiste justificativa ao liberar exceção e expõe auditoria', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    const release = await asCompanyA(
      request(app)
        .post(`/v1/decisions/${L(102)}/release`)
        .send({ justification: '  Checado com o comprador  ' }),
    );

    expect(release.status).toBe(200);
    expect(release.body).toMatchObject({
      linhaDigitavel: L(102),
      status: 'RELEASED',
      triageStatus: 'Confirmar antes',
      justification: 'Checado com o comprador',
      outcome: 'RELEASED',
      changed: true,
    });

    const view = await asCompanyA(request(app).get(`/v1/decisions/${L(102)}`));
    expect(view.body.justification).toBe('Checado com o comprador');

    const audit = await asCompanyA(request(app).get(`/v1/decisions/${L(102)}/audit`));
    expect(audit.status).toBe(200);
    expect(audit.body.events).toHaveLength(1);
    expect(audit.body.events[0]).toMatchObject({
      companyId: COMPANY_A,
      linhaDigitavel: L(102),
      actorId: ACTOR_A,
      action: 'RELEASE',
      reason: 'Checado com o comprador',
      previousStatus: 'PENDING',
      newStatus: 'RELEASED',
    });
  });

  it('exige justificativa para liberar Pode pagar segurado via HTTP', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    await asCompanyA(
      request(app)
        .post(`/v1/decisions/${L(101)}/hold`)
        .send({ reason: 'Suspeita de fraude' }),
    );

    const missing = await asCompanyA(
      request(app).post(`/v1/decisions/${L(101)}/release`).send({}),
    );
    expect(missing.status).toBe(422);
    expect(missing.body.error.code).toBe('JUSTIFICATION_REQUIRED');

    const released = await asCompanyA(
      request(app)
        .post(`/v1/decisions/${L(101)}/release`)
        .send({ justification: 'Checado com o comprador' }),
    );
    expect(released.status).toBe(200);
    expect(released.body).toMatchObject({
      status: 'RELEASED',
      justification: 'Checado com o comprador',
      changed: true,
    });

    const audit = await asCompanyA(request(app).get(`/v1/decisions/${L(101)}/audit`));
    expect(audit.body.events[1]).toMatchObject({
      action: 'RELEASE',
      reason: 'Checado com o comprador',
      previousStatus: 'HELD',
      newStatus: 'RELEASED',
    });
  });

  it('segura e desfaz decisão via HTTP preservando histórico', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    const hold = await asCompanyA(
      request(app)
        .post(`/v1/decisions/${L(101)}/hold`)
        .send({ reason: 'Aguardando nota' }),
    );
    expect(hold.status).toBe(200);
    expect(hold.body).toMatchObject({ status: 'HELD', outcome: 'HELD' });

    const undo = await asCompanyA(
      request(app)
        .post(`/v1/decisions/${L(101)}/undo`)
        .send({ reason: 'Desfazer bloqueio' }),
    );
    expect(undo.status).toBe(200);
    expect(undo.body).toMatchObject({ status: 'PENDING', outcome: 'UNDONE' });

    const audit = await asCompanyA(request(app).get(`/v1/decisions/${L(101)}/audit`));
    expect(audit.body.events.map((event: { action: string }) => event.action)).toEqual([
      'HOLD',
      'UNDO',
    ]);
    expect(audit.body.events[1]).toMatchObject({
      companyId: COMPANY_A,
      actorId: ACTOR_A,
      reason: 'Desfazer bloqueio',
      previousStatus: 'HELD',
      newStatus: 'PENDING',
    });

    const secondUndo = await asCompanyA(
      request(app).post(`/v1/decisions/${L(101)}/undo`).send({}),
    );
    expect(secondUndo.status).toBe(409);
    expect(secondUndo.body.error.code).toBe('NOTHING_TO_UNDO');
  });

  it('retorna erros de validação de schema e JSON', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    const badParam = await asCompanyA(
      request(app)
        .post(`/v1/decisions/${'x'.repeat(101)}/release`)
        .send({}),
    );
    expect(badParam.status).toBe(400);
    expect(badParam.body.error.code).toBe('VALIDATION_ERROR');

    const both = await asCompanyA(
      request(app)
        .post('/v1/decisions/batch-release')
        .send({ linhasDigitaveis: [L(101)], scope: 'COMPANY' }),
    );
    expect(both.status).toBe(400);

    const empty = await asCompanyA(
      request(app).post('/v1/decisions/batch-release').send({ linhasDigitaveis: [] }),
    );
    expect(empty.status).toBe(400);

    const unknown = await asCompanyA(
      request(app)
        .post('/v1/decisions/batch-release')
        .send({ linhasDigitaveis: [L(101)], extra: true }),
    );
    expect(unknown.status).toBe(400);

    const nonString = await asCompanyA(
      request(app).post('/v1/decisions/batch-release').send({ linhasDigitaveis: [1.5] }),
    );
    expect(nonString.status).toBe(400);

    const invalidJson = await asCompanyA(
      request(app)
        .post('/v1/decisions/batch-release')
        .set('content-type', 'application/json')
        .send('{"linhasDigitaveis": [101'),
    );
    expect(invalidJson.status).toBe(400);
    expect(invalidJson.body).toEqual({ error: 'JSON_INVALIDO' });
  });

  it('suporta idempotência via cabeçalho e rejeita divergência com o corpo', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    const first = await asCompanyA(
      request(app)
        .post('/v1/decisions/batch-release')
        .set('idempotency-key', 'batch-http-1')
        .send({ linhasDigitaveis: [L(101)] }),
    );
    expect(first.status).toBe(200);
    expect(first.body.idempotentReplay).toBe(false);

    const retry = await asCompanyA(
      request(app)
        .post('/v1/decisions/batch-release')
        .set('idempotency-key', 'batch-http-1')
        .send({ linhasDigitaveis: [L(101)] }),
    );
    expect(retry.status).toBe(200);
    expect(retry.body.idempotentReplay).toBe(true);
    expect(retry.body.released[0].auditEventId).toBe(first.body.released[0].auditEventId);

    const audit = await asCompanyA(request(app).get(`/v1/decisions/${L(101)}/audit`));
    expect(audit.body.events).toHaveLength(1);

    const conflict = await asCompanyA(
      request(app)
        .post(`/v1/decisions/${L(102)}/release`)
        .set('idempotency-key', 'key-a')
        .send({ justification: 'ok', idempotencyKey: 'key-b' }),
    );
    expect(conflict.status).toBe(400);
    expect(conflict.body.error.code).toBe('VALIDATION_ERROR');

    const idempotencyConflict = await asCompanyA(
      request(app)
        .post('/v1/decisions/batch-release')
        .set('idempotency-key', 'batch-http-1')
        .send({ linhasDigitaveis: [L(104)] }),
    );
    expect(idempotencyConflict.status).toBe(409);
    expect(idempotencyConflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    const untouched = await asCompanyA(request(app).get(`/v1/decisions/${L(104)}`));
    expect(untouched.body.status).toBe('PENDING');
  });
});
