import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { HmacMandateSigner } from './adapters/crypto/hmac-mandate-signer';
import { DynamoAuditRepository } from './adapters/dynamodb/audit-repository';
import type { DocumentClientLike } from './adapters/dynamodb/keys';
import { DynamoLedgerRepository } from './adapters/dynamodb/ledger-repository';
import { DynamoMandateRepository } from './adapters/dynamodb/mandate-repository';
import { createDefaultApp } from './app';
import { loadConfig } from './config';
import { createBuyerCore, createInMemoryBuyerCore, type BuyerCore } from './core';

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
if (config.storage === 'dynamodb') {
  const documentClient = DynamoDBDocumentClient.from(
    new DynamoDBClient({ region: config.awsRegion }),
  );
  const client = documentClient as unknown as DocumentClientLike;
  core = createBuyerCore({
    mandateRepository: new DynamoMandateRepository(client, config.dynamoTableName),
    ledgerRepository: new DynamoLedgerRepository(client, config.dynamoTableName),
    auditRepository: new DynamoAuditRepository(client, config.dynamoTableName),
    signer,
    defaults,
  });
} else {
  core = createInMemoryBuyerCore({ signer, defaults });
}

const app = createDefaultApp({ buyerCore: core });

app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`Confere Buyer Core listening on port ${config.port}`);
});

export default app;
