import express from 'express';
import { describe, expect, it } from 'vitest';
import { handleApiGatewayV2Event } from '../src/http/api-gateway-v2';

const app = express();
app.use(express.json());
app.all('/echo', (req, res) => {
  res.status(201).json({
    method: req.method,
    query: req.query,
    cookie: req.headers.cookie,
    body: req.body,
    contentType: req.headers['content-type'],
  });
});

describe('adaptador API Gateway v2', () => {
  it('converte query, cookies, headers e corpo base64', async () => {
    const payload = { ok: true };
    const result = await handleApiGatewayV2Event(app, {
      rawPath: '/echo',
      rawQueryString: 'month=2026-12&page=2',
      cookies: ['a=1', 'b=2'],
      headers: { 'Content-Type': 'application/json' },
      body: Buffer.from(JSON.stringify(payload)).toString('base64'),
      isBase64Encoded: true,
      requestContext: { http: { method: 'POST', path: '/echo' } },
    });

    expect(result.statusCode).toBe(201);
    expect(result.headers['content-type']).toContain('application/json');
    expect(JSON.parse(result.body)).toEqual({
      method: 'POST',
      query: { month: '2026-12', page: '2' },
      cookie: 'a=1; b=2',
      body: payload,
      contentType: 'application/json',
    });
  });

  it('monta a query a partir de queryStringParameters quando não há rawQueryString', async () => {
    const result = await handleApiGatewayV2Event(app, {
      rawPath: '/echo',
      queryStringParameters: { month: '2026-12', page: '2' },
      headers: { 'content-type': 'application/json' },
      requestContext: { http: { method: 'GET', path: '/echo' } },
    });

    expect(result.statusCode).toBe(201);
    expect(JSON.parse(result.body).query).toEqual({ month: '2026-12', page: '2' });
  });
});
