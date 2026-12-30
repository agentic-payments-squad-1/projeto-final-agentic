import { describe, expect, it } from 'vitest';
import { InMemoryAuditRepository } from '../src/adapters/in-memory/audit-repository';
import { InMemoryLedgerRepository } from '../src/adapters/in-memory/ledger-repository';
import { InMemoryMandateRepository } from '../src/adapters/in-memory/mandate-repository';
import { createBuyerCore } from '../src/core';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/domain/errors';
import type { LedgerRepository } from '../src/ports/ledger-repository';
import type { MandateSigner } from '../src/ports/signer';
import { DEFAULT_MAX_PER_QUERY_CENTAVOS, DEFAULT_MONTHLY_CAP_CENTAVOS } from '../src/domain/money';
import {
  FixedClock,
  NOW,
  PROVIDER,
  PROVIDER_BASIC,
  TENANT_A,
  TENANT_B,
  VALID_UNTIL,
  createSignedMandate,
  createTestCore,
  testSigner,
} from './helpers';

describe('MandateService', () => {
  it('cria mandato DRAFT com defaults de REQUISITOS (RN04=1500, RN05=50000 centavos)', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);

    const mandate = await core.mandateService.create(TENANT_A, {
      allowedProviders: [` ${PROVIDER} `, PROVIDER, PROVIDER_BASIC],
      validUntil: VALID_UNTIL,
    });

    expect(mandate.status).toBe('DRAFT');
    expect(mandate.companyId).toBe('company-a');
    expect(mandate.maxPerQueryCentavos).toBe(DEFAULT_MAX_PER_QUERY_CENTAVOS);
    expect(mandate.maxPerQueryCentavos).toBe(1500);
    expect(mandate.monthlyCapCentavos).toBe(DEFAULT_MONTHLY_CAP_CENTAVOS);
    expect(mandate.monthlyCapCentavos).toBe(50000);
    expect(mandate.allowedProviders).toEqual([PROVIDER, PROVIDER_BASIC]);
    expect(mandate.validUntil).toBe(VALID_UNTIL);
    expect(mandate.createdAt).toBe(NOW);
    expect(mandate.createdBy).toBe('manager-a');
    expect(mandate.version).toBe(1);
    expect(mandate.signedMandate).toBeUndefined();

    const audit = await core.auditRepository.list(TENANT_A.companyId);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      type: 'MANDATE_CREATED',
      outcome: 'CREATED',
      mandateId: mandate.id,
      actorId: 'manager-a',
    });
  });

  it('aceita limites configuráveis por mandato', async () => {
    const core = createTestCore();
    const mandate = await core.mandateService.create(TENANT_A, {
      maxPerQueryCentavos: 1403,
      monthlyCapCentavos: 44100,
      allowedProviders: [PROVIDER],
      validUntil: VALID_UNTIL,
    });
    expect(mandate.maxPerQueryCentavos).toBe(1403);
    expect(mandate.monthlyCapCentavos).toBe(44100);
  });

  it('rejeita limites inválidos', async () => {
    const core = createTestCore();
    const base = { allowedProviders: [PROVIDER], validUntil: VALID_UNTIL };

    await expect(
      core.mandateService.create(TENANT_A, { ...base, maxPerQueryCentavos: 0 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      core.mandateService.create(TENANT_A, { ...base, monthlyCapCentavos: -1 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      core.mandateService.create(TENANT_A, {
        ...base,
        maxPerQueryCentavos: 2000,
        monthlyCapCentavos: 1000,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      core.mandateService.create(TENANT_A, { ...base, allowedProviders: ['   '] }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      core.mandateService.create(TENANT_A, {
        ...base,
        validUntil: '2026-12-30T11:59:59.000Z',
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      core.mandateService.create(TENANT_A, { ...base, validUntil: 'invalid-date' }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('assina mandato AP2 (ACTIVE) e produz JWS verificável com limites e nonce', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const created = await core.mandateService.create(TENANT_A, {
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 50000,
      allowedProviders: [PROVIDER],
      validUntil: VALID_UNTIL,
    });

    const signed = await core.mandateService.sign(TENANT_A, created.id);

    expect(signed.status).toBe('ACTIVE');
    expect(signed.signedAt).toBe(NOW);
    expect(signed.signedMandate).toBeDefined();
    expect(signed.signedMandate?.format).toBe('ap2-mandate-jws');
    expect(signed.signedMandate?.algorithm).toBe('HS256');
    expect(signed.signedMandate?.kid).toBe('test-kid');
    expect(signed.signedMandate?.jws.split('.')).toHaveLength(3);
    expect(signed.signedMandate?.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(signed.signedMandate?.payload).toMatchObject({
      typ: 'ap2.mandate',
      version: '1',
      mandateId: created.id,
      companyId: 'company-a',
      limits: {
        currency: 'BRL',
        unit: 'centavos',
        maxPerQueryCentavos: 1500,
        monthlyCapCentavos: 50000,
      },
      allowedProviders: [PROVIDER],
      validUntil: VALID_UNTIL,
      issuedAt: NOW,
      issuer: 'manager-a',
    });
    expect(signed.signedMandate?.payload.nonce).toBeTruthy();
    expect(signed.version).toBe(2);

    const verification = await testSigner().verify(signed.signedMandate!.jws);
    expect(verification.valid).toBe(true);

    const audit = await core.auditRepository.list(TENANT_A.companyId, {
      mandateId: created.id,
      type: 'MANDATE_SIGNED',
    });
    expect(audit).toHaveLength(1);
    expect(audit[0].mandateDigest).toBe(signed.signedMandate?.digest);
  });

  it('assinar é idempotente para mandato já ACTIVE', async () => {
    const core = createTestCore();
    const signed = await createSignedMandate(core);
    const again = await core.mandateService.sign(TENANT_A, signed.id);

    expect(again.signedMandate?.jws).toBe(signed.signedMandate?.jws);
    expect(again.version).toBe(signed.version);
    const audit = await core.auditRepository.list(TENANT_A.companyId, { type: 'MANDATE_SIGNED' });
    expect(audit).toHaveLength(1);
  });

  it('não assina mandato revogado ou expirado', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const created = await core.mandateService.create(TENANT_A, {
      allowedProviders: [PROVIDER],
      validUntil: VALID_UNTIL,
    });
    await core.mandateService.revoke(TENANT_A, created.id, 'teste');

    await expect(core.mandateService.sign(TENANT_A, created.id)).rejects.toBeInstanceOf(
      ConflictError,
    );

    const expiring = await core.mandateService.create(TENANT_A, {
      allowedProviders: [PROVIDER],
      validUntil: '2026-12-31T00:00:00.000Z',
    });
    clock.set('2026-12-31T00:00:00.000Z');
    await expect(core.mandateService.sign(TENANT_A, expiring.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('revoga imediatamente e de forma idempotente', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const signed = await createSignedMandate(core);

    clock.advanceMs(60_000);
    const revoked = await core.mandateService.revoke(TENANT_A, signed.id, 'suspeita de fraude');

    expect(revoked.status).toBe('REVOKED');
    expect(revoked.revokedAt).toBe(clock.now().toISOString());
    expect(revoked.revokedBy).toBe('manager-a');
    expect(revoked.revocationReason).toBe('suspeita de fraude');
    expect(revoked.version).toBe(signed.version + 1);

    const again = await core.mandateService.revoke(TENANT_A, signed.id, 'outro motivo');
    expect(again.revokedAt).toBe(revoked.revokedAt);
    expect(again.revocationReason).toBe('suspeita de fraude');

    const audit = await core.auditRepository.list(TENANT_A.companyId, {
      type: 'MANDATE_REVOKED',
    });
    expect(audit).toHaveLength(1);
    expect(audit[0].reason).toBe('suspeita de fraude');
  });

  it('consulta status efetivo EXPIRED após validUntil', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const signed = await createSignedMandate(core, TENANT_A, {
      validUntil: '2026-12-31T00:00:00.000Z',
    });

    expect(signed.status).toBe('ACTIVE');
    clock.set('2026-12-31T00:00:00.000Z');
    const fetched = await core.mandateService.get(TENANT_A, signed.id);
    expect(fetched.status).toBe('EXPIRED');
  });

  it('revogação concorrente com assinatura termina sempre em REVOKED', async () => {
    for (let index = 0; index < 10; index += 1) {
      const core = createTestCore();
      const draft = await core.mandateService.create(TENANT_A, {
        allowedProviders: [PROVIDER],
        validUntil: VALID_UNTIL,
      });

      const [signResult, revokeResult] = await Promise.allSettled([
        core.mandateService.sign(TENANT_A, draft.id),
        core.mandateService.revoke(TENANT_A, draft.id, 'corrida'),
      ]);

      expect(revokeResult.status).toBe('fulfilled');
      if (signResult.status === 'rejected') {
        expect(signResult.reason).toBeInstanceOf(ConflictError);
      }

      const finalMandate = await core.mandateService.get(TENANT_A, draft.id);
      expect(finalMandate.status).toBe('REVOKED');

      const decision = await core.ledgerService.authorize(TENANT_A, {
        mandateId: draft.id,
        taskId: `race-task-${index}`,
        toolUseId: `race-tool-${index}`,
        providerId: PROVIDER,
        amountCentavos: 100,
      });
      expect(decision).toMatchObject({ allowed: false, reason: 'MANDATE_REVOKED' });
    }
  });

  it('exige papel ADMIN para criar, assinar e revogar', async () => {
    const core = createTestCore();
    const analyst = { ...TENANT_A, role: 'ANALYST' as const };

    await expect(
      core.mandateService.create(analyst, {
        allowedProviders: [PROVIDER],
        validUntil: VALID_UNTIL,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const draft = await core.mandateService.create(TENANT_A, {
      allowedProviders: [PROVIDER],
      validUntil: VALID_UNTIL,
    });
    await expect(core.mandateService.sign(analyst, draft.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(core.mandateService.revoke(analyst, draft.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('mantém um único mandato ACTIVE por empresa', async () => {
    const core = createTestCore();
    const signed = await createSignedMandate(core);

    await expect(
      core.mandateService.create(TENANT_A, {
        allowedProviders: [PROVIDER],
        validUntil: VALID_UNTIL,
      }),
    ).rejects.toMatchObject({ code: 'MANDATE_ALREADY_ACTIVE' });

    await core.mandateService.revoke(TENANT_A, signed.id, 'troca');
    const next = await core.mandateService.create(TENANT_A, {
      allowedProviders: [PROVIDER],
      validUntil: VALID_UNTIL,
    });
    await expect(core.mandateService.sign(TENANT_A, next.id)).resolves.toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('bloqueia troca com reserva em andamento e preserva gasto do mês', async () => {
    const core = createTestCore();
    const old = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 5000,
    });

    const reserved = await core.ledgerService.reserve(TENANT_A, {
      mandateId: old.id,
      taskId: 'swap-task',
      toolUseId: 'swap-tool',
      providerId: PROVIDER,
      amountCentavos: 1000,
    });
    expect(reserved.status).toBe('reserved');
    await core.mandateService.revoke(TENANT_A, old.id, 'troca');

    await expect(
      core.mandateService.create(TENANT_A, {
        allowedProviders: [PROVIDER],
        validUntil: VALID_UNTIL,
      }),
    ).rejects.toMatchObject({ code: 'IN_FLIGHT_RESERVATIONS' });

    await core.ledgerService.settle(TENANT_A, { taskId: 'swap-task', toolUseId: 'swap-tool' });
    const next = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 5000,
    });
    const usage = await core.ledgerService.getUsage(TENANT_A, next.id);
    expect(usage).toMatchObject({
      monthlyCapCentavos: 5000,
      settledCentavos: 1000,
      remainingCentavos: 4000,
    });
  });

  it('aplica o novo teto total sobre o gasto já liquidado do mês', async () => {
    const core = createTestCore();
    const old = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 5000,
    });
    await core.ledgerService.reserve(TENANT_A, {
      mandateId: old.id,
      taskId: 'spent-task',
      toolUseId: 'spent-tool',
      providerId: PROVIDER,
      amountCentavos: 1000,
    });
    await core.ledgerService.settle(TENANT_A, {
      taskId: 'spent-task',
      toolUseId: 'spent-tool',
    });
    await core.mandateService.revoke(TENANT_A, old.id, 'novo limite');

    const next = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 2500,
      monthlyCapCentavos: 3000,
    });
    const usage = await core.ledgerService.getUsage(TENANT_A, next.id);
    expect(usage).toMatchObject({
      monthlyCapCentavos: 3000,
      settledCentavos: 1000,
      remainingCentavos: 2000,
    });

    const over = await core.ledgerService.authorize(TENANT_A, {
      mandateId: next.id,
      taskId: 'too-much',
      toolUseId: 'too-much',
      providerId: PROVIDER,
      amountCentavos: 2001,
    });
    expect(over).toMatchObject({ allowed: false, reason: 'MONTHLY_CAP_EXCEEDED' });

    const fits = await core.ledgerService.authorize(TENANT_A, {
      mandateId: next.id,
      taskId: 'fits',
      toolUseId: 'fits',
      providerId: PROVIDER,
      amountCentavos: 2000,
    });
    expect(fits).toMatchObject({ allowed: true, remainingAfterCentavos: 0 });
  });

  it('rejeita teto menor que o valor já liquidado no mês', async () => {
    const core = createTestCore();
    const old = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 5000,
    });
    await core.ledgerService.reserve(TENANT_A, {
      mandateId: old.id,
      taskId: 'spent-task',
      toolUseId: 'spent-tool',
      providerId: PROVIDER,
      amountCentavos: 1000,
    });
    await core.ledgerService.settle(TENANT_A, {
      taskId: 'spent-task',
      toolUseId: 'spent-tool',
    });
    await core.mandateService.revoke(TENANT_A, old.id);

    await expect(
      core.mandateService.create(TENANT_A, {
        maxPerQueryCentavos: 500,
        monthlyCapCentavos: 500,
        allowedProviders: [PROVIDER],
        validUntil: VALID_UNTIL,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('interpreta validUntil AAAA-MM-DD no fim do dia em America/Sao_Paulo', async () => {
    const core = createTestCore();
    const mandate = await core.mandateService.create(TENANT_A, {
      allowedProviders: [PROVIDER],
      validUntil: '2027-01-31',
    });
    expect(mandate.validUntil).toBe('2027-02-01T02:59:59.999Z');
  });

  it('isola mandatos por empresa (RNF02)', async () => {
    const core = createTestCore();
    const signed = await createSignedMandate(core, TENANT_A);

    await expect(core.mandateService.get(TENANT_B, signed.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(core.mandateService.revoke(TENANT_B, signed.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await core.mandateService.list(TENANT_B)).toEqual([]);
    expect(await core.mandateService.list(TENANT_A)).toHaveLength(1);
  });

  it('não persiste mandato ACTIVE se a assinatura AP2 não for verificável', async () => {
    const mandates = new InMemoryMandateRepository();
    const signer: MandateSigner = {
      algorithm: 'HS256',
      kid: 'broken-kid',
      sign: async (payload) => testSigner().sign(payload),
      verify: async () => ({ valid: false, reason: 'INVALID_SIGNATURE' }),
    };
    const core = createBuyerCore({
      mandateRepository: mandates,
      ledgerRepository: new InMemoryLedgerRepository(),
      auditRepository: new InMemoryAuditRepository(),
      signer,
      clock: new FixedClock(),
    });
    const draft = await core.mandateService.create(TENANT_A, {
      allowedProviders: [PROVIDER],
      validUntil: VALID_UNTIL,
    });

    await expect(core.mandateService.sign(TENANT_A, draft.id)).rejects.toMatchObject({
      code: 'MANDATE_SIGNATURE_INVALID',
    });
    const stored = await mandates.get(TENANT_A.companyId, draft.id);
    expect(stored?.status).toBe('DRAFT');
    expect(stored?.signedMandate).toBeUndefined();
    expect(
      await core.auditRepository.list(TENANT_A.companyId, { type: 'MANDATE_SIGNED' }),
    ).toHaveLength(0);
  });

  it('volta o mandato para DRAFT se a sincronização do teto mensal falhar', async () => {
    const mandates = new InMemoryMandateRepository();
    const ledgerBase = new InMemoryLedgerRepository();
    const ledger: LedgerRepository = {
      reserve: (input) => ledgerBase.reserve(input),
      settle: (input) => ledgerBase.settle(input),
      release: (input) => ledgerBase.release(input),
      getReservation: (companyId, taskId, toolUseId) =>
        ledgerBase.getReservation(companyId, taskId, toolUseId),
      listReservations: (companyId, filter) => ledgerBase.listReservations(companyId, filter),
      getUsage: (companyId, month, cap) => ledgerBase.getUsage(companyId, month, cap),
      applyMonthlyCap: async () => {
        throw new ConflictError('LEDGER_VERSION_CONFLICT', 'conflito');
      },
    };
    const core = createBuyerCore({
      mandateRepository: mandates,
      ledgerRepository: ledger,
      auditRepository: new InMemoryAuditRepository(),
      signer: testSigner(),
      clock: new FixedClock(),
    });
    const draft = await core.mandateService.create(TENANT_A, {
      allowedProviders: [PROVIDER],
      validUntil: VALID_UNTIL,
    });

    await expect(core.mandateService.sign(TENANT_A, draft.id)).rejects.toMatchObject({
      code: 'LEDGER_VERSION_CONFLICT',
    });
    const stored = await mandates.get(TENANT_A.companyId, draft.id);
    expect(stored?.status).toBe('DRAFT');
    expect(stored?.signedMandate).toBeUndefined();
    expect(
      await core.auditRepository.list(TENANT_A.companyId, { type: 'MANDATE_SIGNED' }),
    ).toHaveLength(0);
  });
});
