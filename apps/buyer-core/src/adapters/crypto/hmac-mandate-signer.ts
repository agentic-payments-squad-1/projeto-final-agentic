import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type {
  MandateSigner,
  SignatureVerificationResult,
  SignedSignature,
} from '../../ports/signer';

const base64urlEncode = (value: Buffer | string): string =>
  Buffer.from(value).toString('base64url');

const base64urlDecode = (value: string): Buffer => Buffer.from(value, 'base64url');

export const sha256Hex = (value: Buffer | string): string =>
  createHash('sha256').update(value).digest('hex');

interface JwsHeader {
  alg: string;
  typ?: string;
  kid?: string;
}

/**
 * Seam de assinatura local/simulado para mandatos AP2.
 * Produz um JWS compacto real (HMAC-SHA256 via node:crypto) com payload no formato AP2.
 * Em producao deve ser substituido por assinatura assimetrica com chave protegida
 * (KMS/Secrets Manager) e o schema oficial do AP2.
 */
export class HmacMandateSigner implements MandateSigner {
  readonly algorithm = 'HS256';
  readonly kid: string;
  private readonly secret: Buffer;

  constructor(options: { secret: string | Buffer; kid?: string }) {
    const secret = options.secret;
    if (!secret || secret.length === 0) {
      throw new Error('Signing secret is required');
    }
    this.secret = typeof secret === 'string' ? Buffer.from(secret, 'utf8') : Buffer.from(secret);
    this.kid = options.kid ?? 'local-hs256';
  }

  async sign(payload: Record<string, unknown>): Promise<SignedSignature> {
    const header: JwsHeader = { alg: this.algorithm, typ: 'JWT', kid: this.kid };
    const encodedHeader = base64urlEncode(JSON.stringify(header));
    const encodedPayload = base64urlEncode(JSON.stringify(payload));
    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const signature = createHmac('sha256', this.secret).update(signingInput).digest('base64url');
    const jws = `${signingInput}.${signature}`;

    return {
      jws,
      algorithm: this.algorithm,
      kid: this.kid,
      digest: sha256Hex(jws),
      payload,
    };
  }

  async verify(jws: string): Promise<SignatureVerificationResult> {
    const parts = jws.split('.');
    if (parts.length !== 3) {
      return { valid: false, reason: 'INVALID_JWS_FORMAT' };
    }
    const [encodedHeader, encodedPayload, signature] = parts;

    let header: JwsHeader;
    try {
      header = JSON.parse(base64urlDecode(encodedHeader).toString('utf8')) as JwsHeader;
    } catch {
      return { valid: false, reason: 'INVALID_HEADER' };
    }
    if (header.alg !== this.algorithm || header.kid !== this.kid) {
      return { valid: false, reason: 'UNSUPPORTED_ALGORITHM_OR_KID' };
    }

    const expected = createHmac('sha256', this.secret)
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest();
    const provided = base64urlDecode(signature);
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      return { valid: false, reason: 'INVALID_SIGNATURE' };
    }

    try {
      const payload = JSON.parse(base64urlDecode(encodedPayload).toString('utf8')) as Record<
        string,
        unknown
      >;
      return { valid: true, payload };
    } catch {
      return { valid: false, reason: 'INVALID_PAYLOAD' };
    }
  }
}
