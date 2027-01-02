import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { BuyerCore } from '../src/core';
import { InMemoryBuyerRepository } from '../src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../src/repositories/in-memory-recipient-lookup';
import { createSeedData, seedLines } from '../src/seed/seed-data';
import type { TenantResolver } from '../src/tenant/tenant-context';
import {
  FixedClock,
  NOW,
  PROVIDER,
  VALID_UNTIL,
  createTestCore,
} from './helpers';

const HEADER_A = 'company-a';
const HEADER_B = 'company-b';

const buildTestApp = (core: BuyerCore, tenantResolver?: TenantResolver) => {
  const seed = createSeedData();
  return createApp({
    repository: new InMemoryBuyerRepository(seed),
    recipientLookup: new InMemoryRecipientLookup(seed.recipients),
    clock: () => new Date(NOW),
    buyerCore: core,
    tenantResolver,
  });
};

const createSignedViaHttp = async (app: ReturnType<typeof buildTestApp>) => {
  const created = await request(app)
    .post('/v1/mandates')
    .set('x-company-id', HEADER_A)
    .set('x-actor-role', 'ADMIN')
    .send({
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 50000,
      allowedProviders: [PROVIDER],
      validUntil: VALID_UNTIL,
    });
  expect(created.status).toBe(201);
  const signed = await request(app)
    .post(`/v1/mandates/${created.body.id}/sign`)
    .set('x-company-id', HEADER_A)
    .set('x-actor-role', 'ADMIN')
    .send({});
  expect(signed.status).toBe(200);
  return signed.body as { id: string; signedMandate: { digest: string } };
};

describe('HTTP Buyer Core - convivência com PR #36', () => {
  it('mantém /health e /v1/boletos/analyze funcionando junto com as rotas #14', async () => {
    const core = createTestCore(new FixedClock());
    const app = buildTestApp(core);

    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok', service: 'confere-buyer' });

    const analyze = await request(app)
      .post('/v1/boletos/analyze')
      .set('x-company-id', HEADER_A)
      .send({
        source: 'ERP',
        linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
        beneficiarioNome: 'Distribuidora Alfa Ltda',
        beneficiarioCnpj: '11.222.333/0001-81',
      });
    expect(analyze.status).toBe(200);
    expect(analyze.body.boleto.linhaDigitavel).toBe(seedLines.ALPHA_OPEN_LINE_1);
    expect(analyze.body.classification).toBe('Confirmar antes');
    expect(analyze.body.decisao).toBe('Confirmar antes');
    expect(analyze.body.verificacaoPaga.necessaria).toBe(true);
  });

  it('exige tenant do middleware do #36 (x-company-id) e não aceita tenant no corpo', async () => {
    const core = createTestCore(new FixedClock());
    const app = buildTestApp(core);

    const unauthorized = await request(app).get('/v1/mandates');
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.body).toEqual({ error: 'TENANT_NAO_IDENTIFICADO' });

    const injected = await request(app)
      .post('/v1/mandates')
      .set('x-company-id', HEADER_A)
      .send({
        companyId: HEADER_B,
        allowedProviders: [PROVIDER],
        validUntil: VALID_UNTIL,
      });
    expect(injected.status).toBe(400);
    expect(injected.body.error.code).toBe('VALIDATION_ERROR');

    const injectedTenant = await request(app)
      .post('/v1/mandates')
      .set('x-company-id', HEADER_A)
      .send({
        tenantId: HEADER_B,
        allowedProviders: [PROVIDER],
        validUntil: VALID_UNTIL,
      });
    expect(injectedTenant.status).toBe(400);

    const ledgerInjected = await request(app)
      .post('/v1/ledger/authorize')
      .set('x-company-id', HEADER_A)
      .send({
        companyId: HEADER_B,
        mandateId: 'mand-any',
        taskId: 'task-any',
        toolUseId: 'tool-any',
        providerId: PROVIDER,
        amountCentavos: 100,
      });
    expect(ledgerInjected.status).toBe(400);
    expect(ledgerInjected.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('HTTP /v1/mandates', () => {
  it('cria, assina, consulta, lista, isola por tenant e revoga imediatamente', async () => {
    const core = createTestCore(new FixedClock());
    const app = buildTestApp(core);

    const created = await request(app)
      .post('/v1/mandates')
      .set('x-company-id', HEADER_A)
      .set('x-actor-role', 'ADMIN')
      .send({ allowedProviders: [PROVIDER], validUntil: VALID_UNTIL });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      companyId: HEADER_A,
      status: 'DRAFT',
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 50000,
      allowedProviders: [PROVIDER],
    });

    const signed = await request(app)
      .post(`/v1/mandates/${created.body.id}/sign`)
      .set('x-company-id', HEADER_A)
      .set('x-actor-role', 'ADMIN')
      .send({});
    expect(signed.status).toBe(200);
    expect(signed.body.status).toBe('ACTIVE');
    expect(signed.body.signedMandate.jws.split('.')).toHaveLength(3);

    const fetched = await request(app)
      .get(`/v1/mandates/${created.body.id}`)
      .set('x-company-id', HEADER_A);
    expect(fetched.status).toBe(200);
    expect(fetched.body.id).toBe(created.body.id);

    const listed = await request(app).get('/v1/mandates').set('x-company-id', HEADER_A);
    expect(listed.status).toBe(200);
    expect(listed.body.mandates).toHaveLength(1);

    const otherTenant = await request(app)
      .get(`/v1/mandates/${created.body.id}`)
      .set('x-company-id', HEADER_B);
    expect(otherTenant.status).toBe(404);
    expect(otherTenant.body.error.code).toBe('MANDATE_NOT_FOUND');

    const otherList = await request(app).get('/v1/mandates').set('x-company-id', HEADER_B);
    expect(otherList.body.mandates).toEqual([]);

    const revoke = await request(app)
      .post(`/v1/mandates/${created.body.id}/revoke`)
      .set('x-company-id', HEADER_A)
      .set('x-actor-role', 'ADMIN')
      .send({ reason: 'revogação imediata' });
    expect(revoke.status).toBe(200);
    expect(revoke.body.status).toBe('REVOKED');
    expect(revoke.body.revocationReason).toBe('revogação imediata');

    const authorize = await request(app)
      .post('/v1/ledger/authorize')
      .set('x-company-id', HEADER_A)
      .send({
        mandateId: created.body.id,
        taskId: 'task-revoked',
        toolUseId: 'tool-revoked',
        providerId: PROVIDER,
        amountCentavos: 1000,
      });
    expect(authorize.status).toBe(200);
    expect(authorize.body).toMatchObject({ allowed: false, reason: 'MANDATE_REVOKED' });

    const reserve = await request(app)
      .post('/v1/ledger/reserve')
      .set('x-company-id', HEADER_A)
      .send({
        mandateId: created.body.id,
        taskId: 'task-revoked',
        toolUseId: 'tool-revoked',
        providerId: PROVIDER,
        amountCentavos: 1000,
      });
    expect(reserve.status).toBe(403);
    expect(reserve.body).toMatchObject({ status: 'blocked', reason: 'MANDATE_REVOKED' });

    const signAgain = await request(app)
      .post(`/v1/mandates/${created.body.id}/sign`)
      .set('x-company-id', HEADER_A)
      .set('x-actor-role', 'ADMIN')
      .send({});
    expect(signAgain.status).toBe(409);
    expect(signAgain.body.error.code).toBe('MANDATE_REVOKED');
  });

  it('valida o corpo e o mês da consulta de ledger', async () => {
    const core = createTestCore(new FixedClock());
    const app = buildTestApp(core);

    const invalid = await request(app)
      .post('/v1/mandates')
      .set('x-company-id', HEADER_A)
      .set('x-actor-role', 'ADMIN')
      .send({ allowedProviders: [], validUntil: 'invalid' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const created = await request(app)
      .post('/v1/mandates')
      .set('x-company-id', HEADER_A)
      .set('x-actor-role', 'ADMIN')
      .send({ allowedProviders: [PROVIDER], validUntil: VALID_UNTIL });
    const usage = await request(app)
      .get(`/v1/mandates/${created.body.id}/ledger?month=2026-12`)
      .set('x-company-id', HEADER_A);
    expect(usage.status).toBe(200);
    expect(usage.body).toMatchObject({
      companyId: HEADER_A,
      month: '2026-12',
      monthlyCapCentavos: 50000,
      remainingCentavos: 50000,
    });

    const companyUsage = await request(app)
      .get('/v1/ledger?month=2026-12')
      .set('x-company-id', HEADER_A);
    expect(companyUsage.status).toBe(200);
    expect(companyUsage.body).toMatchObject({
      companyId: HEADER_A,
      month: '2026-12',
      monthlyCapCentavos: 50000,
      remainingCentavos: 50000,
    });

    const invalidMonth = await request(app)
      .get(`/v1/mandates/${created.body.id}/ledger?month=2026-13`)
      .set('x-company-id', HEADER_A);
    expect(invalidMonth.status).toBe(400);
  });
});

describe('HTTP /v1/ledger + auditoria', () => {
  it('percorre authorize, reserve idempotente, settle, release e consulta a trilha', async () => {
    const core = createTestCore(new FixedClock());
    const app = buildTestApp(core);
    const mandate = await createSignedViaHttp(app);

    const authorize = await request(app)
      .post('/v1/ledger/authorize')
      .set('x-company-id', HEADER_A)
      .send({
        mandateId: mandate.id,
        taskId: 'task-http',
        toolUseId: 'tool-http',
        providerId: PROVIDER,
        amountCentavos: 1000,
      });
    expect(authorize.status).toBe(200);
    expect(authorize.body).toMatchObject({
      allowed: true,
      remainingCentavos: 50000,
      remainingAfterCentavos: 49000,
    });

    const blockedAuthorize = await request(app)
      .post('/v1/ledger/authorize')
      .set('x-company-id', HEADER_A)
      .send({
        mandateId: mandate.id,
        taskId: 'task-http',
        toolUseId: 'tool-http',
        providerId: PROVIDER,
        amountCentavos: 1501,
      });
    expect(blockedAuthorize.status).toBe(200);
    expect(blockedAuthorize.body).toMatchObject({
      allowed: false,
      reason: 'OVER_PER_QUERY_CAP',
    });

    const reserve = await request(app)
      .post('/v1/ledger/reserve')
      .set('x-company-id', HEADER_A)
      .send({
        mandateId: mandate.id,
        taskId: 'task-http',
        toolUseId: 'tool-http',
        providerId: PROVIDER,
        amountCentavos: 1000,
      });
    expect(reserve.status).toBe(201);
    expect(reserve.body.status).toBe('reserved');

    const replay = await request(app)
      .post('/v1/ledger/reserve')
      .set('x-company-id', HEADER_A)
      .send({
        mandateId: mandate.id,
        taskId: 'task-http',
        toolUseId: 'tool-http',
        providerId: PROVIDER,
        amountCentavos: 1000,
      });
    expect(replay.status).toBe(200);
    expect(replay.body.status).toBe('idempotent');
    expect(replay.body.reservation.id).toBe(reserve.body.reservation.id);
    expect(replay.body.usage.reservedCentavos).toBe(1000);

    const conflict = await request(app)
      .post('/v1/ledger/reserve')
      .set('x-company-id', HEADER_A)
      .send({
        mandateId: mandate.id,
        taskId: 'task-http',
        toolUseId: 'tool-http',
        providerId: PROVIDER,
        amountCentavos: 1100,
      });
    expect(conflict.status).toBe(409);
    expect(conflict.body.reason).toBe('IDEMPOTENCY_CONFLICT');

    const settle = await request(app)
      .post('/v1/ledger/settle')
      .set('x-company-id', HEADER_A)
      .send({ taskId: 'task-http', toolUseId: 'tool-http' });
    expect(settle.status).toBe(200);
    expect(settle.body).toMatchObject({ status: 'settled', alreadySettled: false });
    expect(settle.body.usage).toMatchObject({
      reservedCentavos: 0,
      settledCentavos: 1000,
      remainingCentavos: 49000,
    });

    const settleAgain = await request(app)
      .post('/v1/ledger/settle')
      .set('x-company-id', HEADER_A)
      .send({ taskId: 'task-http', toolUseId: 'tool-http' });
    expect(settleAgain.status).toBe(200);
    expect(settleAgain.body.alreadySettled).toBe(true);

    const reserveRelease = await request(app)
      .post('/v1/ledger/reserve')
      .set('x-company-id', HEADER_A)
      .send({
        mandateId: mandate.id,
        taskId: 'task-release',
        toolUseId: 'tool-release',
        providerId: PROVIDER,
        amountCentavos: 500,
      });
    expect(reserveRelease.status).toBe(201);

    const release = await request(app)
      .post('/v1/ledger/release')
      .set('x-company-id', HEADER_A)
      .send({
        taskId: 'task-release',
        toolUseId: 'tool-release',
        reason: 'EXPIRED_NONCE',
      });
    expect(release.status).toBe(200);
    expect(release.body).toMatchObject({ status: 'released', alreadyReleased: false });
    expect(release.body.usage.reservedCentavos).toBe(0);

    const settleReleased = await request(app)
      .post('/v1/ledger/settle')
      .set('x-company-id', HEADER_A)
      .send({ taskId: 'task-release', toolUseId: 'tool-release' });
    expect(settleReleased.status).toBe(409);
    expect(settleReleased.body.reason).toBe('RESERVATION_RELEASED');

    const settleUnknown = await request(app)
      .post('/v1/ledger/settle')
      .set('x-company-id', HEADER_A)
      .send({ taskId: 'missing', toolUseId: 'missing' });
    expect(settleUnknown.status).toBe(404);
    expect(settleUnknown.body.reason).toBe('RESERVATION_NOT_FOUND');

    const audit = await request(app)
      .get('/v1/audit?taskId=task-http')
      .set('x-company-id', HEADER_A);
    expect(audit.status).toBe(200);
    const events = audit.body.events as Array<Record<string, unknown>>;
    expect(events.length).toBeGreaterThanOrEqual(5);
    const types = events.map((event) => event.type);
    expect(types).toEqual(
      expect.arrayContaining([
        'AUTHORIZATION_ALLOWED',
        'AUTHORIZATION_BLOCKED',
        'RESERVATION_CREATED',
        'RESERVATION_IDEMPOTENT',
        'RESERVATION_SETTLED',
      ]),
    );
    expect(events.every((event) => event.taskId === 'task-http')).toBe(true);
    expect(
      events.find((event) => event.type === 'RESERVATION_CREATED'),
    ).toMatchObject({
      mandateId: mandate.id,
      mandateDigest: mandate.signedMandate.digest,
      toolUseId: 'tool-http',
      providerId: PROVIDER,
      amountCentavos: 1000,
    });

    const otherTenantAudit = await request(app)
      .get('/v1/audit')
      .set('x-company-id', HEADER_B);
    expect(otherTenantAudit.status).toBe(200);
    expect(otherTenantAudit.body.events).toEqual([]);
  });

  it('retorna 403 para bloqueio de fornecedor e 400 para JSON inválido', async () => {
    const core = createTestCore(new FixedClock());
    const app = buildTestApp(core);
    const mandate = await createSignedViaHttp(app);

    const providerBlocked = await request(app)
      .post('/v1/ledger/reserve')
      .set('x-company-id', HEADER_A)
      .send({
        mandateId: mandate.id,
        taskId: 't-provider',
        toolUseId: 'u-provider',
        providerId: 'outro-fornecedor',
        amountCentavos: 500,
      });
    expect(providerBlocked.status).toBe(403);
    expect(providerBlocked.body.reason).toBe('PROVIDER_NOT_ALLOWED');

    const badJson = await request(app)
      .post('/v1/ledger/authorize')
      .set('x-company-id', HEADER_A)
      .set('content-type', 'application/json')
      .send('{invalid-json');
    expect(badJson.status).toBe(400);
    expect(badJson.body).toEqual({ error: 'JSON_INVALIDO' });
  });

  it('exige papel ADMIN para mutações de mandato e usa ANALYST como padrão', async () => {
    const core = createTestCore(new FixedClock());
    const app = buildTestApp(core);

    const missingRole = await request(app)
      .post('/v1/mandates')
      .set('x-company-id', HEADER_A)
      .send({ allowedProviders: [PROVIDER], validUntil: VALID_UNTIL });
    expect(missingRole.status).toBe(403);
    expect(missingRole.body.error.code).toBe('ADMIN_REQUIRED');

    const invalidRole = await request(app)
      .post('/v1/mandates')
      .set('x-company-id', HEADER_A)
      .set('x-actor-role', 'ROOT')
      .send({ allowedProviders: [PROVIDER], validUntil: VALID_UNTIL });
    expect(invalidRole.status).toBe(403);
    expect(invalidRole.body.error.code).toBe('ADMIN_REQUIRED');

    const denied = await request(app)
      .post('/v1/mandates')
      .set('x-company-id', HEADER_A)
      .set('x-actor-role', 'ANALYST')
      .send({ allowedProviders: [PROVIDER], validUntil: VALID_UNTIL });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('ADMIN_REQUIRED');

    const allowed = await request(app)
      .post('/v1/mandates')
      .set('x-company-id', HEADER_A)
      .set('x-actor-role', 'ADMIN')
      .send({ allowedProviders: [PROVIDER], validUntil: VALID_UNTIL });
    expect(allowed.status).toBe(201);
  });
});

describe('HTTP TenantResolver injetável', () => {
  it('usa o resolver injetado sem criar outro cabeçalho de tenant', async () => {
    const core = createTestCore(new FixedClock());
    const resolver: TenantResolver = (req) => {
      const identity = req.header('x-test-identity');
      if (identity === 'analista-alpha') {
        return { companyId: HEADER_A, actorId: 'analista-alpha', role: 'ADMIN' };
      }
      return null;
    };
    const app = buildTestApp(core, resolver);

    const unauthorized = await request(app).get('/v1/mandates');
    expect(unauthorized.status).toBe(401);

    const created = await request(app)
      .post('/v1/mandates')
      .set('x-test-identity', 'analista-alpha')
      .send({ allowedProviders: [PROVIDER], validUntil: VALID_UNTIL });
    expect(created.status).toBe(201);
    expect(created.body.companyId).toBe(HEADER_A);
    expect(created.body.createdBy).toBe('analista-alpha');
  });
});
