import { z } from 'zod';

export const SellerConfigSchema = z.object({
  name: z.string().default('Confere Seller'),
  network: z.string().default('eip155:84532'),
  payTo: z.string().min(1, 'payTo é obrigatório'),
  asset: z.string(),
  amount: z.string().default('0'),
  currency: z.string().default('USDC'),
  description: z.string(),
});

export type SellerConfig = z.infer<typeof SellerConfigSchema>;

export interface Offer {
  method: string;
  path: string;
  description: string;
  payment: {
    scheme: string;
    network: string;
    asset: string;
    payTo: string;
    amount: string;
  };
}

export const loadConfig = (): SellerConfig => {
  const raw = {
    name: process.env.SELLER_NAME ?? 'Confere Seller',
    network: process.env.SELLER_NETWORK ?? 'eip155:84532',
    payTo: process.env.SELLER_PAY_TO ?? '',
    asset: process.env.SELLER_ASSET ?? '',
    amount: process.env.SELLER_AMOUNT ?? '0',
    currency: process.env.SELLER_CURRENCY ?? 'USDC',
    description: process.env.SELLER_DESCRIPTION ?? 'Dossiê antifraude de beneficiário para um boleto já triado.',
  };

  return SellerConfigSchema.parse(raw);
};
