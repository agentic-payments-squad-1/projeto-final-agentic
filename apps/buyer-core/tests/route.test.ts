import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { InMemoryBuyerRepository } from '../src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../src/repositories/in-memory-recipient-lookup';
import {
  createSeedData,
  seedLines,
  TENANT_ALPHA,
} from '../src/seed/seed-data';
import type { AnalyzeBoletoResponse } from '../src/domain/boleto';

const servers: Server[] = [];

const startServer = async (): Promise<string> => {
  const seed = createSeedData();
  const app = createApp({
    repository: new InMemoryBuyerRepository(seed),
    recipientLookup: new InMemoryRecipientLookup(seed.recipients),
    clock: () => new Date('2026-12-30T12:00:00.000Z'),
  });
  const server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  servers.push(server);
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
};

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        }),
    ),
  );
});

const validRequest = {
  source: 'ERP',
  linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
  beneficiarioNome: 'Distribuidora Alfa Ltda',
  beneficiarioCnpj: '11.222.333/0001-81',
  bancoCodigo: '001',
  valorCentavos: 160_000,
  vencimento: '2027-01-15',
  categoriaServico: 'insumos',
};

describe('POST /v1/boletos/analyze', () => {
  it('devolve a classificação explicável usando o companyId do header', async () => {
    const baseUrl = await startServer();

    const response = await fetch(`${baseUrl}/v1/boletos/analyze`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-company-id': TENANT_ALPHA,
      },
      body: JSON.stringify(validRequest),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as AnalyzeBoletoResponse;
    expect(body.decisao).toBe('Pode pagar');
    expect(body.classification).toBe('Pode pagar');
    expect(body.motivo.length).toBeGreaterThan(0);
    expect(body.comparacao.cnpjImpresso).toBe('11222333000181');
    expect(body.comparacao.cnpjQueRecebe).toBe('11222333000181');
    expect(body.cnpjQueRecebe).toBe('11222333000181');
    expect(body.verificacaoPaga.custoCentavos).toBe(0);
    expect(body.verificacaoPaga.necessaria).toBe(false);
  });

  it('rejeita cnpjQueRecebe, dossiê, preço e limites enviados pelo cliente', async () => {
    const baseUrl = await startServer();

    const response = await fetch(`${baseUrl}/v1/boletos/analyze`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-company-id': TENANT_ALPHA,
      },
      body: JSON.stringify({
        ...validRequest,
        cnpjQueRecebe: '99999999000199',
        dossier: { cnpj: '11222333000181', riskLevel: 'low' },
        precoCentavos: 1,
        tetoMensalCentavos: 999_999,
      }),
    });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe('VALIDACAO_INVALIDA');
  });

  it('exige x-company-id e não aceita x-tenant-id', async () => {
    const baseUrl = await startServer();

    const missing = await fetch(`${baseUrl}/v1/boletos/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(validRequest),
    });
    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({ error: 'TENANT_NAO_IDENTIFICADO' });

    const oldHeader = await fetch(`${baseUrl}/v1/boletos/analyze`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-tenant-id': TENANT_ALPHA,
      },
      body: JSON.stringify(validRequest),
    });
    expect(oldHeader.status).toBe(401);
  });

  it('rejeita corpo inválido com erro explícito', async () => {
    const baseUrl = await startServer();

    const response = await fetch(`${baseUrl}/v1/boletos/analyze`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-company-id': TENANT_ALPHA,
      },
      body: JSON.stringify({ ...validRequest, valorCentavos: 10.5 }),
    });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; details?: unknown[] };
    expect(body.error).toBe('VALIDACAO_INVALIDA');
    expect(body.details?.length).toBeGreaterThan(0);
  });

  it('rejeita JSON malformado', async () => {
    const baseUrl = await startServer();

    const response = await fetch(`${baseUrl}/v1/boletos/analyze`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-company-id': TENANT_ALPHA,
      },
      body: '{"source":',
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'JSON_INVALIDO' });
  });
});
