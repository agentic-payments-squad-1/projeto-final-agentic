import { describe, it, expect } from 'vitest';
import { loadConfig, type SellerConfig } from '../src/config';
import { buildOffers, findOfferByPath } from '../src/offer';

describe('loadConfig', () => {
  it('deve carregar valores padrão quando variáveis de ambiente não estão definidas', () => {
    const originalEnv = { ...process.env };
    delete process.env.SELLER_NAME;
    delete process.env.SELLER_NETWORK;
    delete process.env.SELLER_AMOUNT;
    delete process.env.SELLER_CURRENCY;
    delete process.env.SELLER_DESCRIPTION;
    process.env.SELLER_PAY_TO = '0xdefault';
    process.env.SELLER_ASSET = '0xdefault';

    try {
      const config = loadConfig();
      expect(config.name).toBe('Confere Seller');
      expect(config.network).toBe('eip155:84532');
      expect(config.amount).toBe('0');
      expect(config.currency).toBe('USDC');
    } finally {
      process.env = originalEnv;
    }
  });

  it('deve carregar valores das variáveis de ambiente quando definidas', () => {
    const originalEnv = { ...process.env };
    process.env.SELLER_NAME = 'Test Seller';
    process.env.SELLER_PAY_TO = '0x1234';
    process.env.SELLER_ASSET = '0xUSDC';
    process.env.SELLER_AMOUNT = '200';

    try {
      const config = loadConfig();
      expect(config.name).toBe('Test Seller');
      expect(config.payTo).toBe('0x1234');
      expect(config.asset).toBe('0xUSDC');
      expect(config.amount).toBe('200');
    } finally {
      process.env = originalEnv;
    }
  });

  it('deve rejeitar configuração inválida', () => {
    const originalEnv = { ...process.env };
    delete process.env.SELLER_PAY_TO;

    try {
      expect(() => loadConfig()).toThrow();
    } finally {
      process.env = originalEnv;
    }
  });
});

describe('buildOffers', () => {
  const config: SellerConfig = {
    name: 'Confere Seller',
    network: 'eip155:84532',
    payTo: '0xabc',
    asset: '0xUSDC',
    amount: '1500',
    currency: 'USDC',
    description: 'Dossiê antifraude',
  };

  it('deve retornar uma oferta com os dados do config', () => {
    const offers = buildOffers(config);
    expect(offers).toHaveLength(1);
    expect(offers[0].method).toBe('POST');
    expect(offers[0].path).toBe('/v1/risk-dossier');
    expect(offers[0].payment.payTo).toBe('0xabc');
    expect(offers[0].payment.amount).toBe('1500');
    expect(offers[0].payment.network).toBe('eip155:84532');
    expect(offers[0].payment.asset).toBe('0xUSDC');
  });
});

describe('findOfferByPath', () => {
  const config: SellerConfig = {
    name: 'Confere Seller',
    network: 'eip155:84532',
    payTo: '0xabc',
    asset: '0xUSDC',
    amount: '1500',
    currency: 'USDC',
    description: 'Dossiê antifraude',
  };

  it('deve encontrar oferta por caminho existente', () => {
    const offer = findOfferByPath('/v1/risk-dossier', config);
    expect(offer).toBeDefined();
    expect(offer?.path).toBe('/v1/risk-dossier');
  });

  it('deve retornar undefined para caminho inexistente', () => {
    const offer = findOfferByPath('/v1/outro', config);
    expect(offer).toBeUndefined();
  });
});
