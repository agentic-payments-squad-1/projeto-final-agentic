export interface SignedSignature {
  jws: string;
  algorithm: string;
  kid: string;
  digest: string;
  payload: Record<string, unknown>;
}

export interface SignatureVerificationResult {
  valid: boolean;
  payload?: Record<string, unknown>;
  reason?: string;
}

export interface MandateSigner {
  readonly algorithm: string;
  readonly kid: string;
  sign(payload: Record<string, unknown>): Promise<SignedSignature>;
  verify(jws: string): Promise<SignatureVerificationResult>;
}
