import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { z } from 'zod';
import {
  DEFAULT_MAX_PER_QUERY_CENTAVOS,
  DEFAULT_MONTHLY_CAP_CENTAVOS,
} from './domain/money';

export const LOCAL_DEV_SIGNING_SECRET = 'local-dev-only-change-me';

export const BuyerConfigSchema = z.object({
  port: z.coerce.number().int().positive().default(3001),
  defaultMaxPerQueryCentavos: z.coerce.number().int().positive().default(DEFAULT_MAX_PER_QUERY_CENTAVOS),
  defaultMonthlyCapCentavos: z.coerce.number().int().positive().default(DEFAULT_MONTHLY_CAP_CENTAVOS),
  signingSecret: z.string().min(8).optional(),
  signingSecretArn: z.string().min(1).optional(),
  signingKeyId: z.string().min(1).default('local-hs256'),
  storage: z.enum(['memory', 'dynamodb']).default('memory'),
  dynamoTableName: z.string().min(1).default('confere-buyer-core'),
  awsRegion: z.string().min(1).default('us-east-1'),
});

export type BuyerConfig = z.infer<typeof BuyerConfigSchema>;

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): BuyerConfig => {
  const signingSecret = env.BUYER_MANDATE_SIGNING_SECRET;
  const signingSecretArn = env.BUYER_MANDATE_SIGNING_SECRET_ARN;

  if (env.NODE_ENV === 'production' && !signingSecret && !signingSecretArn) {
    throw new Error(
      'BUYER_MANDATE_SIGNING_SECRET ou BUYER_MANDATE_SIGNING_SECRET_ARN é obrigatório quando NODE_ENV=production.',
    );
  }

  const config = BuyerConfigSchema.parse({
    port: env.BUYER_CORE_PORT ?? env.PORT ?? 3001,
    defaultMaxPerQueryCentavos: env.BUYER_DEFAULT_MAX_PER_QUERY_CENTAVOS,
    defaultMonthlyCapCentavos: env.BUYER_DEFAULT_MONTHLY_CAP_CENTAVOS,
    signingSecret,
    signingSecretArn,
    signingKeyId: env.BUYER_MANDATE_SIGNING_KEY_ID,
    storage: env.BUYER_STORAGE,
    dynamoTableName: env.BUYER_DYNAMODB_TABLE,
    awsRegion: env.AWS_REGION,
  });

  if (!config.signingSecret && !config.signingSecretArn) {
    return { ...config, signingSecret: LOCAL_DEV_SIGNING_SECRET };
  }
  return config;
};

export interface SecretsManagerLike {
  send(command: any): Promise<any>;
}

export interface ReadSigningSecretOptions {
  region?: string;
  client?: SecretsManagerLike;
}

/** Lê o valor do segredo pelo ARN. Nunca registra o valor em log. */
export const readSigningSecret = async (
  arn: string,
  options: ReadSigningSecretOptions = {},
): Promise<string> => {
  const client =
    options.client ??
    new SecretsManagerClient({ region: options.region ?? process.env.AWS_REGION ?? 'us-east-1' });
  const result = (await client.send(new GetSecretValueCommand({ SecretId: arn }))) as {
    SecretString?: string;
    SecretBinary?: Uint8Array | Buffer;
  };

  if (typeof result.SecretString === 'string' && result.SecretString.length > 0) {
    return result.SecretString;
  }
  if (result.SecretBinary) {
    const value = Buffer.from(result.SecretBinary).toString('utf8');
    if (value.length > 0) {
      return value;
    }
  }
  throw new Error('Segredo de assinatura vazio ou ausente.');
};

export interface ResolveSigningSecretOptions extends ReadSigningSecretOptions {
  env?: NodeJS.ProcessEnv;
}

/**
 * Resolve o segredo de assinatura: valor explícito local, ARN no Secrets
 * Manager ou fallback seguro apenas fora de produção.
 */
export const resolveSigningSecret = async (
  config: BuyerConfig,
  options: ResolveSigningSecretOptions = {},
): Promise<string> => {
  if (config.signingSecret) {
    return config.signingSecret;
  }
  if (config.signingSecretArn) {
    const secret = await readSigningSecret(config.signingSecretArn, {
      region: config.awsRegion,
      client: options.client,
    });
    if (secret.length < 8) {
      throw new Error('Segredo de assinatura inválido.');
    }
    return secret;
  }
  if ((options.env ?? process.env).NODE_ENV === 'production') {
    throw new Error(
      'BUYER_MANDATE_SIGNING_SECRET ou BUYER_MANDATE_SIGNING_SECRET_ARN é obrigatório quando NODE_ENV=production.',
    );
  }
  return LOCAL_DEV_SIGNING_SECRET;
};
