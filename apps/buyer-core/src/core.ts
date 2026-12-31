import { HmacMandateSigner } from './adapters/crypto/hmac-mandate-signer';
import { InMemoryAuditRepository } from './adapters/in-memory/audit-repository';
import { InMemoryLedgerRepository } from './adapters/in-memory/ledger-repository';
import { InMemoryMandateRepository } from './adapters/in-memory/mandate-repository';
import { systemClock, type Clock } from './ports/clock';
import type { AuditRepository } from './ports/audit-repository';
import type { LedgerRepository } from './ports/ledger-repository';
import type { MandateRepository } from './ports/mandate-repository';
import type { MandateSigner } from './ports/signer';
import { LedgerService } from './services/ledger-service';
import { MandateService, type MandateDefaults } from './services/mandate-service';
import { SpendingService } from './services/spending-service';

export interface BuyerCore {
  mandateService: MandateService;
  ledgerService: LedgerService;
  spendingService: SpendingService;
  auditRepository: AuditRepository;
}

export interface CreateBuyerCoreInput {
  mandateRepository: MandateRepository;
  ledgerRepository: LedgerRepository;
  auditRepository: AuditRepository;
  signer: MandateSigner;
  clock?: Clock;
  defaults?: Partial<MandateDefaults>;
}

export const createBuyerCore = (input: CreateBuyerCoreInput): BuyerCore => {
  const clock = input.clock ?? systemClock;
  return {
    mandateService: new MandateService(
      input.mandateRepository,
      input.ledgerRepository,
      input.auditRepository,
      input.signer,
      clock,
      input.defaults,
    ),
    ledgerService: new LedgerService(
      input.mandateRepository,
      input.ledgerRepository,
      input.auditRepository,
      input.signer,
      clock,
    ),
    spendingService: new SpendingService({
      mandateRepository: input.mandateRepository,
      ledgerRepository: input.ledgerRepository,
      auditRepository: input.auditRepository,
      clock,
    }),
    auditRepository: input.auditRepository,
  };
};

export interface InMemoryBuyerCoreOptions {
  signer?: MandateSigner;
  signingSecret?: string;
  signingKeyId?: string;
  clock?: Clock;
  defaults?: Partial<MandateDefaults>;
}

export const createInMemoryBuyerCore = (
  options: InMemoryBuyerCoreOptions = {},
): BuyerCore =>
  createBuyerCore({
    mandateRepository: new InMemoryMandateRepository(),
    ledgerRepository: new InMemoryLedgerRepository(),
    auditRepository: new InMemoryAuditRepository(),
    signer:
      options.signer ??
      new HmacMandateSigner({
        secret: options.signingSecret ?? 'local-dev-only-change-me',
        kid: options.signingKeyId ?? 'local-hs256',
      }),
    clock: options.clock,
    defaults: options.defaults,
  });
