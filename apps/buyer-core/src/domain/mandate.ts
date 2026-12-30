import type { Centavos } from './money';

export type MandateStatus = 'DRAFT' | 'ACTIVE' | 'REVOKED';
export type EffectiveMandateStatus = MandateStatus | 'EXPIRED';

export interface Ap2MandatePayload {
  typ: 'ap2.mandate';
  version: '1';
  mandateId: string;
  companyId: string;
  limits: {
    currency: 'BRL';
    unit: 'centavos';
    maxPerQueryCentavos: Centavos;
    monthlyCapCentavos: Centavos;
  };
  allowedProviders: string[];
  validUntil: string;
  issuedAt: string;
  issuer: string;
  nonce: string;
}

export interface SignedMandate {
  format: 'ap2-mandate-jws';
  jws: string;
  algorithm: string;
  kid: string;
  signedAt: string;
  digest: string;
  payload: Ap2MandatePayload;
}

export interface Mandate {
  id: string;
  companyId: string;
  status: MandateStatus;
  maxPerQueryCentavos: Centavos;
  monthlyCapCentavos: Centavos;
  allowedProviders: string[];
  validUntil: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  version: number;
  signedMandate?: SignedMandate;
  signedAt?: string;
  revokedAt?: string;
  revokedBy?: string;
  revocationReason?: string;
}

export interface MandateView {
  id: string;
  companyId: string;
  status: EffectiveMandateStatus;
  maxPerQueryCentavos: Centavos;
  monthlyCapCentavos: Centavos;
  allowedProviders: string[];
  validUntil: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  version: number;
  signedMandate?: SignedMandate;
  signedAt?: string;
  revokedAt?: string;
  revokedBy?: string;
  revocationReason?: string;
}

export const effectiveMandateStatus = (mandate: Mandate, now: Date): EffectiveMandateStatus => {
  if (mandate.status === 'ACTIVE' && new Date(mandate.validUntil).getTime() <= now.getTime()) {
    return 'EXPIRED';
  }
  return mandate.status;
};

export const toMandateView = (mandate: Mandate, now: Date): MandateView => ({
  ...mandate,
  allowedProviders: [...mandate.allowedProviders],
  status: effectiveMandateStatus(mandate, now),
});
