import { type Offer, loadConfig, type SellerConfig } from './config';

export const buildOffers = (config?: SellerConfig): Offer[] => {
  const cfg = config ?? loadConfig();

  return [
    {
      offerId: 'consulta-basica',
      precoReferenciaCentavos: 36,
      name: 'Consulta básica',
      method: 'POST',
      path: '/v1/risk-dossier',
      description: 'Consulta antifraude básica do beneficiário de um boleto.',
      conditions: ['Retorna a idade da empresa e a situação cadastral do CNPJ.'],
      payment: {
        scheme: 'exact',
        network: cfg.network,
        asset: cfg.asset,
        payTo: cfg.payTo,
        amount: cfg.basicAmount,
      },
    },
    {
      offerId: 'dossie-completo',
      precoReferenciaCentavos: 1403,
      name: 'Dossiê completo',
      method: 'POST',
      path: '/v1/risk-dossier',
      description: 'Dossiê antifraude completo do beneficiário de um boleto.',
      conditions: [
        'Inclui idade da empresa e situação cadastral do CNPJ.',
        'Inclui mudanças de sócios, ramo de atividade e denúncias.',
      ],
      payment: {
        scheme: 'exact',
        network: cfg.network,
        asset: cfg.asset,
        payTo: cfg.payTo,
        amount: cfg.fullAmount,
      },
    },
  ];
};

export const buildDiscoveryManifest = (config?: SellerConfig) => {
  const cfg = config ?? loadConfig();

  return {
    x402Version: 2,
    name: cfg.name,
    network: cfg.network,
    payTo: cfg.payTo,
    services: buildOffers(cfg),
  };
};

export const findOfferById = (offerId: string, config?: SellerConfig): Offer | undefined =>
  buildOffers(config).find((offer) => offer.offerId === offerId);

export interface PaymentChallenge {
  x402Version: 2;
  error: 'PAYMENT_REQUIRED';
  accepts: Array<{
    scheme: string;
    network: string;
    asset: string;
    payTo: string;
    amount: string;
  }>;
  expiresAt: string;
}

export const buildPaymentChallenge = (
  offer: Offer,
  now: Date = new Date(),
  validityMs = 15 * 60 * 1000,
): PaymentChallenge => ({
  x402Version: 2,
  error: 'PAYMENT_REQUIRED',
  accepts: [{
    scheme: offer.payment.scheme,
    network: offer.payment.network,
    asset: offer.payment.asset,
    payTo: offer.payment.payTo,
    amount: offer.payment.amount,
  }],
  expiresAt: new Date(now.getTime() + validityMs).toISOString(),
});
