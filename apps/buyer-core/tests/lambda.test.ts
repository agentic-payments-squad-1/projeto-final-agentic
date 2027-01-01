import { describe, expect, it, vi } from 'vitest';
import { HmacMandateSigner } from '../src/adapters/crypto/hmac-mandate-signer';
import type { DocumentClientLike } from '../src/adapters/dynamodb/keys';
import { createLambdaHandler } from '../src/lambda';
import { seedLines } from '../src/seed/seed-data';
import type { ApiGatewayV2Event } from '../src/http/api-gateway-v2';

const claims = (
  groups: string[],
  sub = 'user-alpha',
): Record<string, unknown> => ({
  sub,
  'cognito:groups': groups,
});

const event = (
  method: string,
  rawPath: string,
  options: {
    body?: unknown;
    claims?: Record<string, unknown>;
    headers?: Record<string, string>;
    rawQueryString?: string;
  } = {},
): ApiGatewayV2Event => ({
  rawPath,
  rawQueryString: options.rawQueryString,
  headers: {
    'content-type': 'application/json',
    ...(options.headers ?? {}),
  },
  body:
    options.body === undefined
      ? undefined
      : typeof options.body === 'string'
        ? options.body
        : JSON.stringify(options.body),
  requestContext: {
    http: { method, path: rawPath },
    ...(options.claims
      ? { authorizer: { jwt: { claims: options.claims } } }
      : {}),
  },
});

const parseBody = (result: { body: string }) => JSON.parse(result.body) as any;

const validAnalyzeBody = {
  source: 'ERP',
  linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
  beneficiarioNome: 'Distribuidora Alfa Ltda',
  beneficiarioCnpj: '11.222.333/0001-81',
  bancoCodigo: '001',
  valorCentavos: 160_000,
  vencimento: '2027-01-15',
  categoriaServico: 'insumos',
};

describe('Lambda do Buyer (API Gateway v2)', () => {
  it('responde /health sem login e sem segredo', async () => {
    const handler = createLambdaHandler({ env: {} });
    const result = await handler(event('GET', '/health'));
    expect(result.statusCode).toBe(200);
    expect(parseBody(result)).toEqual({ status: 'ok', service: 'confere-buyer' });
  });

  it('mapeia claims Cognito para o tenant e isola empresas', async () => {
    const handler = createLambdaHandler({ env: {} });

    const created = await handler(
      event('POST', '/v1/mandates', {
        claims: claims(['empresa-alpha', 'admin']),
        body: {
          allowedProviders: ['seller-risk'],
          validUntil: '2027-01-15T23:59:59.000Z',
        },
      }),
    );
    expect(created.statusCode).toBe(201);
    expect(parseBody(created)).toMatchObject({
      companyId: 'empresa-alpha',
      createdBy: 'user-alpha',
    });

    const otherCompany = await handler(
      event('GET', '/v1/mandates', {
        claims: claims(['empresa-beta'], 'user-beta'),
      }),
    );
    expect(otherCompany.statusCode).toBe(200);
    expect(parseBody(otherCompany).mandates).toEqual([]);

    const missingCompany = await handler(
      event('GET', '/v1/mandates', { claims: claims(['admin']) }),
    );
    expect(missingCompany.statusCode).toBe(401);
    expect(parseBody(missingCompany)).toEqual({ error: 'TENANT_NAO_IDENTIFICADO' });

    const twoCompanies = await handler(
      event('GET', '/v1/mandates', {
        claims: claims(['empresa-alpha', 'empresa-beta']),
      }),
    );
    expect(twoCompanies.statusCode).toBe(401);
  });

  it('exige perfil admin para criar mandato e aceita analista nas demais rotas', async () => {
    const handler = createLambdaHandler({ env: {} });

    const analystCreate = await handler(
      event('POST', '/v1/mandates', {
        claims: claims(['empresa-alpha']),
        body: {
          allowedProviders: ['seller-risk'],
          validUntil: '2027-01-15T23:59:59.000Z',
        },
      }),
    );
    expect(analystCreate.statusCode).toBe(403);

    const analystAnalyze = await handler(
      event('POST', '/v1/boletos/analyze', {
        claims: claims(['empresa-alpha']),
        body: validAnalyzeBody,
      }),
    );
    expect(analystAnalyze.statusCode).toBe(200);
    expect(parseBody(analystAnalyze).decisao).toBe('Pode pagar');
  });

  it('rejeita /v1/ledger/* internas na entrada pública sem inicializar a app', async () => {
    const handler = createLambdaHandler({
      env: {
        NODE_ENV: 'production',
        BUYER_MANDATE_SIGNING_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123:secret:buyer',
      },
      secretsClient: {
        send: vi.fn().mockRejectedValue(new Error('não deveria ler o segredo')),
      },
    });

    for (const [method, path] of [
      ['POST', '/v1/ledger/authorize'],
      ['POST', '/v1/ledger/reserve'],
      ['POST', '/v1/ledger/settle'],
      ['POST', '/v1/ledger/release'],
      ['GET', '/v1/ledger'],
      ['GET', '/v1/ledger/authorize'],
      ['POST', '/V1/LEDGER/authorize'],
      ['POST', '/v1/Ledger/reserve'],
      ['POST', '/v1/ledger/SETTLE'],
      ['POST', '/v1/ledger/authorize/'],
      ['POST', '//v1//ledger//release'],
      ['POST', '/v1/ledger/%61uthorize'],
      ['POST', '/v1/ledger/%2e%2e/ledger/authorize'],
      ['POST', '/v1/ledger/reservations'],
      ['GET', '/V1/LEDGER'],
    ] as const) {
      const result = await handler(
        event(method, path, {
          claims: claims(['empresa-alpha', 'admin']),
          body: {},
        }),
      );
      expect(result.statusCode).toBe(403);
      expect(parseBody(result).error.code).toBe('LEDGER_NAO_PUBLICO');
    }
  });

  it('mantém a leitura pública de reservas do ledger', async () => {
    const handler = createLambdaHandler({ env: {} });
    for (const path of [
      '/v1/ledger/reservations',
      '/v1/ledger/reservations/',
      '/V1/LEDGER/RESERVATIONS',
    ]) {
      const result = await handler(
        event('GET', path, {
          claims: claims(['empresa-alpha', 'admin']),
        }),
      );
      expect(result.statusCode).toBe(200);
      expect(parseBody(result)).toEqual({ reservations: [] });
    }
  });

  it('lê o segredo de assinatura pelo ARN no Secrets Manager sem expô-lo', async () => {
    const secretValue = 'segredo-produzido-pela-aws-123456';
    const send = vi.fn().mockResolvedValue({ SecretString: secretValue });
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const handler = createLambdaHandler({
      env: {
        NODE_ENV: 'production',
        BUYER_STORAGE: 'memory',
        BUYER_MANDATE_SIGNING_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123:secret:buyer',
        BUYER_MANDATE_SIGNING_KEY_ID: 'kid-prod',
      },
      secretsClient: { send },
    });

    const created = await handler(
      event('POST', '/v1/mandates', {
        claims: claims(['empresa-alpha', 'admin']),
        body: {
          allowedProviders: ['seller-risk'],
          validUntil: '2027-01-15T23:59:59.000Z',
        },
      }),
    );
    expect(created.statusCode).toBe(201);
    const mandateId = parseBody(created).id as string;

    const signed = await handler(
      event('POST', `/v1/mandates/${mandateId}/sign`, {
        claims: claims(['empresa-alpha', 'admin']),
        body: {},
      }),
    );
    expect(signed.statusCode).toBe(200);
    const jws = parseBody(signed).signedMandate.jws as string;
    expect(jws).not.toContain(secretValue);
    expect(signed.body).not.toContain(secretValue);

    const verified = await new HmacMandateSigner({
      secret: secretValue,
      kid: 'kid-prod',
    }).verify(jws);
    expect(verified.valid).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]?.input?.SecretId).toBe(
      'arn:aws:secretsmanager:us-east-1:123:secret:buyer',
    );
    expect(consoleSpy).not.toHaveBeenCalledWith(expect.stringContaining(secretValue));
    consoleSpy.mockRestore();
  });

  it('devolve 500 sem vazar segredo quando a leitura do Secrets Manager falha', async () => {
    const handler = createLambdaHandler({
      env: {
        NODE_ENV: 'production',
        BUYER_MANDATE_SIGNING_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123:secret:buyer',
      },
      secretsClient: {
        send: vi.fn().mockRejectedValue(new Error('AccessDeniedException')),
      },
    });

    const result = await handler(
      event('GET', '/v1/mandates', {
        claims: claims(['empresa-alpha', 'admin']),
      }),
    );
    expect(result.statusCode).toBe(500);
    expect(parseBody(result)).toEqual({ error: 'ERRO_INTERNO' });
  });

  it('mantém o tratamento de erros do app (JSON inválido e validação)', async () => {
    const handler = createLambdaHandler({ env: {} });

    const invalidJson = await handler(
      event('POST', '/v1/boletos/analyze', {
        claims: claims(['empresa-alpha']),
        body: '{"source":',
      }),
    );
    expect(invalidJson.statusCode).toBe(400);
    expect(parseBody(invalidJson)).toEqual({ error: 'JSON_INVALIDO' });

    const invalidBody = await handler(
      event('POST', '/v1/mandates', {
        claims: claims(['empresa-alpha', 'admin']),
        body: { allowedProviders: [] },
      }),
    );
    expect(invalidBody.statusCode).toBe(400);
    expect(parseBody(invalidBody).error.code).toBe('VALIDATION_ERROR');
  });

  it('usa os adapters DynamoDB quando BUYER_STORAGE=dynamodb', async () => {
    const items = new Map<string, Record<string, unknown>>();
    const client: DocumentClientLike = {
      async send(command: any) {
        const name = command.constructor.name as string;
        const input = command.input;
        if (name === 'PutCommand') {
          items.set(`${String(input.Item.pk)}|${String(input.Item.sk)}`, input.Item);
          return {};
        }
        if (name === 'GetCommand') {
          const item = items.get(`${String(input.Key.pk)}|${String(input.Key.sk)}`);
          return item ? { Item: item } : {};
        }
        if (name === 'QueryCommand') {
          const pk = input.ExpressionAttributeValues[':pk'];
          const prefix = String(input.ExpressionAttributeValues[':prefix']);
          return {
            Items: Array.from(items.values()).filter(
              (item) =>
                item.pk === pk &&
                typeof item.sk === 'string' &&
                item.sk.startsWith(prefix),
            ),
          };
        }
        throw new Error(`Comando inesperado: ${name}`);
      },
    };
    const handler = createLambdaHandler({
      env: {
        BUYER_STORAGE: 'dynamodb',
        BUYER_DYNAMODB_TABLE: 'buyer-table',
      },
      dynamoClient: client,
    });

    const ingest = await handler(
      event('POST', '/v1/boletos', {
        claims: claims(['empresa-alpha']),
        body: {
          linhaDigitavel: seedLines.ALPHA_OPEN_LINE_1,
          beneficiarioNome: 'Distribuidora Alfa Ltda',
          beneficiarioCnpj: '11.222.333/0001-81',
        },
      }),
    );
    expect(ingest.statusCode).toBe(201);
    expect(items.size).toBeGreaterThan(0);

    const list = await handler(
      event('GET', '/v1/boletos', {
        claims: claims(['empresa-alpha']),
      }),
    );
    expect(list.statusCode).toBe(200);
    expect(parseBody(list).boletos).toHaveLength(1);
  });
});
