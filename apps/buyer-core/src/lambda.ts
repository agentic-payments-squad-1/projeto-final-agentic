import type { Express } from 'express';
import path from 'node:path';
import { criarAplicacao } from './composition';
import {
  loadConfig,
  resolveSigningSecret,
  type SecretsManagerLike,
} from './config';
import type { DocumentClientLike } from './adapters/dynamodb/keys';
import {
  getEventMethod,
  getEventPath,
  handleApiGatewayV2Event,
  type ApiGatewayV2Event,
  type ApiGatewayV2Result,
} from './http/api-gateway-v2';
import {
  createCognitoTenantResolver,
  mapCognitoClaimsToTenant,
} from './tenant/cognito';

const LEDGER_PATH = '/v1/ledger';
const PUBLIC_LEDGER_READ = `${LEDGER_PATH}/reservations`;

export interface LambdaOptions {
  env?: NodeJS.ProcessEnv;
  secretsClient?: SecretsManagerLike;
  dynamoClient?: DocumentClientLike;
  clock?: () => Date;
  app?: Express;
}

const decodePath = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * Normaliza o caminho para a guarda do ledger: decodifica percent-encoding,
 * colapsa barras, resolve `.`/`..` e ignora maiúsculas/minúsculas, como o
 * roteador do Express faz por padrão.
 */
export const normalizeGuardPath = (raw: string): string => {
  let decoded = raw;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const next = decodePath(decoded);
    if (next === decoded) {
      break;
    }
    decoded = next;
  }
  const withSlashes = decoded.replace(/\\/g, '/').replace(/\/+/g, '/');
  const normalized = path.posix.normalize(withSlashes);
  const withLeading = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return withLeading.replace(/\/+$/, '').toLowerCase() || '/';
};

const isLedgerRoute = (method: string, normalizedPath: string): boolean => {
  const isLedger =
    normalizedPath === LEDGER_PATH || normalizedPath.startsWith(`${LEDGER_PATH}/`);
  if (!isLedger) {
    return false;
  }
  return !(method === 'GET' && normalizedPath === PUBLIC_LEDGER_READ);
};

const ledgerForbidden = (): ApiGatewayV2Result => ({
  statusCode: 403,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    error: {
      code: 'LEDGER_NAO_PUBLICO',
      message: 'As rotas do ledger são internas e não estão disponíveis na entrada pública.',
    },
  }),
  isBase64Encoded: false,
});

const internalError = (): ApiGatewayV2Result => ({
  statusCode: 500,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ error: 'ERRO_INTERNO' }),
  isBase64Encoded: false,
});

const unauthorizedTenant = (): ApiGatewayV2Result => ({
  statusCode: 401,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ error: 'TENANT_NAO_IDENTIFICADO' }),
  isBase64Encoded: false,
});

/** Composition root da Lambda do Buyer para API Gateway v2. */
export const createLambdaHandler = (options: LambdaOptions = {}) => {
  let appPromise: Promise<Express> | undefined;

  const getApp = (): Promise<Express> => {
    if (options.app) {
      return Promise.resolve(options.app);
    }
    if (!appPromise) {
      appPromise = (async () => {
        const env = options.env ?? process.env;
        const config = loadConfig(env);
        const signingSecret = await resolveSigningSecret(config, {
          env,
          client: options.secretsClient,
        });
        return criarAplicacao({
          config,
          signingSecret,
          tenantResolver: createCognitoTenantResolver(),
          dynamoClient: options.dynamoClient,
          clock: options.clock,
        });
      })().catch((error: unknown) => {
        appPromise = undefined;
        throw error;
      });
    }
    return appPromise;
  };

  return async (event: ApiGatewayV2Event): Promise<ApiGatewayV2Result> => {
    const method = getEventMethod(event);
    const path = getEventPath(event);
    const normalizedPath = normalizeGuardPath(path);
    if (isLedgerRoute(method, normalizedPath)) {
      return ledgerForbidden();
    }

    const tenant = mapCognitoClaimsToTenant(
      event.requestContext?.authorizer?.jwt?.claims,
    );
    if (normalizedPath !== '/health' && !tenant) {
      return unauthorizedTenant();
    }

    try {
      const app = await getApp();
      return await handleApiGatewayV2Event(app, event, { tenant });
    } catch {
      return internalError();
    }
  };
};

export const handler = createLambdaHandler();

export default handler;
