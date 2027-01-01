import { describe, expect, it } from 'vitest';
import {
  FixedClock,
  PROVIDER,
  TENANT_A,
  createSignedMandate,
  createTestCore,
} from './helpers';

describe('Ledger atômico sob concorrência (RN05/RNF07)', () => {
  it('chamadas paralelas não estouram o teto mensal', async () => {
    const clock = new FixedClock();
    const core = createTestCore(clock);
    const mandate = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 5000,
    });

    const attempts = Array.from({ length: 20 }, (_, index) =>
      core.ledgerService.reserve(TENANT_A, {
        mandateId: mandate.id,
        taskId: `task-${index}`,
        toolUseId: `tool-${index}`,
        providerId: PROVIDER,
        amountCentavos: 1000,
      }),
    );

    const results = await Promise.all(attempts);
    const reserved = results.filter((result) => result.status === 'reserved');
    const blocked = results.filter((result) => result.status === 'blocked');

    expect(reserved).toHaveLength(5);
    expect(blocked).toHaveLength(15);
    expect(blocked.every((result) => result.reason === 'MONTHLY_CAP_EXCEEDED')).toBe(true);

    const usage = await core.ledgerService.getUsage(TENANT_A, mandate.id);
    expect(usage.reservedCentavos).toBe(5000);
    expect(usage.settledCentavos).toBe(0);
    expect(usage.committedCentavos).toBe(5000);
    expect(usage.remainingCentavos).toBe(0);
    expect(usage.committedCentavos).toBeLessThanOrEqual(usage.monthlyCapCentavos);

    const reservations = await core.ledgerService.listReservations(TENANT_A, {
      mandateId: mandate.id,
    });
    expect(reservations).toHaveLength(5);
    expect(reservations.reduce((sum, item) => sum + item.amountCentavos, 0)).toBe(5000);

    const events = await core.auditRepository.list(TENANT_A.companyId, {
      mandateId: mandate.id,
    });
    expect(events.filter((event) => event.type === 'RESERVATION_CREATED')).toHaveLength(5);
    expect(events.filter((event) => event.type === 'RESERVATION_BLOCKED')).toHaveLength(15);
  });

  it('reservas paralelas do mesmo taskId+toolUseId cobram uma única vez (RN08)', async () => {
    const core = createTestCore();
    const mandate = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 5000,
    });

    const attempts = Array.from({ length: 20 }, () =>
      core.ledgerService.reserve(TENANT_A, {
        mandateId: mandate.id,
        taskId: 'same-task',
        toolUseId: 'same-tool',
        providerId: PROVIDER,
        amountCentavos: 1000,
      }),
    );

    const results = await Promise.all(attempts);
    const successful = results.filter(
      (result) => result.status === 'reserved' || result.status === 'idempotent',
    );
    expect(successful).toHaveLength(20);
    expect(results.filter((result) => result.status === 'reserved')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'idempotent')).toHaveLength(19);

    const ids = new Set(
      successful.map((result) =>
        result.status === 'reserved' || result.status === 'idempotent'
          ? result.reservation.id
          : '',
      ),
    );
    expect(ids.size).toBe(1);

    const usage = await core.ledgerService.getUsage(TENANT_A, mandate.id);
    expect(usage.reservedCentavos).toBe(1000);
    expect(usage.remainingCentavos).toBe(4000);
    expect(
      (
        await core.ledgerService.listReservations(TENANT_A, { mandateId: mandate.id })
      ).length,
    ).toBe(1);

    const events = await core.auditRepository.list(TENANT_A.companyId, {
      taskId: 'same-task',
    });
    expect(events.filter((event) => event.type === 'RESERVATION_CREATED')).toHaveLength(1);
    expect(events.filter((event) => event.type === 'RESERVATION_IDEMPOTENT')).toHaveLength(19);
  });

  it('corridas no mesmo idempotency key com valores diferentes cobram apenas o vencedor', async () => {
    const core = createTestCore();
    const mandate = await createSignedMandate(core);

    const amounts = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
    const results = await Promise.all(
      amounts.map((amountCentavos) =>
        core.ledgerService.reserve(TENANT_A, {
          mandateId: mandate.id,
          taskId: 'race-task',
          toolUseId: 'race-tool',
          providerId: PROVIDER,
          amountCentavos,
        }),
      ),
    );

    const winners = results.filter((result) => result.status === 'reserved');
    const conflicts = results.filter(
      (result) => result.status === 'blocked' && result.reason === 'IDEMPOTENCY_CONFLICT',
    );
    expect(winners).toHaveLength(1);
    expect(conflicts).toHaveLength(9);

    const winnerAmount = winners[0].status === 'reserved' ? winners[0].reservation.amountCentavos : 0;
    const usage = await core.ledgerService.getUsage(TENANT_A, mandate.id);
    expect(usage.reservedCentavos).toBe(winnerAmount);
    expect(usage.remainingCentavos).toBe(50000 - winnerAmount);
    expect(amounts).toContain(winnerAmount);
  });

  it('liberação restaura saldo e permite novas reservas sem ultrapassar o teto', async () => {
    const core = createTestCore();
    const mandate = await createSignedMandate(core, TENANT_A, {
      maxPerQueryCentavos: 1500,
      monthlyCapCentavos: 2000,
    });

    const firstWave = await Promise.all(
      ['a', 'b', 'c', 'd'].map((suffix) =>
        core.ledgerService.reserve(TENANT_A, {
          mandateId: mandate.id,
          taskId: `wave1-${suffix}`,
          toolUseId: `tool-${suffix}`,
          providerId: PROVIDER,
          amountCentavos: 1000,
        }),
      ),
    );
    const accepted = firstWave.filter((result) => result.status === 'reserved');
    expect(accepted).toHaveLength(2);

    const released = await core.ledgerService.release(TENANT_A, {
      taskId: 'wave1-a',
      toolUseId: 'tool-a',
      reason: 'TIMEOUT',
    });
    expect(released.status).toBe('released');

    const secondWave = await Promise.all(
      ['e', 'f'].map((suffix) =>
        core.ledgerService.reserve(TENANT_A, {
          mandateId: mandate.id,
          taskId: `wave2-${suffix}`,
          toolUseId: `tool-${suffix}`,
          providerId: PROVIDER,
          amountCentavos: 1000,
        }),
      ),
    );
    expect(secondWave.filter((result) => result.status === 'reserved')).toHaveLength(1);
    expect(secondWave.filter((result) => result.status === 'blocked')).toHaveLength(1);

    const usage = await core.ledgerService.getUsage(TENANT_A, mandate.id);
    expect(usage.reservedCentavos).toBe(2000);
    expect(usage.remainingCentavos).toBe(0);
  });
});
