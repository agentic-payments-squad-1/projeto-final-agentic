import { z } from 'zod';

const positiveTokenAmount = z
  .string()
  .regex(/^[1-9]\d*$/, 'amount deve ser um inteiro positivo em unidades atômicas do token');

export const SellerConfigSchema = z.object({
  name: z.string().default('Confere Seller'),
  network: z.string().default('eip155:84532'),
  payTo: z.string().min(1, 'payTo é obrigatório'),
  asset: z.string().min(1, 'asset é obrigatório'),
  basicAmount: positiveTokenAmount,
  fullAmount: positiveTokenAmount,
}).superRefine((config, ctx) => {
  const amountsAreValidIntegers = [config.basicAmount, config.fullAmount].every((amount) =>
    /^[1-9]\d*$/.test(amount),
  );

  if (amountsAreValidIntegers && BigInt(config.basicAmount) >= BigInt(config.fullAmount)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['fullAmount'],
      message: 'fullAmount deve ser maior que basicAmount',
    });
  }
});

export type SellerConfig = z.infer<typeof SellerConfigSchema>;

export interface Offer {
  offerId: 'consulta-basica' | 'dossie-completo';
  precoReferenciaCentavos: number;
  name: string;
  method: string;
  path: string;
  description: string;
  conditions: string[];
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
    basicAmount: process.env.SELLER_BASIC_AMOUNT ?? '',
    fullAmount: process.env.SELLER_FULL_AMOUNT ?? '',
  };

  return SellerConfigSchema.parse(raw);
};
