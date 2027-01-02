import { HmacMandateSigner } from './adapters/crypto/hmac-mandate-signer';
import { DynamoAuditRepository } from './adapters/dynamodb/audit-repository';
import { DynamoBoletoRepository } from './adapters/dynamodb/boleto-repository';
import { createDynamoDocumentClient } from './adapters/dynamodb/document-client';
import type { DocumentClientLike } from './adapters/dynamodb/keys';
import { DynamoLedgerRepository } from './adapters/dynamodb/ledger-repository';
import { DynamoMandateRepository } from './adapters/dynamodb/mandate-repository';
import { createDefaultApp } from './app';
import { BoletosService } from './boletos/service';
import { loadConfig } from './config';
import { createBuyerCore, createInMemoryBuyerCore, type BuyerCore } from './core';
import { createDynamoDecisionSystem } from './decisions/adapters/dynamodb';

const config = loadConfig();
const signer = new HmacMandateSigner({
  secret: config.signingSecret,
  kid: config.signingKeyId,
});
const defaults = {
  maxPerQueryCentavos: config.defaultMaxPerQueryCentavos,
  monthlyCapCentavos: config.defaultMonthlyCapCentavos,
};

let core: BuyerCore;
let app: ReturnType<typeof createDefaultApp>;
if (config.storage === 'dynamodb') {
  const documentClient = createDynamoDocumentClient(config.awsRegion);
  const client = documentClient as unknown as DocumentClientLike;
  core = createBuyerCore({
    mandateRepository: new DynamoMandateRepository(client, config.dynamoTableName),
    ledgerRepository: new DynamoLedgerRepository(client, config.dynamoTableName),
    auditRepository: new DynamoAuditRepository(client, config.dynamoTableName),
    signer,
    defaults,
  });
  const decisionSystem = createDynamoDecisionSystem(
    client,
    config.dynamoTableName,
    () => new Date(),
  );
  const boletosService = new BoletosService({
    repository: new DynamoBoletoRepository(client, config.dynamoTableName),
    decisionRepository: decisionSystem.repository,
    decisionAuditStore: decisionSystem.audit,
    triageStore: decisionSystem.triage,
    now: () => new Date(),
  });
  app = createDefaultApp({
    buyerCore: core,
    decisionService: decisionSystem.service,
    boletosService,
  });
} else {
  core = createInMemoryBuyerCore({ signer, defaults });
  app = createDefaultApp({ buyerCore: core });
}

app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`Confere Buyer Core listening on port ${config.port}`);
});

export default app;
