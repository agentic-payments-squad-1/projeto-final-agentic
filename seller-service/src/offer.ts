import { type Offer, loadConfig, type SellerConfig } from './config';

export const buildOffers = (config?: SellerConfig): Offer[] => {
  const cfg = config ?? loadConfig();

  return [
    {
      method: 'POST',
      path: '/v1/risk-dossier',
      description: cfg.description,
      payment: {
        scheme: 'exact',
        network: cfg.network,
        asset: cfg.asset,
        payTo: cfg.payTo,
        amount: cfg.amount,
      },
    },
  ];
};

export const findOfferByPath = (path: string, config?: SellerConfig): Offer | undefined => {
  return buildOffers(config).find((offer) => offer.path === path);
};
