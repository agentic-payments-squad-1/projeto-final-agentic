import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { InMemoryBuyerRepository } from '../../src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../../src/repositories/in-memory-recipient-lookup';
import { createSeedData } from '../../src/seed/seed-data';
import {
  ACTOR_A,
  COMPANY_A,
  baseSeed,
  createTestSystem,
  line,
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

const asA = (req: request.Test): request.Test =>
  req.set('x-company-id', COMPANY_A).set('x-actor-id', ACTOR_A);

describe('GET /v1/decisions — histórico', () => {
  it('lista, filtra, pagina e totaliza eventos de decisão da empresa', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);

    await asA(request(app).post('/v1/decisions/batch-release').send({ scope: 'COMPANY' }));
    await asA(
      request(app)
        .post(`/v1/decisions/${L(102)}/release`)
        .send({ justification: 'fornecedor conferido' }),
    );
    await asA(request(app).post(`/v1/decisions/${L(104)}/hold`).send({ reason: 'aguardando nota' }));
    await asA(request(app).post(`/v1/decisions/${L(104)}/undo`).send({ reason: 'voltando' }));

    const all = await asA(request(app).get('/v1/decisions'));
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(5);
    expect(all.body.totals).toEqual({ RELEASE: 3, HOLD: 1, UNDO: 1 });
    expect(all.body.events).toHaveLength(5);
    expect(all.body.actors).toEqual([ACTOR_A]);

    const releases = await asA(request(app).get('/v1/decisions?action=RELEASE&pageSize=2'));
    expect(releases.status).toBe(200);
    expect(releases.body.total).toBe(3);
    expect(releases.body.pages).toBe(2);
    expect(releases.body.events).toHaveLength(2);
    expect(releases.body.totals).toEqual({ RELEASE: 3, HOLD: 0, UNDO: 0 });

    const byResult = await asA(request(app).get('/v1/decisions?result=Confirmar+antes'));
    expect(byResult.status).toBe(200);
    expect(byResult.body.events.every((event: { triageStatus: string }) => event.triageStatus === 'Confirmar antes')).toBe(true);

    const search = await asA(request(app).get('/v1/decisions?search=voltando'));
    expect(search.status).toBe(200);
    expect(search.body.events).toHaveLength(1);
    expect(search.body.events[0].action).toBe('UNDO');
  });

  it('isola empresa e valida período', async () => {
    const system = createTestSystem(baseSeed());
    const app = buildApp(system);
    await asA(request(app).post(`/v1/decisions/${L(101)}/release`).send({}));

    const otherCompany = await request(app)
      .get('/v1/decisions')
      .set('x-company-id', 'company-b')
      .set('x-actor-id', 'analyst-b');
    expect(otherCompany.status).toBe(200);
    expect(otherCompany.body.events).toEqual([]);

    const invalid = await asA(request(app).get('/v1/decisions?from=2026-12-30&to=2026-12-01'));
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('interpreta from e to no fuso de São Paulo', async () => {
    const system = createTestSystem(
      baseSeed(),
      () => new Date('2027-01-01T01:00:00.000Z'),
    );
    const app = buildApp(system);
    await asA(request(app).post(`/v1/decisions/${L(101)}/release`).send({}));

    const dec31 = await asA(
      request(app).get('/v1/decisions?from=2026-12-31&to=2026-12-31'),
    );
    expect(dec31.status).toBe(200);
    expect(dec31.body.events).toHaveLength(1);
    expect(dec31.body.events[0].occurredAt).toBe('2027-01-01T01:00:00.000Z');

    const jan01 = await asA(
      request(app).get('/v1/decisions?from=2027-01-01&to=2027-01-01'),
    );
    expect(jan01.status).toBe(200);
    expect(jan01.body.events).toEqual([]);
  });
});
