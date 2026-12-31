import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { InMemoryBuyerRepository } from '../src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../src/repositories/in-memory-recipient-lookup';
import { TENANT_ALPHA, createSeedData, seedLines } from '../src/seed/seed-data';

const COMPANY = TENANT_ALPHA;
const ACTOR = 'analyst-a';
const NOW = '2026-12-30T12:00:00.000Z';

const buildApp = () => {
  const seed = createSeedData();
  return createApp({
    repository: new InMemoryBuyerRepository(seed),
    recipientLookup: new InMemoryRecipientLookup(seed.recipients),
    clock: () => new Date(NOW),
  });
};

const payload = {
  linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
  beneficiarioNome: 'Distribuidora Alfa Ltda',
  beneficiarioCnpj: '11.222.333/0001-81',
  categoriaServico: 'insumos',
};

const asTenant = (req: request.Test): request.Test =>
  req.set('x-company-id', COMPANY).set('x-actor-id', ACTOR);

describe('API de boletos/lote', () => {
  it('ingere boleto, lista o lote, detalha e alimenta triagem/decisões via analyze', async () => {
    const app = buildApp();

    const ingest = await asTenant(request(app).post('/v1/boletos').send(payload));
    expect(ingest.status).toBe(201);
    expect(ingest.body.boleto).toMatchObject({
      companyId: COMPANY,
      linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
      source: 'PORTAL',
      beneficiarioCnpj: '11222333000181',
      incluidoPor: ACTOR,
      triagem: null,
      decisao: { status: 'PENDING', triageStatus: null },
    });

    const before = await asTenant(request(app).get('/v1/boletos'));
    expect(before.status).toBe(200);
    expect(before.body.boletos).toHaveLength(1);
    expect(before.body.verificadoAs).toBeNull();

    const analyze = await asTenant(request(app).post('/v1/boletos/analyze').send({
      source: 'ERP',
      linhaDigitavel: payload.linhaDigitavel,
      beneficiarioNome: payload.beneficiarioNome,
      beneficiarioCnpj: payload.beneficiarioCnpj,
      categoriaServico: payload.categoriaServico,
      bancoCodigo: '001',
      valorCentavos: 160_000,
      vencimento: '2027-01-15',
    }));
    expect(analyze.status).toBe(200);
    expect(analyze.body.decisao).toBe('Pode pagar');

    const after = await asTenant(request(app).get('/v1/boletos'));
    expect(after.status).toBe(200);
    expect(after.body.verificadoAs).toBe(NOW);
    expect(after.body.boletos[0].triagem).toMatchObject({
      status: 'Pode pagar',
      motivo: analyze.body.motivo,
      analisadoEm: NOW,
    });

    const released = await asTenant(
      request(app).post('/v1/decisions/batch-release').send({ scope: 'COMPANY' }),
    );
    expect(released.status).toBe(200);
    expect(released.body.releasedCount).toBe(1);
    expect(released.body.released[0].linhaDigitavel).toBe(seedLines.ALPHA_OPEN_LINE_1);

    const detail = await asTenant(
      request(app).get(`/v1/boletos/${seedLines.ALPHA_OPEN_LINE_1}`),
    );
    expect(detail.status).toBe(200);
    expect(detail.body.boleto.decisao.status).toBe('RELEASED');
    expect(detail.body.boleto.analise.decisao).toBe('Pode pagar');
    expect(detail.body.boleto.auditoria).toHaveLength(1);
  });

  it('rejeita linha inválida, duplicada e boleto inexistente', async () => {
    const app = buildApp();

    const invalid = await asTenant(
      request(app).post('/v1/boletos').send({ ...payload, linhaDigitavel: '123' }),
    );
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.code).toBe('LINHA_DIGITAVEL_INVALIDA');

    const first = await asTenant(request(app).post('/v1/boletos').send(payload));
    expect(first.status).toBe(201);
    const duplicate = await asTenant(request(app).post('/v1/boletos').send(payload));
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('BOLETO_ALREADY_EXISTS');

    const missing = await asTenant(request(app).get(`/v1/boletos/${seedLines.ALPHA_OPEN_LINE_2}`));
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('BOLETO_NOT_FOUND');
  });

  it('aplica filtros de lote e isola empresa', async () => {
    const app = buildApp();
    await asTenant(request(app).post('/v1/boletos').send(payload));

    const empty = await request(app)
      .get('/v1/boletos')
      .set('x-company-id', 'company-b')
      .set('x-actor-id', 'analyst-b');
    expect(empty.status).toBe(200);
    expect(empty.body.boletos).toEqual([]);

    const filtered = await asTenant(request(app).get('/v1/boletos?decisao=PENDING&source=PORTAL'));
    expect(filtered.status).toBe(200);
    expect(filtered.body.boletos).toHaveLength(1);
    const none = await asTenant(request(app).get('/v1/boletos?decisao=RELEASED'));
    expect(none.body.boletos).toEqual([]);
  });
});
