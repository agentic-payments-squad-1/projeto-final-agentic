import { describe, it, expect } from 'vitest';
import { loadConfig, SellerConfigSchema, type SellerConfig } from '../src/config';
import { buildDiscoveryManifest, buildOffers, findOfferById } from '../src/offer';

describe('loadConfig', () => {
  it('deve aplicar padrões do nome e da rede e carregar os preços configurados', () => {
    const originalEnv = { ...process.env };
    delete process.env.SELLER_NAME;
    delete process.env.SELLER_NETWORK;
    process.env.SELLER_PAY_TO = '0xdefault';
    process.env.SELLER_ASSET = '0xdefault';
    process.env.SELLER_BASIC_AMOUNT = '200';
    process.env.SELLER_FULL_AMOUNT = '1403';

    try {
      const config = loadConfig();
      expect(config.name).toBe('Confere Seller');
      expect(config.network).toBe('eip155:84532');
      expect(config.basicAmount).toBe('200');
      expect(config.fullAmount).toBe('1403');
    } finally {
      process.env = originalEnv;
    }
  });

  it('deve carregar valores das variáveis de ambiente quando definidas', () => {
    const originalEnv = { ...process.env };
    process.env.SELLER_NAME = 'Test Seller';
    process.env.SELLER_PAY_TO = '0x1234';
    process.env.SELLER_ASSET = '0xUSDC';
    process.env.SELLER_BASIC_AMOUNT = '200';
    process.env.SELLER_FULL_AMOUNT = '1403';

    try {
      const config = loadConfig();
      expect(config.name).toBe('Test Seller');
      expect(config.payTo).toBe('0x1234');
      expect(config.asset).toBe('0xUSDC');
      expect(config.basicAmount).toBe('200');
      expect(config.fullAmount).toBe('1403');
    } finally {
      process.env = originalEnv;
    }
  });

  it('deve rejeitar configuração inválida', () => {
    const originalEnv = { ...process.env };
    delete process.env.SELLER_PAY_TO;
    process.env.SELLER_BASIC_AMOUNT = '200';
    process.env.SELLER_FULL_AMOUNT = '1403';

    try {
      expect(() => loadConfig()).toThrow();
    } finally {
      process.env = originalEnv;
    }
  });

  it('deve rejeitar preço de pagamento inválido ou sem ordem crescente', () => {
    const config = {
      name: 'Confere Seller',
      network: 'eip155:84532',
      payTo: '0xabc',
      asset: '0xUSDC',
      basicAmount: '1500',
      fullAmount: '1500',
    };

    expect(SellerConfigSchema.safeParse(config).success).toBe(false);
    expect(SellerConfigSchema.safeParse({ ...config, fullAmount: '0' }).success).toBe(false);
  });
});

describe('buildOffers', () => {
  const config: SellerConfig = {
    name: 'Confere Seller',
    network: 'eip155:84532',
    payTo: '0xabc',
    asset: '0xUSDC',
    basicAmount: '200',
    fullAmount: '1500',
  };

  it('deve publicar consulta básica e dossiê completo com preços e condições', () => {
    const offers = buildOffers(config);
    expect(offers).toHaveLength(2);
    expect(offers[0].offerId).toBe('consulta-basica');
    expect(offers[0].precoReferenciaCentavos).toBe(36);
    expect(offers[0].payment.amount).toBe('200');
    expect(offers[0].conditions).toContain('Retorna a idade da empresa e a situação cadastral do CNPJ.');
    expect(offers[1].offerId).toBe('dossie-completo');
    expect(offers[1].precoReferenciaCentavos).toBe(1403);
    expect(offers[1].payment.amount).toBe('1500');
    expect(offers[1].conditions).toContain('Inclui mudanças de sócios, ramo de atividade e denúncias.');
    expect(offers.every((offer) => offer.method === 'POST' && offer.path === '/v1/risk-dossier')).toBe(true);
    expect(offers.every((offer) => offer.payment.payTo === '0xabc')).toBe(true);
    expect(offers.every((offer) => offer.payment.network === 'eip155:84532')).toBe(true);
    expect(offers.every((offer) => offer.payment.asset === '0xUSDC')).toBe(true);
  });
});

describe('buildDiscoveryManifest', () => {
  const config: SellerConfig = {
    name: 'Confere Seller',
    network: 'eip155:84532',
    payTo: '0xabc',
    asset: '0xUSDC',
    basicAmount: '200',
    fullAmount: '1500',
  };

  it('deve refletir configuração e listar as duas ofertas', () => {
    const manifest = buildDiscoveryManifest(config);
    expect(manifest.x402Version).toBe(2);
    expect(manifest.name).toBe('Confere Seller');
    expect(manifest.network).toBe('eip155:84532');
    expect(manifest.payTo).toBe('0xabc');
    expect(manifest.services).toHaveLength(2);
  });

  it('deve encontrar uma oferta por identificador', () => {
    const offer = findOfferById('dossie-completo', config);
    expect(offer?.offerId).toBe('dossie-completo');
  });

  it('deve retornar undefined para identificador desconhecido', () => {
    const offer = findOfferById('oferta-inexistente', config);
    expect(offer).toBeUndefined();
  });
});
