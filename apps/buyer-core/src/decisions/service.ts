import { normalizeLinhaDigitavel } from '../parser/febraban';
import type {
  BatchReleaseRejected,
  BatchReleaseResult,
  BoletoDecisionResult,
  BoletoDecisionState,
  DecisionAuditEvent,
  DecisionContext,
  DecisionHistoryPage,
  DecisionHistoryQuery,
  DecisionSnapshot,
  DecisionStatus,
  TriageResult,
  TriageStatus,
} from './types';
import { isTriageStatus } from './types';
import type { ServiceDependencies } from './service-dependencies';
import { MAX_LINHA_DIGITAVEL_LENGTH } from './schemas';
import {
  boletoNotFoundError,
  DecisionError,
  idempotencyConflictError,
  invalidTriageStatusError,
  justificationRequiredError,
  nothingToUndoError,
  validationError,
} from './errors';

export interface ReleaseBatchInput {
  linhasDigitaveis?: string[];
  scope?: 'COMPANY';
  idempotencyKey?: string;
}

export interface ReleaseInput {
  justification?: string;
  idempotencyKey?: string;
}

export interface HoldInput {
  reason?: string;
  idempotencyKey?: string;
}

export interface UndoInput {
  reason?: string;
  idempotencyKey?: string;
}

export interface DecisionView {
  companyId: string;
  linhaDigitavel: string;
  status: DecisionStatus;
  triageStatus: TriageStatus;
  justification: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface AuditView {
  companyId: string;
  linhaDigitavel: string;
  events: DecisionAuditEvent[];
}

const INITIAL_SNAPSHOT: DecisionSnapshot = {
  status: 'PENDING',
  justification: null,
  decidedBy: null,
  decidedAt: null,
};

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const normalizeIdentifier = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw validationError('linhaDigitavel deve ser texto');
  }
  const normalized = normalizeLinhaDigitavel(value.trim());
  if (!normalized || normalized.length > MAX_LINHA_DIGITAVEL_LENGTH) {
    throw validationError('linhaDigitavel inválida');
  }
  return normalized;
};

const snapshotOf = (state: BoletoDecisionState): DecisionSnapshot => ({
  status: state.status,
  justification: state.justification,
  decidedBy: state.decidedBy,
  decidedAt: state.decidedAt,
});

const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

class SerialExecutor {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}

const assertContext = (context: DecisionContext): void => {
  if (
    !context ||
    !isNonEmptyString(context.companyId) ||
    !isNonEmptyString(context.actorId)
  ) {
    throw validationError('Contexto inválido: companyId e actorId são obrigatórios');
  }
};

const normalizeOptionalText = (value: string | undefined, field: string): string | null => {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw validationError(`${field} deve ser texto`);
  }
  if (value.length > 2000) {
    throw validationError(`${field} deve ter no máximo 2000 caracteres`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const normalizeIdempotencyKey = (value: string | undefined): string | null => {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw validationError('idempotencyKey deve ser texto');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 200) {
    throw validationError('idempotencyKey deve ter entre 1 e 200 caracteres');
  }
  return trimmed;
};

export class DecisionService {
  private readonly triageLookup: ServiceDependencies['triageLookup'];
  private readonly repository: ServiceDependencies['repository'];
  private readonly auditStore: ServiceDependencies['auditStore'];
  private readonly idempotencyStore: ServiceDependencies['idempotencyStore'];
  private readonly now: () => Date;
  private readonly serial = new SerialExecutor();

  constructor(deps: ServiceDependencies) {
    this.triageLookup = deps.triageLookup;
    this.repository = deps.repository;
    this.auditStore = deps.auditStore;
    this.idempotencyStore = deps.idempotencyStore;
    this.now = deps.now ?? (() => new Date());
  }

  async releaseBatch(
    context: DecisionContext,
    input: ReleaseBatchInput,
  ): Promise<BatchReleaseResult> {
    assertContext(context);
    const hasIds = input.linhasDigitaveis !== undefined;
    const hasScope = input.scope !== undefined;
    if (hasIds === hasScope) {
      throw validationError('Informe linhasDigitaveis ou scope COMPANY, mas não ambos');
    }
    if (input.scope !== undefined && input.scope !== 'COMPANY') {
      throw validationError('scope deve ser COMPANY');
    }
    let linhasDigitaveis: string[] | undefined;
    if (hasIds) {
      if (
        !Array.isArray(input.linhasDigitaveis) ||
        input.linhasDigitaveis.length === 0 ||
        input.linhasDigitaveis.length > 500
      ) {
        throw validationError('linhasDigitaveis deve conter entre 1 e 500 boletos');
      }
      const normalized = input.linhasDigitaveis.map((id) => normalizeIdentifier(id));
      linhasDigitaveis = Array.from(new Set(normalized));
    }
    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);
    const scope: 'BOLETO_IDS' | 'COMPANY' = input.scope === 'COMPANY' ? 'COMPANY' : 'BOLETO_IDS';
    const fingerprint = JSON.stringify({
      companyId: context.companyId,
      actorId: context.actorId,
      scope,
      linhasDigitaveis: linhasDigitaveis ?? null,
    });

    return this.executeCommand<BatchReleaseResult>(
      context,
      'RELEASE_BATCH',
      idempotencyKey,
      fingerprint,
      async () => {
        const targets = await this.resolveBatchTargets(
          context.companyId,
          scope,
          linhasDigitaveis,
        );
        const now = this.now().toISOString();
        const released: BatchReleaseResult['released'] = [];
        const rejected: BatchReleaseRejected[] = [];
        const prepared: Array<{
          linhaDigitavel: string;
          triageStatus: TriageStatus;
          previousSnapshot: DecisionSnapshot;
          newState: BoletoDecisionState;
        }> = [];

        for (const target of targets) {
          const triage = target.triage;
          if (!triage) {
            rejected.push({
              linhaDigitavel: target.linhaDigitavel,
              triageStatus: null,
              currentStatus: null,
              reason: 'TRIAGE_NOT_FOUND',
              message: 'Boleto não encontrado no resultado de triagem da empresa',
            });
            continue;
          }
          if (!isTriageStatus(triage.status)) {
            rejected.push({
              linhaDigitavel: target.linhaDigitavel,
              triageStatus: null,
              currentStatus: null,
              reason: 'INVALID_TRIAGE_STATUS',
              message: 'Resultado de triagem inválido',
            });
            continue;
          }
          const state = await this.repository.get(context.companyId, target.linhaDigitavel);
          const currentStatus: DecisionStatus = state?.status ?? 'PENDING';
          const previousSnapshot = state ? snapshotOf(state) : { ...INITIAL_SNAPSHOT };
          if (currentStatus === 'RELEASED') {
            rejected.push({
              linhaDigitavel: target.linhaDigitavel,
              triageStatus: triage.status,
              currentStatus,
              reason: 'ALREADY_RELEASED',
              message: 'Boleto já liberado',
            });
            continue;
          }
          if (currentStatus === 'HELD') {
            rejected.push({
              linhaDigitavel: target.linhaDigitavel,
              triageStatus: triage.status,
              currentStatus,
              reason: 'BOLETO_HELD',
              message: 'Boleto está segurado e exige decisão explícita',
            });
            continue;
          }
          if (triage.status !== 'Pode pagar') {
            rejected.push({
              linhaDigitavel: target.linhaDigitavel,
              triageStatus: triage.status,
              currentStatus,
              reason: 'TRIAGE_STATUS_NOT_RELEASABLE',
              message: `Boleto com status ${triage.status} não pode ser liberado em lote`,
            });
            continue;
          }
          const newSnapshot: DecisionSnapshot = {
            status: 'RELEASED',
            justification: null,
            decidedBy: context.actorId,
            decidedAt: now,
          };
          prepared.push({
            linhaDigitavel: target.linhaDigitavel,
            triageStatus: triage.status,
            previousSnapshot,
            newState: {
              companyId: context.companyId,
              linhaDigitavel: target.linhaDigitavel,
              ...newSnapshot,
              updatedAt: now,
            },
          });
        }

        for (const item of prepared) {
          await this.repository.save(item.newState);
          const event = await this.auditStore.append({
            companyId: context.companyId,
            linhaDigitavel: item.linhaDigitavel,
            actorId: context.actorId,
            action: 'RELEASE',
            reason: null,
            triageStatus: item.triageStatus,
            previousStatus: item.previousSnapshot.status,
            newStatus: 'RELEASED',
            previousSnapshot: item.previousSnapshot,
            newSnapshot: {
              status: item.newState.status,
              justification: item.newState.justification,
              decidedBy: item.newState.decidedBy,
              decidedAt: item.newState.decidedAt,
            },
            occurredAt: now,
            targetEventId: null,
          });
          released.push({
            linhaDigitavel: item.linhaDigitavel,
            triageStatus: item.triageStatus,
            status: 'RELEASED',
            justification: null,
            auditEventId: event.id,
          });
        }

        return {
          companyId: context.companyId,
          actorId: context.actorId,
          scope,
          released,
          rejected,
          releasedCount: released.length,
          rejectedCount: rejected.length,
          idempotentReplay: false,
        };
      },
    );
  }

  async release(
    context: DecisionContext,
    linhaDigitavel: string,
    input: ReleaseInput,
  ): Promise<BoletoDecisionResult> {
    assertContext(context);
    const identifier = normalizeIdentifier(linhaDigitavel);
    const justification = normalizeOptionalText(input.justification, 'justification');
    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);
    const fingerprint = JSON.stringify({
      companyId: context.companyId,
      actorId: context.actorId,
      linhaDigitavel: identifier,
      justification,
    });

    return this.executeCommand<BoletoDecisionResult>(
      context,
      'RELEASE',
      idempotencyKey,
      fingerprint,
      async () => {
        const triage = await this.requireTriage(context.companyId, identifier);
        const state = await this.repository.get(context.companyId, identifier);
        const previousSnapshot = state ? snapshotOf(state) : { ...INITIAL_SNAPSHOT };
        if (
          (triage.status !== 'Pode pagar' || previousSnapshot.status === 'HELD') &&
          justification === null
        ) {
          throw justificationRequiredError(identifier);
        }
        if (previousSnapshot.status === 'RELEASED') {
          return {
            companyId: context.companyId,
            linhaDigitavel: identifier,
            status: 'RELEASED',
            triageStatus: triage.status,
            justification: previousSnapshot.justification,
            decidedBy: previousSnapshot.decidedBy,
            decidedAt: previousSnapshot.decidedAt,
            outcome: 'ALREADY_RELEASED',
            changed: false,
            auditEventId: null,
            idempotentReplay: false,
          };
        }
        const now = this.now().toISOString();
        const newSnapshot: DecisionSnapshot = {
          status: 'RELEASED',
          justification,
          decidedBy: context.actorId,
          decidedAt: now,
        };
        await this.repository.save({
          companyId: context.companyId,
          linhaDigitavel: identifier,
          ...newSnapshot,
          updatedAt: now,
        });
        const event = await this.auditStore.append({
          companyId: context.companyId,
          linhaDigitavel: identifier,
          actorId: context.actorId,
          action: 'RELEASE',
          reason: justification,
          triageStatus: triage.status,
          previousStatus: previousSnapshot.status,
          newStatus: 'RELEASED',
          previousSnapshot,
          newSnapshot,
          occurredAt: now,
          targetEventId: null,
        });
        return {
          companyId: context.companyId,
          linhaDigitavel: identifier,
          status: 'RELEASED',
          triageStatus: triage.status,
          justification,
          decidedBy: context.actorId,
          decidedAt: now,
          outcome: 'RELEASED',
          changed: true,
          auditEventId: event.id,
          idempotentReplay: false,
        };
      },
    );
  }

  async hold(
    context: DecisionContext,
    linhaDigitavel: string,
    input: HoldInput,
  ): Promise<BoletoDecisionResult> {
    assertContext(context);
    const identifier = normalizeIdentifier(linhaDigitavel);
    const reason = normalizeOptionalText(input.reason, 'reason');
    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);
    const fingerprint = JSON.stringify({
      companyId: context.companyId,
      actorId: context.actorId,
      linhaDigitavel: identifier,
      reason,
    });

    return this.executeCommand<BoletoDecisionResult>(
      context,
      'HOLD',
      idempotencyKey,
      fingerprint,
      async () => {
        const triage = await this.requireTriage(context.companyId, identifier);
        const state = await this.repository.get(context.companyId, identifier);
        const previousSnapshot = state ? snapshotOf(state) : { ...INITIAL_SNAPSHOT };
        if (previousSnapshot.status === 'HELD') {
          return {
            companyId: context.companyId,
            linhaDigitavel: identifier,
            status: 'HELD',
            triageStatus: triage.status,
            justification: previousSnapshot.justification,
            decidedBy: previousSnapshot.decidedBy,
            decidedAt: previousSnapshot.decidedAt,
            outcome: 'ALREADY_HELD',
            changed: false,
            auditEventId: null,
            idempotentReplay: false,
          };
        }
        const now = this.now().toISOString();
        const newSnapshot: DecisionSnapshot = {
          status: 'HELD',
          justification: reason,
          decidedBy: context.actorId,
          decidedAt: now,
        };
        await this.repository.save({
          companyId: context.companyId,
          linhaDigitavel: identifier,
          ...newSnapshot,
          updatedAt: now,
        });
        const event = await this.auditStore.append({
          companyId: context.companyId,
          linhaDigitavel: identifier,
          actorId: context.actorId,
          action: 'HOLD',
          reason,
          triageStatus: triage.status,
          previousStatus: previousSnapshot.status,
          newStatus: 'HELD',
          previousSnapshot,
          newSnapshot,
          occurredAt: now,
          targetEventId: null,
        });
        return {
          companyId: context.companyId,
          linhaDigitavel: identifier,
          status: 'HELD',
          triageStatus: triage.status,
          justification: reason,
          decidedBy: context.actorId,
          decidedAt: now,
          outcome: 'HELD',
          changed: true,
          auditEventId: event.id,
          idempotentReplay: false,
        };
      },
    );
  }

  async undo(
    context: DecisionContext,
    linhaDigitavel: string,
    input: UndoInput,
  ): Promise<BoletoDecisionResult> {
    assertContext(context);
    const identifier = normalizeIdentifier(linhaDigitavel);
    const reason = normalizeOptionalText(input.reason, 'reason');
    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);
    const fingerprint = JSON.stringify({
      companyId: context.companyId,
      actorId: context.actorId,
      linhaDigitavel: identifier,
      reason,
    });

    return this.executeCommand<BoletoDecisionResult>(
      context,
      'UNDO',
      idempotencyKey,
      fingerprint,
      async () => {
        const triage = await this.requireTriage(context.companyId, identifier);
        const state = await this.repository.get(context.companyId, identifier);
        const events = await this.auditStore.listByBoleto(context.companyId, identifier);
        if (!state || events.length === 0) {
          throw nothingToUndoError(identifier);
        }
        const lastEvent = events[events.length - 1];
        if (lastEvent.action === 'UNDO') {
          throw nothingToUndoError(identifier);
        }
        const previousSnapshot = snapshotOf(state);
        const restoredSnapshot: DecisionSnapshot = { ...lastEvent.previousSnapshot };
        const now = this.now().toISOString();
        await this.repository.save({
          companyId: context.companyId,
          linhaDigitavel: identifier,
          ...restoredSnapshot,
          updatedAt: now,
        });
        const event = await this.auditStore.append({
          companyId: context.companyId,
          linhaDigitavel: identifier,
          actorId: context.actorId,
          action: 'UNDO',
          reason,
          triageStatus: triage.status,
          previousStatus: previousSnapshot.status,
          newStatus: restoredSnapshot.status,
          previousSnapshot,
          newSnapshot: restoredSnapshot,
          occurredAt: now,
          targetEventId: lastEvent.id,
        });
        return {
          companyId: context.companyId,
          linhaDigitavel: identifier,
          status: restoredSnapshot.status,
          triageStatus: triage.status,
          justification: restoredSnapshot.justification,
          decidedBy: restoredSnapshot.decidedBy,
          decidedAt: restoredSnapshot.decidedAt,
          outcome: 'UNDONE',
          changed: true,
          auditEventId: event.id,
          idempotentReplay: false,
        };
      },
    );
  }

  async getDecision(
    context: DecisionContext,
    linhaDigitavel: string,
  ): Promise<DecisionView> {
    assertContext(context);
    const identifier = normalizeIdentifier(linhaDigitavel);
    const triage = await this.requireTriage(context.companyId, identifier);
    const state = await this.repository.get(context.companyId, identifier);
    const snapshot = state ? snapshotOf(state) : { ...INITIAL_SNAPSHOT };
    return {
      companyId: context.companyId,
      linhaDigitavel: identifier,
      status: snapshot.status,
      triageStatus: triage.status,
      justification: snapshot.justification,
      decidedBy: snapshot.decidedBy,
      decidedAt: snapshot.decidedAt,
    };
  }

  async listHistory(
    context: DecisionContext,
    input: DecisionHistoryQuery = {},
  ): Promise<DecisionHistoryPage> {
    assertContext(context);
    const page = Math.max(1, Math.trunc(input.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize ?? 20)));
    const events = await this.auditStore.listByCompany(context.companyId);
    const fromMs = parseHistoryBound(input.from, 'from', false);
    const toMs = parseHistoryBound(input.to, 'to', true);
    if (fromMs !== null && toMs !== null && fromMs > toMs) {
      throw validationError('Periodo invalido: from deve ser anterior a to');
    }
    const normalizedSearch = input.search?.trim().toLowerCase();
    const filtered = events
      .filter((event) => {
        const occurredAt = Date.parse(event.occurredAt);
        if (fromMs !== null && occurredAt < fromMs) {
          return false;
        }
        if (toMs !== null && occurredAt > toMs) {
          return false;
        }
        if (input.actorId !== undefined && event.actorId !== input.actorId) {
          return false;
        }
        if (input.action !== undefined && event.action !== input.action) {
          return false;
        }
        if (input.result !== undefined && event.triageStatus !== input.result) {
          return false;
        }
        if (normalizedSearch) {
          const haystack = [
            event.linhaDigitavel,
            event.actorId,
            event.action,
            event.reason ?? '',
            event.newSnapshot.justification ?? '',
            event.previousSnapshot.justification ?? '',
            event.triageStatus,
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(normalizedSearch)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id));

    const totals: Record<string, number> = { RELEASE: 0, HOLD: 0, UNDO: 0 };
    for (const event of filtered) {
      totals[event.action] = (totals[event.action] ?? 0) + 1;
    }
    const actors = Array.from(new Set(filtered.map((event) => event.actorId))).sort();
    const start = (page - 1) * pageSize;
    return {
      companyId: context.companyId,
      events: filtered.slice(start, start + pageSize),
      total: filtered.length,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(filtered.length / pageSize)),
      actors,
      totals: totals as DecisionHistoryPage['totals'],
    };
  }

  async getAudit(context: DecisionContext, linhaDigitavel: string): Promise<AuditView> {
    assertContext(context);
    const identifier = normalizeIdentifier(linhaDigitavel);
    await this.requireTriage(context.companyId, identifier);
    const events = await this.auditStore.listByBoleto(context.companyId, identifier);
    return {
      companyId: context.companyId,
      linhaDigitavel: identifier,
      events,
    };
  }

  private async requireTriage(
    companyId: string,
    linhaDigitavel: string,
  ): Promise<TriageResult> {
    const result = await this.triageLookup.get(companyId, linhaDigitavel);
    const resultIdentifier =
      result && typeof result.linhaDigitavel === 'string'
        ? normalizeLinhaDigitavel(result.linhaDigitavel.trim())
        : '';
    if (
      !result ||
      result.companyId !== companyId ||
      resultIdentifier !== linhaDigitavel
    ) {
      throw boletoNotFoundError(linhaDigitavel);
    }
    if (!isTriageStatus(result.status)) {
      throw invalidTriageStatusError(linhaDigitavel, result.status);
    }
    return { ...result, linhaDigitavel: resultIdentifier };
  }

  private async resolveBatchTargets(
    companyId: string,
    scope: 'BOLETO_IDS' | 'COMPANY',
    linhasDigitaveis: string[] | undefined,
  ): Promise<Array<{ linhaDigitavel: string; triage: TriageResult | null }>> {
    if (scope === 'COMPANY') {
      const results = await this.triageLookup.listByCompany(companyId);
      const seen = new Set<string>();
      const targets: Array<{ linhaDigitavel: string; triage: TriageResult | null }> = [];
      for (const result of results) {
        if (!result || result.companyId !== companyId) {
          continue;
        }
        if (typeof result.linhaDigitavel !== 'string') {
          continue;
        }
        const identifier = normalizeLinhaDigitavel(result.linhaDigitavel.trim());
        if (!identifier || identifier.length > MAX_LINHA_DIGITAVEL_LENGTH) {
          continue;
        }
        if (seen.has(identifier)) {
          continue;
        }
        seen.add(identifier);
        targets.push({
          linhaDigitavel: identifier,
          triage: { ...result, linhaDigitavel: identifier },
        });
      }
      return targets.sort((a, b) => a.linhaDigitavel.localeCompare(b.linhaDigitavel));
    }
    const ids = linhasDigitaveis ?? [];
    const targets: Array<{ linhaDigitavel: string; triage: TriageResult | null }> = [];
    for (const identifier of ids) {
      const result = await this.triageLookup.get(companyId, identifier);
      const resultIdentifier =
        result && typeof result.linhaDigitavel === 'string'
          ? normalizeLinhaDigitavel(result.linhaDigitavel.trim())
          : '';
      if (!result || result.companyId !== companyId || resultIdentifier !== identifier) {
        targets.push({ linhaDigitavel: identifier, triage: null });
      } else {
        targets.push({
          linhaDigitavel: identifier,
          triage: { ...result, linhaDigitavel: resultIdentifier },
        });
      }
    }
    return targets;
  }

  private async executeCommand<T extends { idempotentReplay: boolean }>(
    context: DecisionContext,
    operation: string,
    idempotencyKey: string | null,
    fingerprint: string,
    execute: () => Promise<T>,
  ): Promise<T> {
    return this.serial.run(async () => {
      if (idempotencyKey) {
        const existing = await this.idempotencyStore.get(context.companyId, idempotencyKey);
        if (existing) {
          if (existing.operation !== operation || existing.fingerprint !== fingerprint) {
            throw idempotencyConflictError(idempotencyKey);
          }
          const replayed = cloneJson(existing.result) as T;
          replayed.idempotentReplay = true;
          return replayed;
        }
      }
      const result = await execute();
      if (idempotencyKey) {
        await this.idempotencyStore.put({
          companyId: context.companyId,
          key: idempotencyKey,
          operation,
          fingerprint,
          result: cloneJson(result),
          storedAt: this.now().toISOString(),
        });
      }
      return result;
    });
  }
}

export { DecisionError };

const parseHistoryBound = (
  value: string | undefined,
  field: string,
  endOfDay: boolean,
): number | null => {
  if (value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  const candidate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}-03:00`
    : trimmed;
  const timestamp = Date.parse(candidate);
  if (Number.isNaN(timestamp)) {
    throw validationError(`${field} invalido: use YYYY-MM-DD ou ISO-8601`);
  }
  return timestamp;
};
