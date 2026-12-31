import express, { type ErrorRequestHandler, type Express } from 'express';
import { BoletosService } from './boletos/service';
import { InMemoryBoletoRepository } from './boletos/adapters/in-memory';
import { createBoletosRouter } from './boletos/routes';
import { createInMemoryBuyerCore, type BuyerCore } from './core';
import {
  createDecisionsRouter,
  createInMemoryDecisionSystem,
  InMemoryDecisionAuditStore,
  InMemoryDecisionRepository,
  InMemoryTriageLookup,
  type DecisionService,
} from './decisions';
import { DomainError } from './domain/errors';
import { createAuditRouter } from './http/routes/audit';
import { createLedgerRouter } from './http/routes/ledger';
import { createMandatesRouter } from './http/routes/mandates';
import { createSpendingRouter } from './http/routes/spending';
import type { BuyerRepository, RecipientLookup } from './ports/buyer-repository';
import { systemClock, type Clock } from './ports/clock';
import type { MandateSigner } from './ports/signer';
import { InMemoryBuyerRepository } from './repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from './repositories/in-memory-recipient-lookup';
import { analyzeBoletoRoute } from './routes/analyze';
import { health } from './routes/health';
import { createSeedData } from './seed/seed-data';
import { createAnalyzeBoletoService } from './services/analyze-boleto';
import type { MandateDefaults } from './services/mandate-service';
import type { DossierCache, PaidVerificationPort } from './triage';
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
  buyerCore?: BuyerCore;
  mandateSigner?: MandateSigner;
  mandateDefaults?: Partial<MandateDefaults>;
  paidVerification?: PaidVerificationPort;
  dossierCache?: DossierCache;
  decisionService?: DecisionService;
  boletosService?: BoletosService;
  boletoRepository?: InMemoryBoletoRepository;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.use(express.json());

  const tenantResolver = deps.tenantResolver ?? createHeaderTenantResolver();
  const tenantMiddleware = createTenantMiddleware(tenantResolver);
  const decisionSystem = deps.decisionService
    ? null
    : createInMemoryDecisionSystem({ now: deps.clock });
  const decisionService = deps.decisionService ?? decisionSystem!.service;
  const boletosService =
    deps.boletosService ??
    new BoletosService({
      repository: deps.boletoRepository ?? new InMemoryBoletoRepository(),
      decisionRepository: decisionSystem?.repository ?? new InMemoryDecisionRepository(),
      decisionAuditStore: decisionSystem?.audit ?? new InMemoryDecisionAuditStore(),
      triageStore: decisionSystem?.triage ?? new InMemoryTriageLookup(),
      now: deps.clock ?? (() => new Date()),
    });
  const analyzeService = createAnalyzeBoletoService({
    repository: deps.repository,
    recipientLookup: deps.recipientLookup,
    clock: deps.clock,
    paidVerification: deps.paidVerification,
    dossierCache: deps.dossierCache,
    recordAnalysis: (companyId, response) =>
      boletosService.recordAnalysis(companyId, response),
  });
  const buyerClock: Clock = deps.clock ? { now: () => deps.clock!() } : systemClock;
  const buyerCore =
    deps.buyerCore ??
    createInMemoryBuyerCore({
      signer: deps.mandateSigner,
      clock: buyerClock,
      defaults: deps.mandateDefaults,
    });

  app.get('/health', health);
  app.post(
    '/v1/boletos/analyze',
    tenantMiddleware,
    analyzeBoletoRoute(analyzeService),
  );
  app.use('/v1/boletos', tenantMiddleware, createBoletosRouter(boletosService));
  app.use('/v1/mandates', tenantMiddleware, createMandatesRouter(buyerCore));
  app.use('/v1/ledger', tenantMiddleware, createLedgerRouter(buyerCore));
  app.use('/v1/audit', tenantMiddleware, createAuditRouter(buyerCore));
  app.use('/v1/spending', tenantMiddleware, createSpendingRouter(buyerCore));
  app.use(
    '/v1/decisions',
    tenantMiddleware,
    createDecisionsRouter({ decisionService }),
  );

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ error: 'JSON_INVALIDO' });
      return;
    }
    if (error instanceof DomainError) {
      const details = (error as DomainError & { details?: unknown }).details;
      res.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
          ...(details !== undefined ? { details } : {}),
        },
      });
      return;
    }
    res.status(500).json({ error: 'ERRO_INTERNO' });
  };
  app.use(errorHandler);

  return app;
}

export interface CreateDefaultAppOptions {
  buyerCore?: BuyerCore;
  tenantResolver?: TenantResolver;
  paidVerification?: PaidVerificationPort;
  dossierCache?: DossierCache;
  decisionService?: DecisionService;
  boletosService?: BoletosService;
}

export function createDefaultApp(options: CreateDefaultAppOptions = {}): Express {
  const seed = createSeedData();
  return createApp({
    repository: new InMemoryBuyerRepository(seed),
    recipientLookup: new InMemoryRecipientLookup(seed.recipients),
    tenantResolver:
      options.tenantResolver ??
      createHeaderTenantResolver(
        process.env.BUYER_TENANT_HEADER ?? 'x-company-id',
        process.env.BUYER_ACTOR_HEADER ?? 'x-actor-id',
      ),
    buyerCore: options.buyerCore,
    paidVerification: options.paidVerification,
    dossierCache: options.dossierCache,
    decisionService: options.decisionService,
    boletosService: options.boletosService,
  });
}
