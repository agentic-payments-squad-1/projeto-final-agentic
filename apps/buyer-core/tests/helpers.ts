import { HmacMandateSigner } from '../src/adapters/crypto/hmac-mandate-signer';
import { createInMemoryBuyerCore, type BuyerCore } from '../src/core';
import type { Clock } from '../src/ports/clock';
import type { TenantContext } from '../src/tenant/tenant-context';
import type { CreateMandateInput } from '../src/services/mandate-service';

export const NOW = '2026-12-30T12:00:00.000Z';
export const VALID_UNTIL = '2027-01-15T23:59:59.000Z';
export const PROVIDER = 'seller-risk';
export const PROVIDER_BASIC = 'seller-basic';

export const TENANT_A: TenantContext = {
  companyId: 'company-a',
  actorId: 'manager-a',
  role: 'ADMIN',
};
export const TENANT_B: TenantContext = {
  companyId: 'company-b',
  actorId: 'manager-b',
  role: 'ADMIN',
};

export class FixedClock implements Clock {
  private current: Date;

  constructor(iso: string = NOW) {
    this.current = new Date(iso);
  }

  now(): Date {
    return new Date(this.current);
  }

  set(iso: string): void {
    this.current = new Date(iso);
  }

  advanceMs(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export const testSigner = (): HmacMandateSigner =>
  new HmacMandateSigner({ secret: 'test-secret-123456', kid: 'test-kid' });

export const createTestCore = (
  clock: Clock = new FixedClock(),
  defaults?: { maxPerQueryCentavos?: number; monthlyCapCentavos?: number },
): BuyerCore =>
  createInMemoryBuyerCore({
    signer: testSigner(),
    clock,
    defaults,
  });

export const createSignedMandate = async (
  core: BuyerCore,
  tenant: TenantContext = TENANT_A,
  overrides: Partial<CreateMandateInput> = {},
) => {
  const created = await core.mandateService.create(tenant, {
    allowedProviders: [PROVIDER, PROVIDER_BASIC],
    validUntil: VALID_UNTIL,
    ...overrides,
  });
  return core.mandateService.sign(tenant, created.id);
};

let sequence = 0;
export const nextIds = (prefix: string): { taskId: string; toolUseId: string } => {
  sequence += 1;
  return {
    taskId: `${prefix}-task-${sequence}`,
    toolUseId: `${prefix}-tool-${sequence}`,
  };
};
