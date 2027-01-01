import express, { type ErrorRequestHandler, type Express } from 'express';
import type { BuyerRepository, RecipientLookup } from './ports/buyer-repository';
import { InMemoryBuyerRepository } from './repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from './repositories/in-memory-recipient-lookup';
import { analyzeBoletoRoute } from './routes/analyze';
import { health } from './routes/health';
import { createSeedData } from './seed/seed-data';
import { createAnalyzeBoletoService } from './services/analyze-boleto';
import {
  createHeaderTenantResolver,
  createTenantMiddleware,
  type TenantResolver,
} from './tenant/tenant-context';

export interface AppDependencies {
  repository: BuyerRepository;
  recipientLookup: RecipientLookup;
  tenantResolver?: TenantResolver;
  clock?: () => Date;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.use(express.json());

  const tenantResolver = deps.tenantResolver ?? createHeaderTenantResolver();
  const analyzeService = createAnalyzeBoletoService({
    repository: deps.repository,
    recipientLookup: deps.recipientLookup,
    clock: deps.clock,
  });

  app.get('/health', health);
  app.post(
    '/v1/boletos/analyze',
    createTenantMiddleware(tenantResolver),
    analyzeBoletoRoute(analyzeService),
  );

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ error: 'JSON_INVALIDO' });
      return;
    }
    res.status(500).json({ error: 'ERRO_INTERNO' });
  };
  app.use(errorHandler);

  return app;
}

export function createDefaultApp(): Express {
  const seed = createSeedData();
  return createApp({
    repository: new InMemoryBuyerRepository(seed),
    recipientLookup: new InMemoryRecipientLookup(seed.recipients),
    tenantResolver: createHeaderTenantResolver(process.env.BUYER_TENANT_HEADER ?? 'x-company-id'),
  });
}
