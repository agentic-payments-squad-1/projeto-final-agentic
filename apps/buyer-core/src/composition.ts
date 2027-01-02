import type { Express } from 'express';
import { HmacMandateSigner } from './adapters/crypto/hmac-mandate-signer';
import { DynamoAuditRepository } from './adapters/dynamodb/audit-repository';
import { DynamoBoletoRepository } from './adapters/dynamodb/boleto-repository';
import { createDynamoDocumentClient } from './adapters/dynamodb/document-client';
import type { DocumentClientLike } from './adapters/dynamodb/keys';
import { DynamoLedgerRepository } from './adapters/dynamodb/ledger-repository';
import { DynamoMandateRepository } from './adapters/dynamodb/mandate-repository';
import { createDefaultApp } from './app';
import { BoletosService } from './boletos/service';
import type { BuyerConfig } from './config';
import { createBuyerCore, createInMemoryBuyerCore, type BuyerCore } from './core';
import type { DecisionService } from './decisions';
import { createDynamoDecisionSystem } from './decisions/adapters/dynamodb';
import type { DossierCache, PaidVerificationPort } from './triage';
import type { TenantResolver } from './tenant/tenant-context';

export interface CriarAplicacaoOptions {
  config: BuyerConfig;
  signingSecret: string;
  tenantResolver?: TenantResolver;
  dynamoClient?: DocumentClientLike;
  clock?: () => Date;
  buyerCore?: BuyerCore;
  decisionService?: DecisionService;
  boletosService?: BoletosService;
  paidVerification?: PaidVerificationPort;
  dossierCache?: DossierCache;
}

/** Monta o app HTTP do Buyer Core com o armazenamento e o segredo escolhidos. */
export function criarAplicacao(options: CriarAplicacaoOptions): Express {
  const signer = new HmacMandateSigner({
    secret: options.signingSecret,
    kid: options.config.signingKeyId,
  });
  const defaults = {
    maxPerQueryCentavos: options.config.defaultMaxPerQueryCentavos,
    monthlyCapCentavos: options.config.defaultMonthlyCapCentavos,
  };
  const now = options.clock ?? (() => new Date());

  if (options.config.storage === 'dynamodb') {
    const client =
      options.dynamoClient ??
      (createDynamoDocumentClient(options.config.awsRegion) as unknown as DocumentClientLike);
    const core =
      options.buyerCore ??
      createBuyerCore({
        mandateRepository: new DynamoMandateRepository(client, options.config.dynamoTableName),
        ledgerRepository: new DynamoLedgerRepository(client, options.config.dynamoTableName),
        auditRepository: new DynamoAuditRepository(client, options.config.dynamoTableName),
        signer,
        defaults,
      });
    const decisionSystem = createDynamoDecisionSystem(
      client,
      options.config.dynamoTableName,
      now,
    );
    const boletosService =
      options.boletosService ??
      new BoletosService({
        repository: new DynamoBoletoRepository(client, options.config.dynamoTableName),
        decisionRepository: decisionSystem.repository,
        decisionAuditStore: decisionSystem.audit,
        triageStore: decisionSystem.triage,
        now,
      });
    return createDefaultApp({
      tenantResolver: options.tenantResolver,
      buyerCore: core,
      decisionService: options.decisionService ?? decisionSystem.service,
      boletosService,
      paidVerification: options.paidVerification,
      dossierCache: options.dossierCache,
    });
  }

  const core =
    options.buyerCore ??
    createInMemoryBuyerCore({
      signer,
      defaults,
      clock: options.clock ? { now: () => options.clock!() } : undefined,
    });
  return createDefaultApp({
    tenantResolver: options.tenantResolver,
    buyerCore: core,
    decisionService: options.decisionService,
    boletosService: options.boletosService,
    paidVerification: options.paidVerification,
    dossierCache: options.dossierCache,
  });
}
