import { DynamoDBClient, type DynamoDBClientConfig } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

export const createDynamoDocumentClient = (
  region: string,
  config: Partial<DynamoDBClientConfig> = {},
): DynamoDBDocumentClient =>
  DynamoDBDocumentClient.from(new DynamoDBClient({ ...config, region }), {
    marshallOptions: { removeUndefinedValues: true },
  });
