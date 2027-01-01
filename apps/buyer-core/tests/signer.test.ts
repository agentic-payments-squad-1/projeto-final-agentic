import { describe, expect, it } from 'vitest';
import { HmacMandateSigner } from '../src/adapters/crypto/hmac-mandate-signer';

describe('HmacMandateSigner (seam JWS local/simulado)', () => {
  const signer = new HmacMandateSigner({ secret: 'secret-a-123456', kid: 'kid-a' });

  it('assina e verifica um payload AP2-shaped com JWS compacto', async () => {
    const payload = {
      typ: 'ap2.mandate',
      version: '1',
      mandateId: 'mand_1',
      limits: { maxPerQueryCentavos: 1500, monthlyCapCentavos: 50000 },
    };
    const signed = await signer.sign(payload);

    expect(signed.jws.split('.')).toHaveLength(3);
    expect(signed.algorithm).toBe('HS256');
    expect(signed.kid).toBe('kid-a');
    expect(signed.digest).toMatch(/^[0-9a-f]{64}$/);

    const verified = await signer.verify(signed.jws);
    expect(verified.valid).toBe(true);
    expect(verified.payload).toEqual(payload);
  });

  it('rejeita payload adulterado', async () => {
    const signed = await signer.sign({ mandateId: 'mand_1', monthlyCapCentavos: 50000 });
    const [header, , signature] = signed.jws.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({ mandateId: 'mand_1', monthlyCapCentavos: 999999 }),
    ).toString('base64url');
    const tampered = `${header}.${tamperedPayload}.${signature}`;

    const verified = await signer.verify(tampered);
    expect(verified.valid).toBe(false);
    expect(verified.reason).toBe('INVALID_SIGNATURE');
  });

  it('rejeita assinatura feita com outro segredo', async () => {
    const otherSigner = new HmacMandateSigner({ secret: 'secret-b-654321', kid: 'kid-a' });
    const signed = await otherSigner.sign({ mandateId: 'mand_1' });

    const verified = await signer.verify(signed.jws);
    expect(verified.valid).toBe(false);
    expect(verified.reason).toBe('INVALID_SIGNATURE');
  });

  it('rejeita JWS malformado e algoritmo/kid inesperado', async () => {
    expect((await signer.verify('not-a-jws')).valid).toBe(false);
    expect((await signer.verify('a.b')).valid).toBe(false);

    const otherAlg = new HmacMandateSigner({ secret: 'secret-a-123456', kid: 'other-kid' });
    const signed = await otherAlg.sign({ mandateId: 'mand_1' });
    const verified = await signer.verify(signed.jws);
    expect(verified.valid).toBe(false);
    expect(verified.reason).toBe('UNSUPPORTED_ALGORITHM_OR_KID');
  });
});
