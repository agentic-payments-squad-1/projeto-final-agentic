import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDiscoveryManifest } from '../src/offer';
import { createDiscoveryHandler } from '../src/routes/discovery';
import type { SellerConfig } from '../src/config';
import type { Server } from 'node:http';

describe('discovery routes', () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((error) => (error ? reject(error) : resolve()));
      });
      server = undefined;
    }
  });

  it('serve o mesmo manifesto público nas duas rotas', async () => {
    const config: SellerConfig = {
      name: 'Confere Seller',
      network: 'eip155:84532',
      payTo: '0xabc',
      asset: '0xUSDC',
      basicAmount: '200',
      fullAmount: '1500',
    };
    const app = express();
    const handler = createDiscoveryHandler(buildDiscoveryManifest(config));
    app.get('/.well-known/x402', handler);
    app.get('/.well-known/x402.json', handler);
    server = app.listen(0);

    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Não foi possível obter a porta do servidor de teste.');
    }

    const [manifestResponse, jsonResponse] = await Promise.all([
      fetch(`http://127.0.0.1:${address.port}/.well-known/x402`),
      fetch(`http://127.0.0.1:${address.port}/.well-known/x402.json`),
    ]);

    expect(manifestResponse.status).toBe(200);
    expect(jsonResponse.status).toBe(200);
    expect(manifestResponse.headers.get('content-type')).toContain('application/json');
    expect(jsonResponse.headers.get('content-type')).toContain('application/json');
    expect(await manifestResponse.json()).toEqual(await jsonResponse.json());
  });
});
