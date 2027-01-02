import { Readable } from 'node:stream';
import type { DynamoDBClientConfig } from '@aws-sdk/client-dynamodb';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { DynamoAuditRepository } from '../src/adapters/dynamodb/audit-repository';
import { createDynamoDocumentClient } from '../src/adapters/dynamodb/document-client';
import type { DocumentClientLike } from '../src/adapters/dynamodb/keys';
import { DynamoLedgerRepository } from '../src/adapters/dynamodb/ledger-repository';
import { DynamoMandateRepository } from '../src/adapters/dynamodb/mandate-repository';
import { createDefaultApp } from '../src/app';
import { createBuyerCore } from '../src/core';
import { FixedClock, testSigner } from './helpers';

type CapturedRequest = {
  operation: string;
  body: Record<string, unknown>;
};

const createFakeDynamoTransport = () => {
  const requests: CapturedRequest[] = [];
  const storedItems: Array<Record<string, unknown>> = [];

  const requestHandler = {
    handle: async (request: any) => {
      const headers = request.headers ?? {};
      const targetHeader = Object.entries(headers).find(
        ([name]) => name.toLowerCase() === 'x-amz-target',
      );
      const operation = String(targetHeader?.[1] ?? '').split('.').pop() ?? '';
      const bodyText =
        typeof request.body === 'string'
          ? request.body
          : Buffer.from(request.body ?? '').toString('utf8');
      const body = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};
      requests.push({ operation, body });

      let responseBody: Record<string, unknown> = {};
      if (operation === 'PutItem') {
        storedItems.push(body.Item as Record<string, unknown>);
      } else if (operation === 'GetItem') {
        responseBody = {};
      } else if (operation === 'Query') {
        responseBody = { Items: [] };
      }

      return {
        response: {
          statusCode: 200,
          headers: { 'content-type': 'application/x-amz-json-1.0' },
          body: Readable.from([Buffer.from(JSON.stringify(responseBody))]),
        },
      };
    },
  };

  return { requestHandler, requests, storedItems };
};

const buildDynamoBackedApp = () => {
  const transport = createFakeDynamoTransport();
  const clientConfig: Partial<DynamoDBClientConfig> = {
    requestHandler: transport.requestHandler as any,
    credentials: { accessKeyId: 'test-key', secretAccessKey: 'test-secret' },
    maxAttempts: 1,
  };
  const documentClient = createDynamoDocumentClient('us-east-1', clientConfig);
  const client = documentClient as unknown as DocumentClientLike;
  const core = createBuyerCore({
    mandateRepository: new DynamoMandateRepository(client, 'buyer-table'),
    ledgerRepository: new DynamoLedgerRepository(client, 'buyer-table'),
    auditRepository: new DynamoAuditRepository(client, 'buyer-table'),
    signer: testSigner(),
    clock: new FixedClock(),
  });
  const app = createDefaultApp({ buyerCore: core });
  return { app, transport };
};

describe('DynamoDB document client marshalling', () => {
  it('returns the blocked-reserve business error and persists audit metadata without nested undefined values', async () => {
    const { app, transport } = buildDynamoBackedApp();

    const response = await request(app)
      .post('/v1/ledger/reserve')
      .set('x-company-id', 'company-a')
      .set('x-actor-role', 'ADMIN')
      .send({
        mandateId: 'missing-mandate',
        taskId: 'task-blocked',
        toolUseId: 'tool-blocked',
        providerId: 'seller-risk',
        amountCentavos: 1000,
      });

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      status: 'blocked',
      reason: 'MANDATE_NOT_FOUND',
    });

    const auditItems = transport.storedItems.filter(
      (item) =>
        (item.entityType as { S?: string } | undefined)?.S === 'AUDIT',
    );
    expect(auditItems).toHaveLength(1);

    const metadata = (auditItems[0].metadata as { M?: Record<string, unknown> } | undefined)?.M;
    expect(metadata).toBeDefined();
    expect(metadata).not.toHaveProperty('remainingCentavos');
    expect(metadata).not.toHaveProperty('existingMandateId');
    expect(metadata).not.toHaveProperty('existingProviderId');
    expect(metadata).not.toHaveProperty('existingAmountCentavos');
    expect(metadata).toHaveProperty('month');
    expect(transport.requests.some((entry) => entry.operation === 'PutItem')).toBe(true);
  });
});
