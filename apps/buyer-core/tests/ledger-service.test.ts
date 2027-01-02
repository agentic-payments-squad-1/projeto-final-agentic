import { describe, expect, it } from 'vitest';
import { InMemoryAuditRepository } from '../src/adapters/in-memory/audit-repository';
import { InMemoryLedgerRepository } from '../src/adapters/in-memory/ledger-repository';
import { InMemoryMandateRepository } from '../src/adapters/in-memory/mandate-repository';
import { createBuyerCore } from '../src/core';
import { NotFoundError, ValidationError } from '../src/domain/errors';
import {
  FixedClock,
  NOW,
  PROVIDER,
  TENANT_A,
  TENANT_B,
  VALID_UNTIL,
  createSignedMandate,
  createTestCore,
  testSigner,
} from './helpers';

const inputFor = (mandateId: string, overrides: Record<string, unknown> = {}) => ({
  mandateId,
  taskId: 'task-1',
  toolUseId: 'tool-1',
  providerId: PROVIDER,
  amountCentavos: 1000,
  ...overrides,
});

describe('LedgerService.authorize', () => {
  it('autoriza consulta dentro dos limites e registra auditoria vinculada à tarefa', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 50000,
    });

    const result = await core.ledgerService.authorize(
      TENANT_A,
      inputFor(mandate.id, { amountCentavos: 1500 }),
    );

    expect(result).toMatchObject({
      allowed: true,
      mandateId: mandate.id,
      taskId: 'task-1',
      toolUseId: 'tool-1',
      providerId: PROVIDER,
      amountCentavos: 1500,
      month: '2026-12',
      remainingCentavos: 50000,
      remainingAfterCentavos: 48500,
      monthlyCapCentavos: 50000,
      maxPerQueryCentavos: 1500,
      checkedAt: NOW,
    });
    expect(result.reason).toBeUndefined();

    const events = await core.auditRepository.list(TENANT_A.companyId, {
      taskId: 'task-1',
      type: 'AUTHORIZATION_ALLOWED',
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      companyId: 'company-a',
      actorId: 'manager-a',
      mandateId: mandate.id,
      mandateDigest: mandate.signedMandate?.digest,
      taskId: 'task-1',
      toolUseId: 'tool-1',
      providerId: PROVIDER,
      amountCentavos: 1500,
      outcome: 'ALLOWED',
    });
  });

  it('bloqueia mandato ainda não assinado (DRAFT)', async () => {
    const core = createTestCore();
    const draft = await core.mandateService.create(TENANT_A, {
      allowedProviders: [PROVIDER],
      validUntil: VALID_UNTIL,
    });

    const decision = await core.ledgerService.authorize(TENANT_A, inputFor(draft.id));
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('MANDATE_NOT_SIGNED');
    expect(decision.message).toBeTruthy();

    const reserve = await core.ledgerService.reserve(TENANT_A, inputFor(draft.id));
    expect(reserve).toMatchObject({ status: 'blocked', reason: 'MANDATE_NOT_SIGNED' });
  });

  it('bloqueia imediatamente após revogação (RF20)', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core);

    const before = await core.ledgerService.authorize(TENANT_A, inputFor(mandate.id));
    expect(before.allowed).toBe(true);

    await core.mandateService.revoke(TENANT_A, mandate.id, 'revogado pelo gestor');
    clock.advanceMs(1000);

    const after = await core.ledgerService.authorize(TENANT_A, inputFor(mandate.id));
    expect(after.allowed).toBe(false);
    expect(after.reason).toBe('MANDATE_REVOKED');

    const reserve = await core.ledgerService.reserve(TENANT_A, inputFor(mandate.id));
    expect(reserve).toMatchObject({ status: 'blocked', reason: 'MANDATE_REVOKED' });

    const events = await core.auditRepository.list(TENANT_A.companyId, {
      mandateId: mandate.id,
      type: 'AUTHORIZATION_BLOCKED',
    });
    expect(events.at(-1)).toMatchObject({ reason: 'MANDATE_REVOKED', taskId: 'task-1' });
  });

  it('bloqueia mandato expirado pelo relógio do servidor', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core, TENANT_A, {
      validUntil: '2027-01-01T00:00:00.000Z',
    });

    clock.set('2027-01-01T00:00:00.000Z');
    const decision = await core.ledgerService.authorize(TENANT_A, inputFor(mandate.id));
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('MANDATE_EXPIRED');

    const reserve = await core.ledgerService.reserve(TENANT_A, inputFor(mandate.id));
    expect(reserve).toMatchObject({ status: 'blocked', reason: 'MANDATE_EXPIRED' });
  });

  it('bloqueia fornecedor não permitido pelo mandato', async () => {
    const core = createTestCore();
    const mandate = await createSignedMandate(core);

    const decision = await core.ledgerService.authorize(
      TENANT_A,
      inputFor(mandate.id, { providerId: 'seller-nao-autorizado' }),
    );
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('PROVIDER_NOT_ALLOWED');

    const reserve = await core.ledgerService.reserve(
      TENANT_A,
      inputFor(mandate.id, { providerId: 'seller-nao-autorizado' }),
    );
    expect(reserve).toMatchObject({ status: 'blocked', reason: 'PROVIDER_NOT_ALLOWED' });
  });

  it('bloqueia valor acima do teto por consulta (RN04)', async () => {
    const core = createTestCore();
    const mandate = await createSignedMandate(core);

    const over = await core.ledgerService.authorize(
      TENANT_A,
      inputFor(mandate.id, { amountCentavos: 1501 }),
    );
    expect(over.allowed).toBe(false);
    expect(over.reason).toBe('OVER_PER_QUERY_CAP');

    const atCap = await core.ledgerService.authorize(
      TENANT_A,
      inputFor(mandate.id, { amountCentavos: 1500 }),
    );
    expect(atCap.allowed).toBe(true);

    const invalid = await core.ledgerService.authorize(
      TENANT_A,
      inputFor(mandate.id, { amountCentavos: 0 }),
    );
    expect(invalid.allowed).toBe(false);
    expect(invalid.reason).toBe('INVALID_AMOUNT');
  });

  it('bloqueia quando o teto mensal restante é insuficiente (RN05)', async () => {
    const core = createTestCore();
    const mandate = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 2000,
      monthlyCapCentavos: 3000,
    });

    const first = await core.ledgerService.reserve(
      TENANT_A,
      inputFor(mandate.id, { taskId: 't1', toolUseId: 'u1', amountCentavos: 2000 }),
    );
    expect(first.status).toBe('reserved');

    const blocked = await core.ledgerService.authorize(
      TENANT_A,
      inputFor(mandate.id, { taskId: 't2', toolUseId: 'u2', amountCentavos: 1001 }),
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('MONTHLY_CAP_EXCEEDED');
    expect(blocked.remainingCentavos).toBe(1000);

    const fits = await core.ledgerService.authorize(
      TENANT_A,
      inputFor(mandate.id, { taskId: 't2', toolUseId: 'u2', amountCentavos: 1000 }),
    );
    expect(fits.allowed).toBe(true);
    expect(fits.remainingAfterCentavos).toBe(0);

    const reserveBlocked = await core.ledgerService.reserve(
      TENANT_A,
      inputFor(mandate.id, { taskId: 't2', toolUseId: 'u2', amountCentavos: 1001 }),
    );
    expect(reserveBlocked).toMatchObject({
      status: 'blocked',
      reason: 'MONTHLY_CAP_EXCEEDED',
    });

    const second = await core.ledgerService.reserve(
      TENANT_A,
      inputFor(mandate.id, { taskId: 't2', toolUseId: 'u2', amountCentavos: 1000 }),
    );
    expect(second.status).toBe('reserved');
    if (second.status === 'reserved') {
      expect(second.usage.remainingCentavos).toBe(0);
      expect(second.usage.committedCentavos).toBe(3000);
    }
  });

  it('bloqueia consulta para mandato inexistente', async () => {
    const core = createTestCore();
    const decision = await core.ledgerService.authorize(TENANT_A, inputFor('mand_unknown'));
    expect(decision).toMatchObject({ allowed: false, reason: 'MANDATE_NOT_FOUND' });
  });

  it('bloqueia mandato com assinatura AP2 adulterada ou divergente', async () => {
    const mandates = new InMemoryMandateRepository();
    const core = createBuyerCore({
      mandateRepository: mandates,
      ledgerRepository: new InMemoryLedgerRepository(),
      auditRepository: new InMemoryAuditRepository(),
      signer: testSigner(),
      clock: new FixedClock(),
    });
    const signed = await createSignedMandate(core);
    const stored = await mandates.get(TENANT_A.companyId, signed.id);
    if (!stored?.signedMandate) {
      throw new Error('missing signed mandate');
    }
    await mandates.save({
      ...stored,
      version: stored.version + 1,
      signedMandate: { ...stored.signedMandate, jws: 'tampered.jws.signature' },
    });

    const decision = await core.ledgerService.authorize(TENANT_A, inputFor(signed.id));
    expect(decision).toMatchObject({ allowed: false, reason: 'MANDATE_SIGNATURE_INVALID' });
    const reserve = await core.ledgerService.reserve(TENANT_A, inputFor(signed.id));
    expect(reserve).toMatchObject({ status: 'blocked', reason: 'MANDATE_SIGNATURE_INVALID' });
  });

  it('bloqueia mandato cujos limites foram alterados fora da assinatura', async () => {
    const mandates = new InMemoryMandateRepository();
    const core = createBuyerCore({
      mandateRepository: mandates,
      ledgerRepository: new InMemoryLedgerRepository(),
      auditRepository: new InMemoryAuditRepository(),
      signer: testSigner(),
      clock: new FixedClock(),
    });
    const signed = await createSignedMandate(core);
    const stored = await mandates.get(TENANT_A.companyId, signed.id);
    if (!stored) {
      throw new Error('missing signed mandate');
    }
    await mandates.save({
      ...stored,
      version: stored.version + 1,
      monthlyCapCentavos: stored.monthlyCapCentavos + 1000,
    });

    const decision = await core.ledgerService.authorize(TENANT_A, inputFor(signed.id));
    expect(decision).toMatchObject({ allowed: false, reason: 'MANDATE_SIGNATURE_INVALID' });
  });
});

describe('LedgerService.reserve / settle / release', () => {
  it('reserva, é idempotente por taskId+toolUseId, confirma gasto e bloqueia liberação posterior', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core);
    const input = inputFor(mandate.id, { amountCentavos: 1000 });

    const first = await core.ledgerService.reserve(TENANT_A, input);
    expect(first.status).toBe('reserved');
    if (first.status === 'reserved') {
      expect(first.idempotent).toBe(false);
      expect(first.reservation).toMatchObject({
        companyId: 'company-a',
        mandateId: mandate.id,
        taskId: 'task-1',
        toolUseId: 'tool-1',
        providerId: PROVIDER,
        amountCentavos: 1000,
        month: '2026-12',
        state: 'RESERVED',
        attempts: 1,
      });
      expect(first.usage).toMatchObject({
        monthlyCapCentavos: 50000,
        reservedCentavos: 1000,
        settledCentavos: 0,
        committedCentavos: 1000,
        remainingCentavos: 49000,
      });
    }

    const replay = await core.ledgerService.reserve(TENANT_A, input);
    expect(replay.status).toBe('idempotent');
    if (replay.status === 'idempotent') {
      expect(replay.idempotent).toBe(true);
      expect(replay.reservation.id).toBe(first.status === 'reserved' ? first.reservation.id : '');
      expect(replay.usage.reservedCentavos).toBe(1000);
      expect(replay.usage.remainingCentavos).toBe(49000);
    }

    clock.advanceMs(5000);
    const settled = await core.ledgerService.settle(TENANT_A, {
      taskId: 'task-1',
      toolUseId: 'tool-1',
    });
    expect(settled.status).toBe('settled');
    if (settled.status === 'settled') {
      expect(settled.alreadySettled).toBe(false);
      expect(settled.reservation.state).toBe('SETTLED');
      expect(settled.reservation.settledAt).toBe(clock.now().toISOString());
      expect(settled.usage).toMatchObject({
        reservedCentavos: 0,
        settledCentavos: 1000,
        committedCentavos: 1000,
        remainingCentavos: 49000,
      });
    }

    const settleAgain = await core.ledgerService.settle(TENANT_A, {
      taskId: 'task-1',
      toolUseId: 'tool-1',
    });
    expect(settleAgain.status).toBe('settled');
    if (settleAgain.status === 'settled') {
      expect(settleAgain.alreadySettled).toBe(true);
      expect(settleAgain.usage.settledCentavos).toBe(1000);
    }

    const releaseSettled = await core.ledgerService.release(TENANT_A, {
      taskId: 'task-1',
      toolUseId: 'tool-1',
      reason: 'CANCELLED',
    });
    expect(releaseSettled).toMatchObject({
      status: 'blocked',
      reason: 'RESERVATION_ALREADY_SETTLED',
    });

    const events = await core.auditRepository.list(TENANT_A.companyId, { taskId: 'task-1' });
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        'RESERVATION_CREATED',
        'RESERVATION_IDEMPOTENT',
        'RESERVATION_SETTLED',
        'RESERVATION_RELEASE_BLOCKED',
      ]),
    );
    const created = events.find((event) => event.type === 'RESERVATION_CREATED');
    expect(created).toMatchObject({
      mandateId: mandate.id,
      mandateDigest: mandate.signedMandate?.digest,
      taskId: 'task-1',
      toolUseId: 'tool-1',
      providerId: PROVIDER,
      amountCentavos: 1000,
      state: 'RESERVED',
      outcome: 'RESERVED',
    });
  });

  it('bloqueia conflito de idempotência quando os parâmetros mudam', async () => {
    const core = createTestCore();
    const mandate = await createSignedMandate(core);
    const first = await core.ledgerService.reserve(
      TENANT_A,
      inputFor(mandate.id, { amountCentavos: 1000 }),
    );
    expect(first.status).toBe('reserved');

    const conflict = await core.ledgerService.reserve(
      TENANT_A,
      inputFor(mandate.id, { amountCentavos: 1200 }),
    );
    expect(conflict).toMatchObject({
      status: 'blocked',
      reason: 'IDEMPOTENCY_CONFLICT',
      amountCentavos: 1200,
    });
    if (conflict.status === 'blocked') {
      expect(conflict.existingReservation?.amountCentavos).toBe(1000);
    }

    const providerConflict = await core.ledgerService.reserve(
      TENANT_A,
      inputFor(mandate.id, { providerId: 'seller-basic' }),
    );
    expect(providerConflict).toMatchObject({
      status: 'blocked',
      reason: 'IDEMPOTENCY_CONFLICT',
    });

    const usage = await core.ledgerService.getUsage(TENANT_A, mandate.id);
    expect(usage.reservedCentavos).toBe(1000);
    expect(usage.remainingCentavos).toBe(49000);
  });

  it('idempotência vence teto cheio, revogação e conflito de parâmetros', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 1000,
      monthlyCapCentavos: 1000,
    });
    const input = inputFor(mandate.id, { amountCentavos: 1000 });

    const first = await core.ledgerService.reserve(TENANT_A, input);
    expect(first.status).toBe('reserved');

    const replayFull = await core.ledgerService.reserve(TENANT_A, input);
    expect(replayFull.status).toBe('idempotent');
    if (replayFull.status === 'idempotent') {
      expect(replayFull.usage.remainingCentavos).toBe(0);
    }

    await core.mandateService.revoke(TENANT_A, mandate.id, 'troca');
    const replayRevoked = await core.ledgerService.reserve(TENANT_A, input);
    expect(replayRevoked.status).toBe('idempotent');
    if (replayRevoked.status === 'idempotent') {
      expect(replayRevoked.reservation.mandateId).toBe(mandate.id);
    }

    const newTask = await core.ledgerService.reserve(
      TENANT_A,
      inputFor(mandate.id, { taskId: 'task-2', toolUseId: 'tool-2', amountCentavos: 1001 }),
    );
    expect(newTask).toMatchObject({ status: 'blocked', reason: 'MANDATE_REVOKED' });

    const conflictReplay = await core.ledgerService.reserve(
      TENANT_A,
      inputFor(mandate.id, { amountCentavos: 900 }),
    );
    expect(conflictReplay).toMatchObject({
      status: 'blocked',
      reason: 'IDEMPOTENCY_CONFLICT',
    });
  });

  it('libera reserva (timeout/cancel), restaura o saldo e permite nova tentativa', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core);
    const input = inputFor(mandate.id, { amountCentavos: 1000 });

    const reserved = await core.ledgerService.reserve(TENANT_A, input);
    expect(reserved.status).toBe('reserved');

    clock.advanceMs(1000);
    const released = await core.ledgerService.release(TENANT_A, {
      taskId: 'task-1',
      toolUseId: 'tool-1',
      reason: 'EXPIRED_NONCE',
    });
    expect(released.status).toBe('released');
    if (released.status === 'released') {
      expect(released.alreadyReleased).toBe(false);
      expect(released.reservation.state).toBe('RELEASED');
      expect(released.reservation.releaseReason).toBe('EXPIRED_NONCE');
      expect(released.usage).toMatchObject({
        reservedCentavos: 0,
        settledCentavos: 0,
        committedCentavos: 0,
        remainingCentavos: 50000,
      });
    }

    const releaseAgain = await core.ledgerService.release(TENANT_A, {
      taskId: 'task-1',
      toolUseId: 'tool-1',
      reason: 'EXPIRED_NONCE',
    });
    expect(releaseAgain.status).toBe('released');
    if (releaseAgain.status === 'released') {
      expect(releaseAgain.alreadyReleased).toBe(true);
    }

    const settleReleased = await core.ledgerService.settle(TENANT_A, {
      taskId: 'task-1',
      toolUseId: 'tool-1',
    });
    expect(settleReleased).toMatchObject({
      status: 'blocked',
      reason: 'RESERVATION_RELEASED',
    });

    const retried = await core.ledgerService.reserve(TENANT_A, input);
    expect(retried.status).toBe('reserved');
    if (retried.status === 'reserved') {
      expect(retried.reservation.id).toBe(
        reserved.status === 'reserved' ? reserved.reservation.id : '',
      );
      expect(retried.reservation.attempts).toBe(2);
      expect(retried.usage.remainingCentavos).toBe(49000);
    }

    const finalized = await core.ledgerService.settle(TENANT_A, {
      taskId: 'task-1',
      toolUseId: 'tool-1',
    });
    expect(finalized.status).toBe('settled');
    if (finalized.status === 'settled') {
      expect(finalized.usage.settledCentavos).toBe(1000);
      expect(finalized.usage.reservedCentavos).toBe(0);
    }

    const events = await core.auditRepository.list(TENANT_A.companyId, { taskId: 'task-1' });
    const releasedEvent = events.find((event) => event.type === 'RESERVATION_RELEASED');
    expect(releasedEvent).toMatchObject({ reason: 'EXPIRED_NONCE', state: 'RELEASED' });
  });

  it('responde RESERVATION_NOT_FOUND para settle/release desconhecidos', async () => {
    const core = createTestCore();
    const settle = await core.ledgerService.settle(TENANT_A, {
      taskId: 'missing',
      toolUseId: 'missing',
    });
    expect(settle).toMatchObject({ status: 'blocked', reason: 'RESERVATION_NOT_FOUND' });

    const release = await core.ledgerService.release(TENANT_A, {
      taskId: 'missing',
      toolUseId: 'missing',
    });
    expect(release).toMatchObject({ status: 'blocked', reason: 'RESERVATION_NOT_FOUND' });
  });

  it('valida mês no getUsage', async () => {
    const core = createTestCore();
    const mandate = await createSignedMandate(core);
    await expect(
      core.ledgerService.getUsage(TENANT_A, mandate.id, '2026-13'),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('define a expiração da autorização curta em 30s', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core);

    const reserved = await core.ledgerService.reserve(TENANT_A, inputFor(mandate.id));
    expect(reserved.status).toBe('reserved');
    if (reserved.status === 'reserved') {
      expect(reserved.reservation.expiresAt).toBe(
        new Date(clock.now().getTime() + 30_000).toISOString(),
      );
    }
  });

  it('usa o mês de America/Sao_Paulo na virada UTC', async () => {
    const clock = new FixedClock('2027-01-01T01:00:00.000Z');
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core, TENANT_A, {
      validUntil: '2027-02-28T23:59:59.999Z',
    });

    const reserved = await core.ledgerService.reserve(TENANT_A, inputFor(mandate.id));
    expect(reserved.status).toBe('reserved');
    if (reserved.status === 'reserved') {
      expect(reserved.reservation.month).toBe('2026-12');
    }
  });
});

describe('Isolamento entre empresas (RNF02)', () => {
  it('impede usar, consultar e auditar dados de outra empresa', async () => {
    const core = createTestCore();
    const mandateA = await createSignedMandate(core, TENANT_A);
    const mandateB = await createSignedMandate(core, TENANT_B);

    await expect(
      core.ledgerService.authorize(TENANT_B, inputFor(mandateA.id)),
    ).resolves.toMatchObject({ allowed: false, reason: 'MANDATE_NOT_FOUND' });

    await expect(
      core.ledgerService.reserve(TENANT_B, inputFor(mandateA.id)),
    ).resolves.toMatchObject({ status: 'blocked', reason: 'MANDATE_NOT_FOUND' });

    await expect(core.ledgerService.getUsage(TENANT_B, mandateA.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      core.mandateService.revoke(TENANT_B, mandateA.id),
    ).rejects.toBeInstanceOf(NotFoundError);

    const reserveA = await core.ledgerService.reserve(
      TENANT_A,
      inputFor(mandateA.id, { taskId: 'shared-task', toolUseId: 'shared-tool' }),
    );
    expect(reserveA.status).toBe('reserved');

    const settleFromB = await core.ledgerService.settle(TENANT_B, {
      taskId: 'shared-task',
      toolUseId: 'shared-tool',
    });
    expect(settleFromB).toMatchObject({ status: 'blocked', reason: 'RESERVATION_NOT_FOUND' });

    const reserveB = await core.ledgerService.reserve(
      TENANT_B,
      inputFor(mandateB.id, { taskId: 'shared-task', toolUseId: 'shared-tool' }),
    );
    expect(reserveB.status).toBe('reserved');
    if (reserveB.status === 'reserved' && reserveA.status === 'reserved') {
      expect(reserveB.reservation.id).not.toBe(reserveA.reservation.id);
      expect(reserveB.usage.companyId).toBe('company-b');
      expect(reserveB.usage.remainingCentavos).toBe(49000);
    }

    const auditA = await core.auditRepository.list(TENANT_A.companyId);
    const auditB = await core.auditRepository.list(TENANT_B.companyId);
    expect(auditA.every((event) => event.companyId === 'company-a')).toBe(true);
    expect(auditB.every((event) => event.companyId === 'company-b')).toBe(true);
    expect(
      auditB.some(
        (event) =>
          event.mandateId === mandateA.id &&
          (event.type === 'AUTHORIZATION_ALLOWED' || event.type === 'RESERVATION_CREATED'),
      ),
    ).toBe(false);

    const settledA = await core.ledgerService.settle(TENANT_A, {
      taskId: 'shared-task',
      toolUseId: 'shared-tool',
    });
    expect(settledA.status).toBe('settled');
  });
});
