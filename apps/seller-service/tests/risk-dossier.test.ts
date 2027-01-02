import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import type { SellerConfig } from '../src/config';
import { createRiskDossierHandler } from '../src/routes/risk-dossier';

describe('POST /v1/risk-dossier', () => {
  let server: Server | undefined;

  const config: SellerConfig = {
    name: 'Confere Seller',
    network: 'eip155:84532',
    payTo: '0x1111111111111111111111111111111111111111',
    asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
    basicAmount: '360',
    fullAmount: '14030',
  };

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((error) => (error ? reject(error) : resolve()));
      });
      server = undefined;
    }
  });

  const post = async (body: unknown) => {
    const app = express();
    app.use(express.json());
    app.post('/v1/risk-dossier', createRiskDossierHandler(config));
    server = app.listen(0);
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Não foi possível obter a porta do servidor de teste.');
    }

    return fetch(`http://127.0.0.1:${address.port}/v1/risk-dossier`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  };

  it.each([
    ['consulta-basica', '360'],
    ['dossie-completo', '14030'],
  ])('retorna 402 para %s sem pagamento', async (ofertaId, amount) => {
    const before = Date.now();
    const response = await post({
      ofertaId,
      cnpj: '11.222.333/0001-81',
      idempotencyKey: '00000000-0000-4000-8000-000000000001',
    });

    expect(response.status).toBe(402);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const header = response.headers.get('PAYMENT-REQUIRED');
    expect(header).toBeTruthy();
    const headerChallenge = JSON.parse(Buffer.from(header ?? '', 'base64').toString('utf8'));
    expect(headerChallenge.x402Version).toBe(2);
    expect(headerChallenge.resource.url).toContain('/v1/risk-dossier');
    const challenge = await response.json();
    expect(challenge.x402Version).toBe(2);
    expect(challenge.error).toBe('PAYMENT_REQUIRED');
    expect(challenge.resource.url).toContain('/v1/risk-dossier');
    expect(challenge.accepts).toHaveLength(1);
    expect(challenge.accepts[0]).toEqual({
      scheme: 'exact',
      network: 'eip155:84532',
      asset: config.asset,
      payTo: config.payTo,
      amount,
      maxTimeoutSeconds: 300,
      extra: {
        name: 'USDC',
        version: '2',
        assetTransferMethod: 'eip3009',
        paymentFlow: 'authorization',
      },
    });
    expect(headerChallenge.accepts).toEqual(challenge.accepts);
    expect(Date.parse(challenge.expiresAt)).toBeGreaterThan(before);
    expect(Date.parse(challenge.expiresAt) - before).toBeGreaterThanOrEqual(299 * 1000);
    expect(Date.parse(challenge.expiresAt) - before).toBeLessThanOrEqual(301 * 1000);
  });

  it.each([
    [{ ofertaId: 'inexistente', cnpj: '11222333000181', idempotencyKey: '00000000-0000-4000-8000-000000000001' }, 'ofertaId'],
    [{ ofertaId: 'consulta-basica', cnpj: '123', idempotencyKey: '00000000-0000-4000-8000-000000000001' }, 'cnpj'],
    [{ ofertaId: 'consulta-basica', cnpj: '11222333000181', idempotencyKey: 'invalida' }, 'idempotencyKey'],
  ])('rejeita payload inválido com 400', async (body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'INVALID_REQUEST' });
  });

  it('não permite que o cliente forneça termos de pagamento', async () => {
    const response = await post({
      ofertaId: 'consulta-basica',
      cnpj: '11222333000181',
      idempotencyKey: '00000000-0000-4000-8000-000000000001',
      amount: '1',
      payTo: '0x0000000000000000000000000000000000000000',
    });
    expect(response.status).toBe(400);
  });
});
