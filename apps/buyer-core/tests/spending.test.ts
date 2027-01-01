import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { BuyerCore } from '../src/core';
import { InMemoryBuyerRepository } from '../src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../src/repositories/in-memory-recipient-lookup';
import { createSeedData } from '../src/seed/seed-data';
import {
  FixedClock,
  NOW,
  PROVIDER,
  TENANT_A,
  createSignedMandate,
  createTestCore,
  nextIds,
} from './helpers';

const COMPANY = TENANT_A.companyId;
const ACTOR = TENANT_A.actorId!;
const NOW_ISO = NOW;

const buildApp = (core: BuyerCore) => {
  const seed = createSeedData();
  return createApp({
    repository: new InMemoryBuyerRepository(seed),
    recipientLookup: new InMemoryRecipientLookup(seed.recipients),
    clock: () => new Date(NOW_ISO),
    buyerCore: core,
  });
};

const asAdmin = (req: request.Test): request.Test =>
  req
    .set('x-company-id', COMPANY)
    .set('x-actor-id', ACTOR)
    .set('x-actor-role', 'ADMIN');

describe('GET /v1/spending', () => {
  it('resume gastos do mês e retorna histórico paginado com compras/recusas/limites', async () => {
    const clock = new FixedClock(NOW);
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core, TENANT_A, {
      monthlyCapCentavos: 50_000,
      maxPerQueryCentavos: 1_500,
      allowedProviders: [PROVIDER],
    });
    const ids = nextIds('spending');
    clock.advanceMs(1000);
    await core.ledgerService.authorize(TENANT_A, {
      mandateId: mandate.id,
      ...ids,
      providerId: PROVIDER,
      amountCentavos: 360,
    });
    await core.ledgerService.reserve(TENANT_A, {
      mandateId: mandate.id,
      ...ids,
      providerId: PROVIDER,
      amountCentavos: 360,
    });
    clock.advanceMs(1000);
    await core.ledgerService.settle(TENANT_A, {
      taskId: ids.taskId,
      toolUseId: ids.toolUseId,
    });
    clock.advanceMs(1000);
    await core.ledgerService.authorize(TENANT_A, {
      mandateId: mandate.id,
      taskId: 'blocked-task',
      toolUseId: 'blocked-tool',
      providerId: 'seller-not-allowed',
      amountCentavos: 360,
    });

    const app = buildApp(core);
    const response = await asAdmin(request(app).get('/v1/spending'));

    expect(response.status).toBe(200);
    expect(response.body.summary).toMatchObject({
      companyId: COMPANY,
      month: '2026-12',
      gastoCentavos: 360,
      pesquisas: 1,
      pausado: false,
      limite: {
        mandateId: mandate.id,
        status: 'ACTIVE',
        maxPerQueryCentavos: 1_500,
        monthlyCapCentavos: 50_000,
        por: ACTOR,
      },
    });
    expect(response.body.summary.usage.settledCentavos).toBe(360);
    expect(response.body.summary.porPessoa).toEqual([
      { actorId: ACTOR, pesquisas: 1, gastoCentavos: 360 },
    ]);

    expect(response.body.history.total).toBe(4);
    expect(response.body.history.totals).toEqual({ COMPRA: 1, RECUSA: 1, LIMITE: 2 });
    expect(response.body.history.events.map((event: { type: string }) => event.type)).toEqual([
      'RECUSA',
      'COMPRA',
      'LIMITE',
      'LIMITE',
    ]);

    const purchases = await asAdmin(
      request(app).get('/v1/spending?type=COMPRA&month=2026-12&pageSize=1'),
    );
    expect(purchases.status).toBe(200);
    expect(purchases.body.history.total).toBe(1);
    expect(purchases.body.history.events[0]).toMatchObject({
      type: 'COMPRA',
      amountCentavos: 360,
      providerId: PROVIDER,
      mandateId: mandate.id,
      month: '2026-12',
    });

    const refusals = await asAdmin(request(app).get('/v1/spending?type=RECUSA'));
    expect(refusals.body.history.events[0]).toMatchObject({
      type: 'RECUSA',
      reason: 'PROVIDER_NOT_ALLOWED',
      actorId: ACTOR,
    });
  });

  it('limita visão de não administrador aos próprios gastos', async () => {
    const clock = new FixedClock(NOW);
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core, TENANT_A, {
      monthlyCapCentavos: 50_000,
      maxPerQueryCentavos: 1_500,
      allowedProviders: [PROVIDER],
    });
    const ids = nextIds('analyst');
    await core.ledgerService.reserve(TENANT_A, {
      mandateId: mandate.id,
      ...ids,
      providerId: PROVIDER,
      amountCentavos: 360,
    });
    await core.ledgerService.settle(TENANT_A, {
      taskId: ids.taskId,
      toolUseId: ids.toolUseId,
    });

    const app = buildApp(core);
    const response = await request(app)
      .get('/v1/spending')
      .set('x-company-id', COMPANY)
      .set('x-actor-id', 'other-analyst')
      .set('x-actor-role', 'ANALYST');

    expect(response.status).toBe(200);
    expect(response.body.summary.gastoCentavos).toBe(0);
    expect(response.body.summary.pesquisas).toBe(0);
    expect(response.body.summary.porPessoa).toEqual([]);
    expect(response.body.summary.usage).toMatchObject({
      companyId: COMPANY,
      month: '2026-12',
      reservedCentavos: 0,
      settledCentavos: 0,
      committedCentavos: 0,
      remainingCentavos: 50_000,
    });
    expect(response.body.history.events).toEqual([]);
  });

  it('valida month e período', async () => {
    const app = buildApp(createTestCore(new FixedClock(NOW)));
    const badMonth = await asAdmin(request(app).get('/v1/spending?month=2026-13'));
    expect(badMonth.status).toBe(400);
    const badRange = await asAdmin(
      request(app).get('/v1/spending?from=2026-12-30&to=2026-12-01'),
    );
    expect(badRange.status).toBe(400);
  });

  it('interpreta from e to no fuso de São Paulo', async () => {
    const clock = new FixedClock('2027-01-01T01:00:00.000Z');
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core, TENANT_A, {
      monthlyCapCentavos: 50_000,
      maxPerQueryCentavos: 1_500,
      allowedProviders: [PROVIDER],
    });
    const ids = nextIds('timezone');
    await core.ledgerService.reserve(TENANT_A, {
      mandateId: mandate.id,
      ...ids,
      providerId: PROVIDER,
      amountCentavos: 360,
    });
    await core.ledgerService.settle(TENANT_A, {
      taskId: ids.taskId,
      toolUseId: ids.toolUseId,
    });

    const app = buildApp(core);
    const dec31 = await asAdmin(
      request(app).get('/v1/spending?from=2026-12-31&to=2026-12-31'),
    );
    expect(dec31.status).toBe(200);
    expect(dec31.body.history.totals.COMPRA).toBe(1);
    expect(
      dec31.body.history.events.some((event: { type: string }) => event.type === 'COMPRA'),
    ).toBe(true);

    const jan01 = await asAdmin(
      request(app).get('/v1/spending?from=2027-01-01&to=2027-01-01'),
    );
    expect(jan01.status).toBe(200);
    expect(jan01.body.history.totals.COMPRA).toBe(0);
  });
});
