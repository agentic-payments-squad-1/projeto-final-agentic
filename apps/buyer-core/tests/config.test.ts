import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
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
});
