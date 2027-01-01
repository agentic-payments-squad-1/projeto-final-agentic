import { describe, expect, it, vi } from 'vitest';
import {
  LOCAL_DEV_SIGNING_SECRET,
  loadConfig,
  readSigningSecret,
  resolveSigningSecret,
} from '../src/config';
import { DEFAULT_MAX_PER_QUERY_CENTAVOS, DEFAULT_MONTHLY_CAP_CENTAVOS } from '../src/domain/money';

describe('loadConfig', () => {
  it('usa defaults de RN04/RN05 em centavos', () => {
    const config = loadConfig({});
    expect(config.defaultMaxPerQueryCentavos).toBe(DEFAULT_MAX_PER_QUERY_CENTAVOS);
    expect(config.defaultMaxPerQueryCentavos).toBe(1500);
    expect(config.defaultMonthlyCapCentavos).toBe(DEFAULT_MONTHLY_CAP_CENTAVOS);
    expect(config.defaultMonthlyCapCentavos).toBe(50000);
    expect(config.storage).toBe('memory');
  });

  it('permite configurar tetos por ambiente', () => {
    const config = loadConfig({
      BUYER_DEFAULT_MAX_PER_QUERY_CENTAVOS: '600',
      BUYER_DEFAULT_MONTHLY_CAP_CENTAVOS: '6000',
      BUYER_STORAGE: 'dynamodb',
      BUYER_DYNAMODB_TABLE: 'buyer-table',
    });
    expect(config.defaultMaxPerQueryCentavos).toBe(600);
    expect(config.defaultMonthlyCapCentavos).toBe(6000);
    expect(config.storage).toBe('dynamodb');
    expect(config.dynamoTableName).toBe('buyer-table');
  });

  it('exige segredo de assinatura explícito em produção e rejeita segredo curto', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow();
    expect(() =>
      loadConfig({ NODE_ENV: 'production', BUYER_MANDATE_SIGNING_SECRET: 'short' }),
    ).toThrow();
    const config = loadConfig({
      NODE_ENV: 'production',
      BUYER_MANDATE_SIGNING_SECRET: 'production-secret-value',
    });
    expect(config.signingSecret).toBe('production-secret-value');
  });

  it('aceita o ARN do segredo em produção e resolve pelo Secrets Manager', async () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      BUYER_MANDATE_SIGNING_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123:secret:buyer',
    });
    expect(config.signingSecret).toBeUndefined();
    expect(config.signingSecretArn).toBe(
      'arn:aws:secretsmanager:us-east-1:123:secret:buyer',
    );

    const send = vi.fn().mockResolvedValue({ SecretString: 'segredo-da-aws-123456' });
    await expect(
      resolveSigningSecret(config, { client: { send } }),
    ).resolves.toBe('segredo-da-aws-123456');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]?.input?.SecretId).toBe(config.signingSecretArn);
  });

  it('usa fallback local seguro fora de produção e não aceita segredo curto', async () => {
    const config = loadConfig({});
    expect(config.signingSecret).toBe(LOCAL_DEV_SIGNING_SECRET);
    await expect(resolveSigningSecret(config)).resolves.toBe(LOCAL_DEV_SIGNING_SECRET);

    const shortConfig = loadConfig({
      BUYER_MANDATE_SIGNING_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123:secret:buyer',
    });
    await expect(
      resolveSigningSecret(shortConfig, {
        client: { send: vi.fn().mockResolvedValue({ SecretString: 'short' }) },
      }),
    ).rejects.toThrow('Segredo de assinatura inválido.');
  });

  it('lê SecretBinary e recusa segredo vazio', async () => {
    await expect(
      readSigningSecret('arn:secret', {
        client: {
          send: vi.fn().mockResolvedValue({
            SecretBinary: Buffer.from('segredo-binario-123456'),
          }),
        },
      }),
    ).resolves.toBe('segredo-binario-123456');

    await expect(
      readSigningSecret('arn:secret', {
        client: { send: vi.fn().mockResolvedValue({}) },
      }),
    ).rejects.toThrow('Segredo de assinatura vazio ou ausente.');
  });
});
