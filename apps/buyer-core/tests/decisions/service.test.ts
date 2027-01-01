import { describe, expect, it } from 'vitest';
import { DecisionError } from '../../src/decisions';
import {
  ACTOR_A,
  COMPANY_A,
  COMPANY_B,
  baseSeed,
  contextA,
  contextB,
  createTestSystem,
  line,
  triageOf,
} from './helpers';

const expectDecisionError = async (
  promise: Promise<unknown>,
  code: string,
  httpStatus?: number,
): Promise<DecisionError> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DecisionError);
    const decisionError = error as DecisionError;
    expect(decisionError.code).toBe(code);
    if (httpStatus !== undefined) {
      expect(decisionError.httpStatus).toBe(httpStatus);
    }
    return decisionError;
  }
  throw new Error(`Esperava DecisionError ${code}`);
};

const L = line;

describe('DecisionService.releaseBatch', () => {
  it('libera em lote somente boletos Pode pagar e rejeita exceções com motivo', async () => {
    const system = createTestSystem(baseSeed());

    const result = await system.service.releaseBatch(contextA, {
      linhasDigitaveis: [L(101), L(102), L(103), L(104)],
    });

    expect(result.scope).toBe('BOLETO_IDS');
    expect(result.released.map((item) => item.linhaDigitavel)).toEqual([L(101), L(104)]);
    expect(result.released.every((item) => item.triageStatus === 'Pode pagar')).toBe(true);
    expect(result.releasedCount).toBe(2);
    expect(result.rejected.map((item) => item.linhaDigitavel)).toEqual([L(102), L(103)]);
    expect(result.rejected.map((item) => item.reason)).toEqual([
      'TRIAGE_STATUS_NOT_RELEASABLE',
      'TRIAGE_STATUS_NOT_RELEASABLE',
    ]);
    expect(result.rejected.map((item) => item.triageStatus)).toEqual([
      'Confirmar antes',
      'Não pagar',
    ]);
    expect(result.rejected[0].message).toContain('Confirmar antes');
    expect(result.rejected[1].message).toContain('Não pagar');
    expect(result.idempotentReplay).toBe(false);

    expect((await system.service.getDecision(contextA, L(101))).status).toBe('RELEASED');
    expect((await system.service.getDecision(contextA, L(104))).status).toBe('RELEASED');
    expect((await system.service.getDecision(contextA, L(102))).status).toBe('PENDING');
    expect((await system.service.getDecision(contextA, L(103))).status).toBe('PENDING');

    const audit101 = await system.service.getAudit(contextA, L(101));
    expect(audit101.events).toHaveLength(1);
    expect(audit101.events[0]).toMatchObject({
      companyId: COMPANY_A,
      linhaDigitavel: L(101),
      actorId: ACTOR_A,
      action: 'RELEASE',
      reason: null,
      triageStatus: 'Pode pagar',
      previousStatus: 'PENDING',
      newStatus: 'RELEASED',
      occurredAt: '2026-12-30T12:00:00.000Z',
      targetEventId: null,
    });
    expect((await system.service.getAudit(contextA, L(102))).events).toEqual([]);
    expect((await system.service.getAudit(contextA, L(103))).events).toEqual([]);
  });

  it('aceita escopo COMPANY e libera apenas Pode pagar da própria empresa', async () => {
    const system = createTestSystem([
      triageOf(COMPANY_A, L(1), 'Pode pagar'),
      triageOf(COMPANY_A, L(2), 'Confirmar antes'),
      triageOf(COMPANY_A, L(3), 'Não pagar'),
      triageOf(COMPANY_B, L(4), 'Pode pagar'),
    ]);

    const result = await system.service.releaseBatch(contextA, { scope: 'COMPANY' });

    expect(result.scope).toBe('COMPANY');
    expect(result.released.map((item) => item.linhaDigitavel)).toEqual([L(1)]);
    expect(result.rejected.map((item) => item.linhaDigitavel)).toEqual([L(2), L(3)]);
    expect(result.rejected.every((item) => item.reason === 'TRIAGE_STATUS_NOT_RELEASABLE')).toBe(true);
    expect((await system.service.getDecision(contextB, L(4))).status).toBe('PENDING');
    expect((await system.service.getAudit(contextB, L(4))).events).toEqual([]);
  });

  it('não sobrescreve boleto segurado e informa motivo no lote', async () => {
    const system = createTestSystem([triageOf(COMPANY_A, L(1), 'Pode pagar')]);

    await system.service.hold(contextA, L(1), { reason: 'Aguardando confirmação' });
    const result = await system.service.releaseBatch(contextA, { linhasDigitaveis: [L(1)] });

    expect(result.released).toEqual([]);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toMatchObject({
      linhaDigitavel: L(1),
      triageStatus: 'Pode pagar',
      currentStatus: 'HELD',
      reason: 'BOLETO_HELD',
    });
    expect((await system.service.getDecision(contextA, L(1))).status).toBe('HELD');
    expect((await system.service.getAudit(contextA, L(1))).events).toHaveLength(1);
  });

  it('rejeita boleto já liberado sem duplicar auditoria', async () => {
    const system = createTestSystem([
      triageOf(COMPANY_A, L(1), 'Pode pagar'),
      triageOf(COMPANY_A, L(2), 'Pode pagar'),
    ]);

    await system.service.releaseBatch(contextA, { linhasDigitaveis: [L(1)] });
    const second = await system.service.releaseBatch(contextA, {
      linhasDigitaveis: [L(1), L(2)],
    });

    expect(second.released.map((item) => item.linhaDigitavel)).toEqual([L(2)]);
    expect(second.rejected).toHaveLength(1);
    expect(second.rejected[0]).toMatchObject({
      linhaDigitavel: L(1),
      currentStatus: 'RELEASED',
      reason: 'ALREADY_RELEASED',
    });
    expect((await system.service.getAudit(contextA, L(1))).events).toHaveLength(1);
    expect((await system.service.getAudit(contextA, L(2))).events).toHaveLength(1);
  });

  it('rejeita boleto inexistente ou de outra empresa sem vazar dados', async () => {
    const system = createTestSystem([
      triageOf(COMPANY_A, L(1), 'Pode pagar'),
      triageOf(COMPANY_B, L(2), 'Pode pagar'),
    ]);

    const result = await system.service.releaseBatch(contextA, {
      linhasDigitaveis: [L(1), L(2), L(999)],
    });

    expect(result.released.map((item) => item.linhaDigitavel)).toEqual([L(1)]);
    expect(result.rejected.map((item) => item.linhaDigitavel)).toEqual([L(2), L(999)]);
    expect(result.rejected.every((item) => item.reason === 'TRIAGE_NOT_FOUND')).toBe(true);
    expect((await system.service.getDecision(contextB, L(2))).status).toBe('PENDING');
    expect((await system.service.getAudit(contextB, L(2))).events).toEqual([]);
  });

  it('deduplica linhas repetidas no lote', async () => {
    const system = createTestSystem([triageOf(COMPANY_A, L(1), 'Pode pagar')]);

    const result = await system.service.releaseBatch(contextA, {
      linhasDigitaveis: [L(1), L(1), L(1)],
    });

    expect(result.released).toHaveLength(1);
    expect(result.rejected).toEqual([]);
    expect((await system.service.getAudit(contextA, L(1))).events).toHaveLength(1);
  });

  it('rejeita status de triagem inválido retornado pela porta', async () => {
    const system = createTestSystem([
      {
        companyId: COMPANY_A,
        linhaDigitavel: L(1),
        status: 'DESCONHECIDO' as unknown as 'Pode pagar',
      },
    ]);

    const result = await system.service.releaseBatch(contextA, { linhasDigitaveis: [L(1)] });

    expect(result.released).toEqual([]);
    expect(result.rejected[0]).toMatchObject({
      linhaDigitavel: L(1),
      reason: 'INVALID_TRIAGE_STATUS',
    });
    expect(await system.audit.listByBoleto(COMPANY_A, L(1))).toEqual([]);
  });

  it('valida contexto, escopo e lista de linhas', async () => {
    const system = createTestSystem([triageOf(COMPANY_A, L(1), 'Pode pagar')]);

    await expectDecisionError(
      system.service.releaseBatch({ companyId: '', actorId: ACTOR_A }, { scope: 'COMPANY' }),
      'VALIDATION_ERROR',
      400,
    );
    await expectDecisionError(
      system.service.releaseBatch(contextA, {}),
      'VALIDATION_ERROR',
      400,
    );
    await expectDecisionError(
      system.service.releaseBatch(contextA, { scope: 'COMPANY', linhasDigitaveis: [L(1)] }),
      'VALIDATION_ERROR',
      400,
    );
    await expectDecisionError(
      system.service.releaseBatch(contextA, { linhasDigitaveis: [] }),
      'VALIDATION_ERROR',
      400,
    );
    await expectDecisionError(
      system.service.releaseBatch(contextA, { linhasDigitaveis: ['   '] }),
      'VALIDATION_ERROR',
      400,
    );
    await expectDecisionError(
      system.service.releaseBatch(contextA, { linhasDigitaveis: [L(1).repeat(3)] }),
      'VALIDATION_ERROR',
      400,
    );
  });
});

describe('DecisionService.release', () => {
  it('exige justificativa não vazia para Confirmar antes e Não pagar', async () => {
    const system = createTestSystem(baseSeed());

    await expectDecisionError(
      system.service.release(contextA, L(102), {}),
      'JUSTIFICATION_REQUIRED',
      422,
    );
    await expectDecisionError(
      system.service.release(contextA, L(102), { justification: '   ' }),
      'JUSTIFICATION_REQUIRED',
      422,
    );
    await expectDecisionError(
      system.service.release(contextA, L(103), { justification: '' }),
      'JUSTIFICATION_REQUIRED',
      422,
    );

    expect((await system.service.getDecision(contextA, L(102))).status).toBe('PENDING');
    expect((await system.service.getDecision(contextA, L(103))).status).toBe('PENDING');
    expect((await system.service.getAudit(contextA, L(102))).events).toEqual([]);
    expect((await system.service.getAudit(contextA, L(103))).events).toEqual([]);
  });

  it('armazena justificativa normalizada ao liberar exceção e registra auditoria completa', async () => {
    const system = createTestSystem(baseSeed());

    const result = await system.service.release(contextA, L(102), {
      justification: '  Fornecedor confirmado por telefone  ',
    });

    expect(result).toMatchObject({
      companyId: COMPANY_A,
      linhaDigitavel: L(102),
      status: 'RELEASED',
      triageStatus: 'Confirmar antes',
      justification: 'Fornecedor confirmado por telefone',
      decidedBy: ACTOR_A,
      decidedAt: '2026-12-30T12:00:00.000Z',
      outcome: 'RELEASED',
      changed: true,
      idempotentReplay: false,
    });
    expect(typeof result.auditEventId).toBe('string');

    const view = await system.service.getDecision(contextA, L(102));
    expect(view).toMatchObject({
      status: 'RELEASED',
      justification: 'Fornecedor confirmado por telefone',
      decidedBy: ACTOR_A,
    });

    const audit = await system.service.getAudit(contextA, L(102));
    expect(audit.events).toHaveLength(1);
    expect(audit.events[0]).toMatchObject({
      id: result.auditEventId,
      companyId: COMPANY_A,
      linhaDigitavel: L(102),
      actorId: ACTOR_A,
      action: 'RELEASE',
      reason: 'Fornecedor confirmado por telefone',
      triageStatus: 'Confirmar antes',
      previousStatus: 'PENDING',
      newStatus: 'RELEASED',
      occurredAt: '2026-12-30T12:00:00.000Z',
      targetEventId: null,
    });
    expect(audit.events[0].previousSnapshot).toEqual({
      status: 'PENDING',
      justification: null,
      decidedBy: null,
      decidedAt: null,
    });
    expect(audit.events[0].newSnapshot).toEqual({
      status: 'RELEASED',
      justification: 'Fornecedor confirmado por telefone',
      decidedBy: ACTOR_A,
      decidedAt: '2026-12-30T12:00:00.000Z',
    });
  });

  it('libera Pode pagar sem justificativa e trata texto em branco como ausente', async () => {
    const system = createTestSystem([
      triageOf(COMPANY_A, L(1), 'Pode pagar'),
      triageOf(COMPANY_A, L(2), 'Pode pagar'),
    ]);

    const first = await system.service.release(contextA, L(1), {});
    const second = await system.service.release(contextA, L(2), { justification: '  ' });

    expect(first).toMatchObject({ status: 'RELEASED', justification: null, outcome: 'RELEASED' });
    expect(second).toMatchObject({ status: 'RELEASED', justification: null, outcome: 'RELEASED' });
    expect((await system.service.getAudit(contextA, L(1))).events[0].reason).toBeNull();
    expect((await system.service.getAudit(contextA, L(2))).events[0].reason).toBeNull();
  });

  it('exige justificativa para liberar boleto Pode pagar que estava segurado', async () => {
    const system = createTestSystem([triageOf(COMPANY_A, L(1), 'Pode pagar')]);
    const otherAnalyst = { companyId: COMPANY_A, actorId: 'analyst-b' };

    await system.service.hold(contextA, L(1), { reason: 'Suspeita de fraude' });

    await expectDecisionError(
      system.service.release(otherAnalyst, L(1), {}),
      'JUSTIFICATION_REQUIRED',
      422,
    );
    expect((await system.service.getDecision(otherAnalyst, L(1))).status).toBe('HELD');

    const released = await system.service.release(otherAnalyst, L(1), {
      justification: '  Confirmado com o fornecedor  ',
    });

    expect(released).toMatchObject({
      status: 'RELEASED',
      triageStatus: 'Pode pagar',
      justification: 'Confirmado com o fornecedor',
      decidedBy: 'analyst-b',
      outcome: 'RELEASED',
      changed: true,
    });
    const audit = await system.service.getAudit(otherAnalyst, L(1));
    expect(audit.events).toHaveLength(2);
    expect(audit.events[1]).toMatchObject({
      action: 'RELEASE',
      actorId: 'analyst-b',
      reason: 'Confirmado com o fornecedor',
      previousStatus: 'HELD',
      newStatus: 'RELEASED',
    });
  });

  it('é idempotente ao repetir liberação sem chave e não duplica auditoria', async () => {
    const system = createTestSystem([triageOf(COMPANY_A, L(1), 'Pode pagar')]);

    const first = await system.service.release(contextA, L(1), {});
    const second = await system.service.release(contextA, L(1), {});

    expect(first.changed).toBe(true);
    expect(second).toMatchObject({
      status: 'RELEASED',
      outcome: 'ALREADY_RELEASED',
      changed: false,
      auditEventId: null,
    });
    expect((await system.service.getAudit(contextA, L(1))).events).toHaveLength(1);
  });

  it('rejeita boleto de outra empresa e boleto inexistente', async () => {
    const system = createTestSystem([
      triageOf(COMPANY_A, L(101), 'Pode pagar'),
      triageOf(COMPANY_B, L(201), 'Pode pagar'),
    ]);

    await expectDecisionError(
      system.service.release(contextA, L(201), {}),
      'BOLETO_NOT_FOUND',
      404,
    );
    await expectDecisionError(
      system.service.release(contextA, L(999), {}),
      'BOLETO_NOT_FOUND',
      404,
    );
    await expectDecisionError(
      system.service.release(contextA, '', {}),
      'VALIDATION_ERROR',
      400,
    );
  });
});

describe('DecisionService.hold e undo', () => {
  it('segura boleto e desfaz restaurando o estado anterior com histórico completo', async () => {
    let clock = new Date('2026-12-30T12:00:00.000Z').getTime();
    const system = createTestSystem(baseSeed(), () => new Date(clock));

    const released = await system.service.release(contextA, L(102), {
      justification: 'Confirmado com o fornecedor',
    });
    clock += 60_000;
    const held = await system.service.hold(contextA, L(102), {
      reason: 'Aguardando conciliação bancária',
    });
    clock += 60_000;
    const undone = await system.service.undo(contextA, L(102), {
      reason: 'Operação registrada por engano',
    });

    expect(released.status).toBe('RELEASED');
    expect(held).toMatchObject({
      status: 'HELD',
      justification: 'Aguardando conciliação bancária',
      outcome: 'HELD',
      changed: true,
    });
    expect(undone).toMatchObject({
      status: 'RELEASED',
      triageStatus: 'Confirmar antes',
      justification: 'Confirmado com o fornecedor',
      decidedBy: ACTOR_A,
      decidedAt: released.decidedAt,
      outcome: 'UNDONE',
      changed: true,
    });
    expect(undone.decidedAt).toBe('2026-12-30T12:00:00.000Z');

    const view = await system.service.getDecision(contextA, L(102));
    expect(view).toMatchObject({
      status: 'RELEASED',
      justification: 'Confirmado com o fornecedor',
      decidedBy: ACTOR_A,
      decidedAt: '2026-12-30T12:00:00.000Z',
    });

    const audit = await system.service.getAudit(contextA, L(102));
    expect(audit.events).toHaveLength(3);
    expect(audit.events.map((event) => event.action)).toEqual(['RELEASE', 'HOLD', 'UNDO']);
    expect(audit.events[1]).toMatchObject({
      actorId: ACTOR_A,
      reason: 'Aguardando conciliação bancária',
      triageStatus: 'Confirmar antes',
      previousStatus: 'RELEASED',
      newStatus: 'HELD',
      occurredAt: '2026-12-30T12:01:00.000Z',
      targetEventId: null,
    });
    expect(audit.events[2]).toMatchObject({
      actorId: ACTOR_A,
      reason: 'Operação registrada por engano',
      triageStatus: 'Confirmar antes',
      previousStatus: 'HELD',
      newStatus: 'RELEASED',
      occurredAt: '2026-12-30T12:02:00.000Z',
      targetEventId: audit.events[1].id,
    });
    expect(audit.events[2].previousSnapshot).toMatchObject({
      status: 'HELD',
      justification: 'Aguardando conciliação bancária',
    });
    expect(audit.events[2].newSnapshot).toEqual({
      status: 'RELEASED',
      justification: 'Confirmado com o fornecedor',
      decidedBy: ACTOR_A,
      decidedAt: '2026-12-30T12:00:00.000Z',
    });
  });

  it('desfaz um hold feito a partir de PENDING e restaura PENDING', async () => {
    const system = createTestSystem(baseSeed());

    await system.service.hold(contextA, L(102), { reason: 'Bloqueado para revisão' });
    const undone = await system.service.undo(contextA, L(102), {});

    expect(undone).toMatchObject({
      status: 'PENDING',
      justification: null,
      decidedBy: null,
      decidedAt: null,
      outcome: 'UNDONE',
    });
    const audit = await system.service.getAudit(contextA, L(102));
    expect(audit.events.map((event) => event.action)).toEqual(['HOLD', 'UNDO']);
    expect(audit.events[1]).toMatchObject({
      previousStatus: 'HELD',
      newStatus: 'PENDING',
      reason: null,
    });
  });

  it('rejeita desfazer sem decisão anterior e desfazer consecutivo', async () => {
    const system = createTestSystem(baseSeed());

    await expectDecisionError(
      system.service.undo(contextA, L(101), {}),
      'NOTHING_TO_UNDO',
      409,
    );

    await system.service.hold(contextA, L(101), {});
    await system.service.undo(contextA, L(101), {});
    await expectDecisionError(
      system.service.undo(contextA, L(101), {}),
      'NOTHING_TO_UNDO',
      409,
    );
    expect((await system.service.getAudit(contextA, L(101))).events).toHaveLength(2);
  });

  it('repetir hold sem chave é idempotente e não duplica auditoria', async () => {
    const system = createTestSystem(baseSeed());

    const first = await system.service.hold(contextA, L(101), { reason: 'Revisão' });
    const second = await system.service.hold(contextA, L(101), { reason: 'Revisão' });

    expect(first.changed).toBe(true);
    expect(second).toMatchObject({
      status: 'HELD',
      outcome: 'ALREADY_HELD',
      changed: false,
      auditEventId: null,
    });
    expect((await system.service.getAudit(contextA, L(101))).events).toHaveLength(1);
  });

  it('isola estado e auditoria entre empresas, inclusive com a mesma linha', async () => {
    const system = createTestSystem([
      triageOf(COMPANY_A, L(301), 'Pode pagar'),
      triageOf(COMPANY_B, L(301), 'Confirmar antes'),
      triageOf(COMPANY_A, L(101), 'Pode pagar'),
    ]);

    const heldA = await system.service.hold(contextA, L(301), { reason: 'Revisar A' });
    expect(heldA.status).toBe('HELD');

    await expectDecisionError(
      system.service.release(contextB, L(301), {}),
      'JUSTIFICATION_REQUIRED',
      422,
    );
    const releasedB = await system.service.release(contextB, L(301), {
      justification: 'Confirmado B',
    });
    expect(releasedB.status).toBe('RELEASED');

    expect((await system.service.getDecision(contextA, L(301))).status).toBe('HELD');
    expect((await system.service.getAudit(contextA, L(301))).events).toHaveLength(1);
    expect((await system.service.getAudit(contextA, L(301))).events[0].companyId).toBe(COMPANY_A);
    expect((await system.service.getAudit(contextB, L(301))).events).toHaveLength(1);
    expect((await system.service.getAudit(contextB, L(301))).events[0]).toMatchObject({
      companyId: COMPANY_B,
      actorId: 'analyst-b',
      reason: 'Confirmado B',
    });

    await expectDecisionError(
      system.service.hold(contextB, L(101), {}),
      'BOLETO_NOT_FOUND',
      404,
    );
    await expectDecisionError(
      system.service.getAudit(contextB, L(101)),
      'BOLETO_NOT_FOUND',
      404,
    );
  });

  it('não permite que outra empresa desfaça decisão da primeira', async () => {
    const system = createTestSystem([
      triageOf(COMPANY_A, L(401), 'Pode pagar'),
      triageOf(COMPANY_B, L(401), 'Pode pagar'),
    ]);

    await system.service.hold(contextA, L(401), { reason: 'Segurar A' });
    await expectDecisionError(
      system.service.undo(contextB, L(401), {}),
      'NOTHING_TO_UNDO',
      409,
    );
    expect((await system.service.getDecision(contextA, L(401))).status).toBe('HELD');
    expect((await system.service.getAudit(contextB, L(401))).events).toEqual([]);
  });
});

describe('DecisionService idempotência', () => {
  it('replay com mesma chave devolve o resultado original sem duplicar efeitos', async () => {
    const system = createTestSystem([
      triageOf(COMPANY_A, L(1), 'Pode pagar'),
      triageOf(COMPANY_A, L(2), 'Pode pagar'),
    ]);

    const first = await system.service.releaseBatch(contextA, {
      linhasDigitaveis: [L(1)],
      idempotencyKey: 'batch-1',
    });
    const replay = await system.service.releaseBatch(contextA, {
      linhasDigitaveis: [L(1)],
      idempotencyKey: 'batch-1',
    });

    expect(first.idempotentReplay).toBe(false);
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.released).toEqual(first.released);
    expect(replay.rejected).toEqual(first.rejected);
    expect((await system.service.getAudit(contextA, L(1))).events).toHaveLength(1);

    await expectDecisionError(
      system.service.releaseBatch(contextA, {
        linhasDigitaveis: [L(2)],
        idempotencyKey: 'batch-1',
      }),
      'IDEMPOTENCY_CONFLICT',
      409,
    );
    expect((await system.service.getDecision(contextA, L(2))).status).toBe('PENDING');
    expect((await system.service.getAudit(contextA, L(2))).events).toEqual([]);
  });

  it('cobre release, hold e undo com chave de idempotência', async () => {
    const system = createTestSystem(baseSeed());

    const release = await system.service.release(contextA, L(102), {
      justification: 'Ok',
      idempotencyKey: 'release-1',
    });
    const releaseReplay = await system.service.release(contextA, L(102), {
      justification: 'Ok',
      idempotencyKey: 'release-1',
    });
    expect(releaseReplay.idempotentReplay).toBe(true);
    expect(releaseReplay.auditEventId).toBe(release.auditEventId);
    expect((await system.service.getAudit(contextA, L(102))).events).toHaveLength(1);

    const hold = await system.service.hold(contextA, L(102), {
      reason: 'R',
      idempotencyKey: 'hold-1',
    });
    const holdReplay = await system.service.hold(contextA, L(102), {
      reason: 'R',
      idempotencyKey: 'hold-1',
    });
    expect(holdReplay.idempotentReplay).toBe(true);
    expect(holdReplay.auditEventId).toBe(hold.auditEventId);
    expect((await system.service.getAudit(contextA, L(102))).events).toHaveLength(2);

    const undo = await system.service.undo(contextA, L(102), {
      reason: 'U',
      idempotencyKey: 'undo-1',
    });
    const undoReplay = await system.service.undo(contextA, L(102), {
      reason: 'U',
      idempotencyKey: 'undo-1',
    });
    expect(undoReplay.idempotentReplay).toBe(true);
    expect(undoReplay.auditEventId).toBe(undo.auditEventId);
    expect((await system.service.getAudit(contextA, L(102))).events).toHaveLength(3);
    expect((await system.service.getDecision(contextA, L(102))).status).toBe('RELEASED');
  });

  it('isola chaves de idempotência por empresa', async () => {
    const system = createTestSystem(baseSeed());

    const first = await system.service.releaseBatch(contextA, {
      linhasDigitaveis: [L(101)],
      idempotencyKey: 'same-key',
    });
    const second = await system.service.releaseBatch(contextB, {
      linhasDigitaveis: [L(201)],
      idempotencyKey: 'same-key',
    });

    expect(first.released.map((item) => item.linhaDigitavel)).toEqual([L(101)]);
    expect(second.released.map((item) => item.linhaDigitavel)).toEqual([L(201)]);
    expect(second.idempotentReplay).toBe(false);
  });
});
