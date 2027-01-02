import { z } from 'zod';
import {
  DEFAULT_MAX_PER_QUERY_CENTAVOS,
  DEFAULT_MONTHLY_CAP_CENTAVOS,
} from './domain/money';

export const BuyerConfigSchema = z.object({
  port: z.coerce.number().int().positive().default(3001),
  defaultMaxPerQueryCentavos: z.coerce.number().int().positive().default(DEFAULT_MAX_PER_QUERY_CENTAVOS),
  defaultMonthlyCapCentavos: z.coerce.number().int().positive().default(DEFAULT_MONTHLY_CAP_CENTAVOS),
  signingSecret: z.string().min(8).default('local-dev-only-change-me'),
  signingKeyId: z.string().min(1).default('local-hs256'),
  storage: z.enum(['memory', 'dynamodb']).default('memory'),
  dynamoTableName: z.string().min(1).default('confere-buyer-core'),
  awsRegion: z.string().min(1).default('us-east-1'),
});

export type BuyerConfig = z.infer<typeof BuyerConfigSchema>;

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): BuyerConfig => {
  if (env.NODE_ENV === 'production' && !env.BUYER_MANDATE_SIGNING_SECRET) {
    throw new Error(
      'BUYER_MANDATE_SIGNING_SECRET é obrigatório quando NODE_ENV=production.',
    );
  }

  return BuyerConfigSchema.parse({
    port: env.BUYER_CORE_PORT ?? env.PORT ?? 3001,
    defaultMaxPerQueryCentavos: env.BUYER_DEFAULT_MAX_PER_QUERY_CENTAVOS,
    defaultMonthlyCapCentavos: env.BUYER_DEFAULT_MONTHLY_CAP_CENTAVOS,
    signingSecret: env.BUYER_MANDATE_SIGNING_SECRET,
    signingKeyId: env.BUYER_MANDATE_SIGNING_KEY_ID,
    storage: env.BUYER_STORAGE,
    dynamoTableName: env.BUYER_DYNAMODB_TABLE,
    awsRegion: env.AWS_REGION,
  });
};
