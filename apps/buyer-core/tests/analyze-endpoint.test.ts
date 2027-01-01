import type { Server } from 'http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { InMemoryBuyerRepository } from '../src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../src/repositories/in-memory-recipient-lookup';
import {
  createSeedData,
  seedLines,
  TENANT_ALPHA,
  TENANT_BETA,
} from '../src/seed/seed-data';
import type { TenantResolver } from '../src/tenant/tenant-context';

const FIXED_CLOCK = () => new Date('2026-12-30T12:00:00.000Z');

function buildApp(tenantResolver?: TenantResolver) {
  const seed = createSeedData();
  return createApp({
    repository: new InMemoryBuyerRepository(seed),
    recipientLookup: new InMemoryRecipientLookup(seed.recipients),
    clock: FIXED_CLOCK,
    tenantResolver,
  });
}

async function startServer(tenantResolver?: TenantResolver) {
  const app = buildApp(tenantResolver);
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Não foi possível obter a porta do servidor de teste');
  }
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
}

describe('POST /v1/boletos/analyze', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const started = await startServer();
    server = started.server;
    baseUrl = started.baseUrl;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  const postAnalyze = async (
    body: unknown,
    options: { tenantId?: string | null; headers?: Record<string, string> } = {},
  ) => {
    const tenantId = options.tenantId === undefined ? TENANT_ALPHA : options.tenantId;
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...(tenantId ? { 'x-company-id': tenantId } : {}),
      ...(options.headers ?? {}),
    };
    const response = await fetch(`${baseUrl}/v1/boletos/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as any };
  };

  const baseBody = (overrides: Record<string, unknown> = {}) => ({
    source: 'ERP',
    linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
    beneficiarioNome: 'Distribuidora Alfa Ltda',
    beneficiarioCnpj: '11.222.333/0001-81',
    categoriaServico: 'insumos',
    ...overrides,
  });

  it('retorna 200 com contrato normalizado para boleto válido e não pago', async () => {
    const { status, body } = await postAnalyze(baseBody());

    expect(status).toBe(200);
    expect(body.boleto).toEqual({
      source: 'ERP',
      linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
      beneficiarioNome: 'Distribuidora Alfa Ltda',
      beneficiarioCnpj: '11222333000181',
      bancoCodigo: '001',
      valorCentavos: 160000,
      vencimento: '2027-01-15',
      categoriaServico: 'insumos',
    });
    expect(body.parsed.valid).toBe(true);
    expect(body.parsed.bancoCodigo).toBe('001');
    expect(body.parsed.valorCentavos).toBe(160000);
    expect(body.parsed.vencimento).toBe('2027-01-15');
    expect(body.cnpjQueRecebe).toBe('11222333000181');
    expect(body.paid).toEqual({ isPaid: false, paidAt: null, paymentId: null });
    expect(body.classification).toBe('Pode pagar');
    expect(body.decisao).toBe('Pode pagar');
    expect(body.motivo).toMatch(/Todos os dados conferem/i);
    expect(body.comparacao.fornecedor.conhecido).toBe(true);
    expect(body.comparacao.banco.confere).toBe(true);
    expect(body.comparacao.valor.dentroDoLimite).toBe(true);
    expect(body.comparacao.cobrancaEsperada.confere).toBe(true);
    expect(body.comparacao.divergencias).toEqual([]);
    expect(body.verificacaoPaga.necessaria).toBe(false);
    expect(body.verificacaoPaga.custoCentavos).toBe(0);
    expect(body.reasons).toEqual([]);
  });

  it('classifica boleto já pago como "Não pagar" (RF05)', async () => {
    const { status, body } = await postAnalyze(
      baseBody({ linhaDigitavel: seedLines.ALPHA_PAID_LINE }),
    );

    expect(status).toBe(200);
    expect(body.classification).toBe('Não pagar');
    expect(body.reasons).toContain('BOLETO_JA_PAGO');
    expect(body.paid).toEqual({
      isPaid: true,
      paidAt: '2026-11-10T15:30:00.000Z',
      paymentId: 'pag-alpha-001',
    });
  });

  it('isola o status de pago entre tenants (RNF02)', async () => {
    const alphaPaidUnderBeta = await postAnalyze(
      baseBody({ linhaDigitavel: seedLines.ALPHA_PAID_LINE }),
      { tenantId: TENANT_BETA },
    );
    expect(alphaPaidUnderBeta.status).toBe(200);
    expect(alphaPaidUnderBeta.body.paid.isPaid).toBe(false);
    expect(alphaPaidUnderBeta.body.classification).toBe('Confirmar antes');
    expect(alphaPaidUnderBeta.body.decisao).toBe('Confirmar antes');
    expect(alphaPaidUnderBeta.body.verificacaoPaga.necessaria).toBe(true);
    expect(alphaPaidUnderBeta.body.verificacaoPaga.deveComprar).toBe(false);
    expect(alphaPaidUnderBeta.body.reasons).toEqual([]);

    const betaPaidUnderAlpha = await postAnalyze(
      baseBody({ linhaDigitavel: seedLines.BETA_PAID_LINE }),
      { tenantId: TENANT_ALPHA },
    );
    expect(betaPaidUnderAlpha.status).toBe(200);
    expect(betaPaidUnderAlpha.body.paid.isPaid).toBe(false);

    const betaPaidUnderBeta = await postAnalyze(
      baseBody({ linhaDigitavel: seedLines.BETA_PAID_LINE }),
      { tenantId: TENANT_BETA },
    );
    expect(betaPaidUnderBeta.status).toBe(200);
    expect(betaPaidUnderBeta.body.paid.isPaid).toBe(true);
    expect(betaPaidUnderBeta.body.classification).toBe('Não pagar');
    expect(betaPaidUnderBeta.body.reasons).toContain('BOLETO_JA_PAGO');
  });

  it('classifica linha com DV inválido como "Não pagar" (REQUISITOS §6)', async () => {
    const original = seedLines.ALPHA_OPEN_LINE_1;
    const replacement = original[32] === '9' ? '0' : '9';
    const invalidLine = `${original.slice(0, 32)}${replacement}${original.slice(33)}`;
    const { status, body } = await postAnalyze(baseBody({ linhaDigitavel: invalidLine }));

    expect(status).toBe(200);
    expect(body.parsed.valid).toBe(false);
    expect(body.parsed.errors).toContain('DV_GERAL_INVALIDO');
    expect(body.classification).toBe('Não pagar');
    expect(body.reasons).toContain('LINHA_DIGITAVEL_INVALIDA');
  });

  it('classifica linha malformada como "Não pagar"', async () => {
    const { status, body } = await postAnalyze(
      baseBody({ linhaDigitavel: '12345' }),
    );

    expect(status).toBe(200);
    expect(body.parsed.valid).toBe(false);
    expect(body.parsed.errors).toContain('TAMANHO_INVALIDO');
    expect(body.boleto.bancoCodigo).toBeNull();
    expect(body.boleto.valorCentavos).toBeNull();
    expect(body.boleto.vencimento).toBeNull();
    expect(body.cnpjQueRecebe).toBeNull();
    expect(body.classification).toBe('Não pagar');
    expect(body.reasons).toContain('LINHA_DIGITAVEL_INVALIDA');
  });

  it('classifica linha de arrecadação de 48 dígitos como "Não pagar" e não suportada', async () => {
    const { status, body } = await postAnalyze(baseBody({ linhaDigitavel: '8'.repeat(48) }));

    expect(status).toBe(200);
    expect(body.parsed.valid).toBe(false);
    expect(body.parsed.errors).toContain('LINHA_ARRECADACAO_NAO_SUPORTADA');
    expect(body.classification).toBe('Não pagar');
  });

  it('nunca aceita cnpjQueRecebe no corpo da requisição', async () => {
    const { status, body } = await postAnalyze(
      baseBody({ cnpjQueRecebe: '99999999000199' }),
    );

    expect(status).toBe(400);
    expect(body.error).toBe('VALIDACAO_INVALIDA');
    expect(body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'unrecognized_keys' }),
      ]),
    );
  });

  it('nunca aceita companyId/tenantId no corpo da requisição', async () => {
    const withCompany = await postAnalyze(baseBody({ companyId: TENANT_BETA }));
    expect(withCompany.status).toBe(400);
    expect(withCompany.body.error).toBe('VALIDACAO_INVALIDA');

    const withTenant = await postAnalyze(baseBody({ tenantId: TENANT_BETA }));
    expect(withTenant.status).toBe(400);
    expect(withTenant.body.error).toBe('VALIDACAO_INVALIDA');
  });

  it('rejeita requisição sem tenant identificado no servidor', async () => {
    const { status, body } = await postAnalyze(baseBody(), { tenantId: null });

    expect(status).toBe(401);
    expect(body).toEqual({ error: 'TENANT_NAO_IDENTIFICADO' });
  });

  it('retorna 400 para campos obrigatórios ausentes', async () => {
    const { status, body } = await postAnalyze({ linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1 });

    expect(status).toBe(400);
    expect(body.error).toBe('VALIDACAO_INVALIDA');
    expect(body.details.length).toBeGreaterThan(0);
  });

  it('retorna 400 para JSON inválido', async () => {
    const response = await fetch(`${baseUrl}/v1/boletos/analyze`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-company-id': TENANT_ALPHA,
      },
      body: '{invalid-json',
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'JSON_INVALIDO' });
  });

  it('valida campos opcionais contra o parser e rejeita divergência com 422', async () => {
    const ok = await postAnalyze(
      baseBody({
        bancoCodigo: '001',
        valorCentavos: 160000,
        vencimento: '2027-01-15',
      }),
    );
    expect(ok.status).toBe(200);

    const mismatch = await postAnalyze(
      baseBody({
        bancoCodigo: '237',
        valorCentavos: 999,
        vencimento: '2027-01-16',
      }),
    );
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.error).toBe('DADOS_DIVERGENTES_DA_LINHA');
    expect(mismatch.body.details.map((item: any) => item.campo)).toEqual([
      'bancoCodigo',
      'valorCentavos',
      'vencimento',
    ]);
  });

  it('aceita um TenantResolver injetado (seam para substituir pelo Cognito)', async () => {
    const resolver: TenantResolver = (req) => {
      const identity = req.header('x-test-identity');
      if (identity === 'analista-alpha') {
        return { companyId: TENANT_ALPHA };
      }
      return null;
    };

    const started = await startServer(resolver);
    try {
      const response = await fetch(`${started.baseUrl}/v1/boletos/analyze`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-test-identity': 'analista-alpha',
        },
        body: JSON.stringify(baseBody({ linhaDigitavel: seedLines.ALPHA_PAID_LINE })),
      });
      const body = (await response.json()) as any;

      expect(response.status).toBe(200);
      expect(body.classification).toBe('Não pagar');
      expect(body.paid.isPaid).toBe(true);

      const unauthorized = await fetch(`${started.baseUrl}/v1/boletos/analyze`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(baseBody()),
      });
      expect(unauthorized.status).toBe(401);
    } finally {
      await new Promise<void>((resolve, reject) =>
        started.server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it('expõe /health', async () => {
    const response = await fetch(`${baseUrl}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', service: 'confere-buyer' });
  });
});
