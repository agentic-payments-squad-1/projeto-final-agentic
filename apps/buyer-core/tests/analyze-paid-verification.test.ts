import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { AnalyzeBoletoResponse } from '../src/domain/boleto';
import { buildLinhaDigitavel } from '../src/parser/febraban';
import type { BuyerSeedData } from '../src/repositories/in-memory-buyer-repository';
import { InMemoryBuyerRepository } from '../src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../src/repositories/in-memory-recipient-lookup';
import { TENANT_ALPHA, TENANT_BETA } from '../src/seed/seed-data';
import type { PaidVerificationPort, PaidVerificationRequest } from '../src/triage';

const CNPJ = '11222333000181';
const HIGH_VALUE_LINE = buildLinhaDigitavel({
  bancoCodigo: '001',
  campoLivre: '9'.padStart(25, '0'),
  fatorVencimento: 1692,
  valorCentavos: 1_000_000,
});

const highValueSeed = (): BuyerSeedData => ({
  suppliers: [
    {
      tenantId: TENANT_ALPHA,
      nome: 'Fornecedor Alto Ltda',
      cnpj: CNPJ,
      bancoCodigo: '001',
    },
  ],
  paymentHistory: [
    {
      tenantId: TENANT_ALPHA,
      paymentId: 'pag-alto-1',
      supplierCnpj: CNPJ,
      linhaDigitavel: HIGH_VALUE_LINE,
      valorCentavos: 1_000_000,
      paidAt: '2026-11-10T12:00:00.000Z',
    },
  ],
  payableBoletos: [
    {
      tenantId: TENANT_ALPHA,
      linhaDigitavel: HIGH_VALUE_LINE,
      supplierCnpj: CNPJ,
      beneficiarioNome: 'Fornecedor Alto Ltda',
      valorCentavos: 1_000_000,
      vencimento: '2027-01-15',
      categoriaServico: 'insumos',
    },
  ],
  paidBoletos: [],
  recipients: [{ linhaDigitavel: HIGH_VALUE_LINE, cnpjQueRecebe: CNPJ }],
});

const servers: Server[] = [];

const startServer = async (paidVerification?: PaidVerificationPort): Promise<string> => {
  const seed = highValueSeed();
  const app = createApp({
    repository: new InMemoryBuyerRepository(seed),
    recipientLookup: new InMemoryRecipientLookup(seed.recipients),
    clock: () => new Date('2026-12-30T12:00:00.000Z'),
    paidVerification,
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

const requestBody = {
  source: 'ERP',
  linhaDigitavel: HIGH_VALUE_LINE,
  beneficiarioNome: 'Fornecedor Alto Ltda',
  beneficiarioCnpj: CNPJ,
  categoriaServico: 'insumos',
};

const analyze = async (
  baseUrl: string,
  companyId = TENANT_ALPHA,
): Promise<AnalyzeBoletoResponse> => {
  const response = await fetch(`${baseUrl}/v1/boletos/analyze`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-company-id': companyId,
    },
    body: JSON.stringify(requestBody),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as AnalyzeBoletoResponse;
};

describe('verificação paga injetada no POST /v1/boletos/analyze', () => {
  it('sem porta disponível, fica em Confirmar antes e não escolhe oferta', async () => {
    const baseUrl = await startServer();
    const body = await analyze(baseUrl);

    expect(body.decisao).toBe('Confirmar antes');
    expect(body.motivo).toMatch(/verificação paga era necessária e não foi comprada/i);
    expect(body.verificacaoPaga.necessaria).toBe(true);
    expect(body.verificacaoPaga.deveComprar).toBe(false);
    expect(body.verificacaoPaga.motivoNaoComprar).toMatch(
      /não foi possível obter a verificação paga/i,
    );
    expect(body.verificacaoPaga.custoCentavos).toBe(0);
  });

  it('usa o dossiê do port injetado e o cache de 30 dias sem nova cobrança', async () => {
    const calls: PaidVerificationRequest[] = [];
    const paidVerification: PaidVerificationPort = {
      verify: async (request) => {
        calls.push(request);
        return {
          dossier: { cnpj: request.cnpj, riskLevel: 'low' },
          costCentavos: 1500,
        };
      },
    };
    const baseUrl = await startServer(paidVerification);

    const first = await analyze(baseUrl);
    expect(first.decisao).toBe('Pode pagar');
    expect(first.motivo).toMatch(/valor é alto e o dossiê indica risco baixo/i);
    expect(first.verificacaoPaga.necessaria).toBe(true);
    expect(first.verificacaoPaga.dossie).toEqual({
      utilizado: true,
      origem: 'consulta',
      risco: 'low',
    });
    expect(first.verificacaoPaga.custoCentavos).toBe(1500);
    expect(calls).toHaveLength(1);

    const second = await analyze(baseUrl);
    expect(second.decisao).toBe('Pode pagar');
    expect(second.verificacaoPaga.dossie).toEqual({
      utilizado: true,
      origem: 'cache',
      risco: 'low',
    });
    expect(second.verificacaoPaga.cache.utilizado).toBe(true);
    expect(second.verificacaoPaga.custoCentavos).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it('isola o cache de dossiê entre empresas', async () => {
    const calls: PaidVerificationRequest[] = [];
    const paidVerification: PaidVerificationPort = {
      verify: async (request) => {
        calls.push(request);
        return {
          dossier: { cnpj: request.cnpj, riskLevel: 'low' },
          costCentavos: 1500,
        };
      },
    };
    const baseUrl = await startServer(paidVerification);

    const alpha = await analyze(baseUrl, TENANT_ALPHA);
    expect(alpha.decisao).toBe('Pode pagar');
    expect(calls).toHaveLength(1);

    const beta = await analyze(baseUrl, TENANT_BETA);
    expect(beta.decisao).toBe('Confirmar antes');
    expect(beta.comparacao.fornecedor.conhecido).toBe(false);
    expect(beta.verificacaoPaga.necessaria).toBe(true);
    expect(beta.verificacaoPaga.dossie.origem).toBe('consulta');
    expect(beta.verificacaoPaga.custoCentavos).toBe(1500);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.tenantId).toBe(TENANT_BETA);
  });
});
