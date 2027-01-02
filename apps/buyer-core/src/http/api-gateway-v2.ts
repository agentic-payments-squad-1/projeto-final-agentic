import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import type { Express, Request, Response } from 'express';
import type { TenantContext } from '../tenant/tenant-context';
import { attachTenantToRequest } from '../tenant/cognito';

export interface ApiGatewayV2Event {
  rawPath?: string;
  rawQueryString?: string;
  queryStringParameters?: Record<string, string | undefined>;
  headers?: Record<string, string | undefined>;
  cookies?: string[];
  body?: string | null;
  isBase64Encoded?: boolean;
  httpMethod?: string;
  requestContext?: {
    http?: { method?: string; path?: string };
    authorizer?: { jwt?: { claims?: Record<string, unknown> } };
  };
}

export interface ApiGatewayV2Result {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  isBase64Encoded: boolean;
}

export interface HandleEventOptions {
  tenant?: TenantContext | null;
}

export const getEventMethod = (event: ApiGatewayV2Event): string =>
  (event.requestContext?.http?.method ?? event.httpMethod ?? 'GET').toUpperCase();

export const getEventPath = (event: ApiGatewayV2Event): string => {
  const raw = event.rawPath ?? event.requestContext?.http?.path ?? '/';
  const path = raw.split('?')[0] || '/';
  const withSlash = path.startsWith('/') ? path : `/${path}`;
  return withSlash.replace(/\/+$/, '') || '/';
};

const queryStringFromEvent = (event: ApiGatewayV2Event): string => {
  if (typeof event.rawQueryString === 'string') {
    return event.rawQueryString.replace(/^\?/, '');
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(event.queryStringParameters ?? {})) {
    if (value !== undefined) {
      params.append(key, value);
    }
  }
  return params.toString();
};

const headersFromEvent = (event: ApiGatewayV2Event): Record<string, string> => {
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(event.headers ?? {})) {
    if (value !== undefined) {
      headers[key.toLowerCase()] = value;
    }
  }
  if (event.cookies && event.cookies.length > 0) {
    headers.cookie = event.cookies.join('; ');
  }
  if (event.body !== undefined && event.body !== null && event.body !== '' && !headers['content-type']) {
    headers['content-type'] = 'application/json';
  }
  return headers;
};

const bodyBufferFromEvent = (event: ApiGatewayV2Event): Buffer => {
  if (event.body === undefined || event.body === null || event.body === '') {
    return Buffer.alloc(0);
  }
  const raw =
    typeof event.body === 'string' ? event.body : JSON.stringify(event.body);
  return event.isBase64Encoded ? Buffer.from(raw, 'base64') : Buffer.from(raw, 'utf8');
};

type LambdaRequest = Request & {
  complete: boolean;
  aborted: boolean;
  httpVersion: string;
  httpVersionMajor: number;
  httpVersionMinor: number;
};

const createRequest = (
  method: string,
  url: string,
  headers: Record<string, string>,
  body: Buffer,
): LambdaRequest => {
  const req = new Readable() as unknown as LambdaRequest;
  const socket = { remoteAddress: '127.0.0.1', encrypted: false };
  req.method = method;
  req.url = url;
  req.headers = headers;
  req.httpVersion = '1.1';
  req.httpVersionMajor = 1;
  req.httpVersionMinor = 1;
  (req as unknown as { socket: typeof socket; connection: typeof socket }).socket = socket;
  (req as unknown as { socket: typeof socket; connection: typeof socket }).connection = socket;
  req.complete = false;
  req.aborted = false;
  req._read = () => undefined;
  if (body.length > 0) {
    req.push(body);
  }
  req.push(null);
  req.complete = true;
  return req;
};

interface LambdaResponse extends EventEmitter {
  statusCode: number;
  statusMessage: string;
  headersSent: boolean;
  finished: boolean;
  writableEnded: boolean;
  socket: { writable: boolean };
  done: Promise<ApiGatewayV2Result>;
  setHeader(name: string, value: string | number | readonly string[]): this;
  getHeader(name: string): string | undefined;
  removeHeader(name: string): void;
  writeHead(statusCode: number, headers?: Record<string, string>): this;
  write(chunk: string | Buffer, encoding?: BufferEncoding, callback?: () => void): boolean;
  end(chunk?: string | Buffer, encoding?: BufferEncoding, callback?: () => void): this;
}

const createResponse = (): LambdaResponse => {
  const headers = new Map<string, string>();
  const chunks: Buffer[] = [];
  let resolveDone!: (result: ApiGatewayV2Result) => void;
  const done = new Promise<ApiGatewayV2Result>((resolve) => {
    resolveDone = resolve;
  });

  const response = new EventEmitter() as LambdaResponse;
  response.statusCode = 200;
  response.statusMessage = '';
  response.headersSent = false;
  response.finished = false;
  response.writableEnded = false;
  response.socket = { writable: true };
  response.done = done;

  response.setHeader = (name, value) => {
    headers.set(
      name.toLowerCase(),
      Array.isArray(value) ? value.map(String).join(', ') : String(value),
    );
    return response;
  };
  response.getHeader = (name) => headers.get(name.toLowerCase());
  response.removeHeader = (name) => {
    headers.delete(name.toLowerCase());
  };
  response.writeHead = (statusCode, extraHeaders) => {
    response.statusCode = statusCode;
    for (const [key, value] of Object.entries(extraHeaders ?? {})) {
      response.setHeader(key, value);
    }
    return response;
  };
  response.write = (chunk, encoding, callback) => {
    if (chunk !== undefined && chunk !== null) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding ?? 'utf8'));
    }
    if (callback) {
      callback();
    }
    return true;
  };
  response.end = (chunk, encoding, callback) => {
    if (typeof chunk === 'function') {
      callback = chunk;
      chunk = undefined;
    }
    if (typeof encoding === 'function') {
      callback = encoding;
      encoding = undefined;
    }
    if (chunk !== undefined && chunk !== null) {
      response.write(chunk, encoding);
    }
    if (!response.finished) {
      response.finished = true;
      response.writableEnded = true;
      response.headersSent = true;
      response.socket.writable = false;
      resolveDone({
        statusCode: response.statusCode,
        headers: Object.fromEntries(headers.entries()),
        body: Buffer.concat(chunks).toString('utf8'),
        isBase64Encoded: false,
      });
      response.emit('finish');
    }
    if (callback) {
      callback();
    }
    return response;
  };

  return response;
};

/** Converte um evento API Gateway v2 (payload 2.0) em uma chamada ao app Express. */
export const handleApiGatewayV2Event = async (
  app: Express,
  event: ApiGatewayV2Event,
  options: HandleEventOptions = {},
): Promise<ApiGatewayV2Result> => {
  const method = getEventMethod(event);
  const path = getEventPath(event);
  const query = queryStringFromEvent(event);
  const url = query ? `${path}?${query}` : path;
  const body = bodyBufferFromEvent(event);
  const headers = headersFromEvent(event);
  if (body.length > 0 && !headers['content-length']) {
    headers['content-length'] = String(body.length);
  }
  const req = createRequest(method, url, headers, body);
  const res = createResponse();
  attachTenantToRequest(req, options.tenant ?? null);

  try {
    app(req, res as unknown as Response);
  } catch {
    return {
      statusCode: 500,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ error: 'ERRO_INTERNO' }),
      isBase64Encoded: false,
    };
  }

  return res.done;
};
