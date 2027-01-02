import type { AuditEvent, AuditEventType, AuditOutcome } from '../domain/audit';
import type { MonthUsage } from '../domain/ledger';
import { isMonthKey, monthKey } from '../domain/ledger';
import { effectiveMandateStatus, toMandateView } from '../domain/mandate';
import type { EffectiveMandateStatus } from '../domain/mandate';
import { ValidationError } from '../domain/errors';
import type { AuditRepository } from '../ports/audit-repository';
import type { Clock } from '../ports/clock';
import type { LedgerRepository } from '../ports/ledger-repository';
import type { MandateRepository } from '../ports/mandate-repository';
import type { TenantContext } from '../tenant/tenant-context';

export const SPENDING_HISTORY_TYPES = ['COMPRA', 'RECUSA', 'LIMITE'] as const;
export type SpendingHistoryType = (typeof SPENDING_HISTORY_TYPES)[number];

export interface SpendingQuery {
  month?: string;
  from?: string;
  to?: string;
  actorId?: string;
  type?: SpendingHistoryType;
  page?: number;
  pageSize?: number;
}

export interface SpendingLimitView {
  mandateId: string;
  status: EffectiveMandateStatus;
  maxPerQueryCentavos: number;
  monthlyCapCentavos: number;
  validUntil: string;
  por: string;
  em: string;
  pausado: boolean;
}

export interface SpendingPersonSummary {
  actorId: string;
  pesquisas: number;
  gastoCentavos: number;
}

export interface SpendingSummary {
  companyId: string;
  month: string;
  usage: MonthUsage;
  limite: SpendingLimitView | null;
  pausado: boolean;
  gastoCentavos: number;
  pesquisas: number;
  porPessoa: SpendingPersonSummary[];
}

export interface SpendingHistoryEvent {
  id: string;
  type: SpendingHistoryType;
  kind: AuditEventType;
  outcome: AuditOutcome;
  occurredAt: string;
  actorId: string;
  month: string | null;
  mandateId?: string;
  taskId?: string;
  toolUseId?: string;
  providerId?: string;
  amountCentavos?: number;
  reason?: string;
}

export interface SpendingHistoryPage {
  events: SpendingHistoryEvent[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  actors: string[];
  totals: Record<SpendingHistoryType, number>;
}

export interface SpendingView {
  summary: SpendingSummary;
  history: SpendingHistoryPage;
}

const PURCHASE_TYPES: readonly AuditEventType[] = ['RESERVATION_SETTLED'];
const REFUSAL_TYPES: readonly AuditEventType[] = [
  'AUTHORIZATION_BLOCKED',
  'RESERVATION_BLOCKED',
  'RESERVATION_SETTLE_BLOCKED',
  'RESERVATION_RELEASE_BLOCKED',
];
const LIMIT_TYPES: readonly AuditEventType[] = [
  'MANDATE_CREATED',
  'MANDATE_SIGNED',
  'MANDATE_REVOKED',
];

const eventType = (event: AuditEvent): SpendingHistoryType | null => {
  if (PURCHASE_TYPES.includes(event.type) && event.outcome === 'SETTLED') {
    return 'COMPRA';
  }
  if (REFUSAL_TYPES.includes(event.type)) {
    return 'RECUSA';
  }
  if (LIMIT_TYPES.includes(event.type)) {
    return 'LIMITE';
  }
  return null;
};

const eventMonth = (event: AuditEvent): string | null => {
  const metadataMonth = event.metadata?.month;
  if (typeof metadataMonth === 'string' && isMonthKey(metadataMonth)) {
    return metadataMonth;
  }
  const createdAt = new Date(event.createdAt);
  return Number.isNaN(createdAt.getTime()) ? null : monthKey(createdAt);
};

const parseBound = (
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
    throw new ValidationError(`VALIDATION_ERROR`, `${field} inválido: use YYYY-MM-DD ou ISO-8601`);
  }
  return timestamp;
};

export interface SpendingServiceDependencies {
  mandateRepository: MandateRepository;
  ledgerRepository: LedgerRepository;
  auditRepository: AuditRepository;
  clock: Clock;
}

export class SpendingService {
  constructor(private readonly deps: SpendingServiceDependencies) {}

  async view(ctx: TenantContext, query: SpendingQuery = {}): Promise<SpendingView> {
    const summary = await this.summary(ctx, query.month);
    const history = await this.history(ctx, query);
    return { summary, history };
  }

  async summary(ctx: TenantContext, monthInput?: string): Promise<SpendingSummary> {
    const now = this.deps.clock.now();
    const month = this.resolveMonth(monthInput, now);
    const mandates = await this.deps.mandateRepository.list(ctx.companyId);
    const withStatus = mandates.map((mandate) => ({
      mandate,
      status: effectiveMandateStatus(mandate, now),
    }));
    const active = withStatus.find((item) => item.status === 'ACTIVE');
    const latest = withStatus.at(-1);
    const chosen = active ?? latest;
    const pausado = !active && latest?.status === 'REVOKED';
    const cap = chosen?.mandate.monthlyCapCentavos ?? 0;
    const usage = await this.deps.ledgerRepository.getUsage(ctx.companyId, month, cap);

    const events = await this.deps.auditRepository.list(ctx.companyId);
    const settled = events.filter(
      (event) => eventType(event) === 'COMPRA' && eventMonth(event) === month,
    );
    const actorId = ctx.actorId ?? 'local-user';
    const isAdmin = ctx.role === 'ADMIN';
    const visibleSettled = isAdmin
      ? settled
      : settled.filter((event) => event.actorId === actorId);

    const people = new Map<string, SpendingPersonSummary>();
    for (const event of visibleSettled) {
      const current = people.get(event.actorId) ?? {
        actorId: event.actorId,
        pesquisas: 0,
        gastoCentavos: 0,
      };
      current.pesquisas += 1;
      current.gastoCentavos += event.amountCentavos ?? 0;
      people.set(event.actorId, current);
    }
    const ownSettledCentavos = visibleSettled.reduce(
      (total, event) => total + (event.amountCentavos ?? 0),
      0,
    );
    const visibleUsage: MonthUsage = isAdmin
      ? usage
      : {
          companyId: usage.companyId,
          month: usage.month,
          monthlyCapCentavos: usage.monthlyCapCentavos,
          reservedCentavos: 0,
          settledCentavos: ownSettledCentavos,
          committedCentavos: ownSettledCentavos,
          remainingCentavos: Math.max(0, usage.monthlyCapCentavos - ownSettledCentavos),
        };
    return {
      companyId: ctx.companyId,
      month,
      usage: visibleUsage,
      limite: chosen
        ? {
            mandateId: chosen.mandate.id,
            status: toMandateView(chosen.mandate, now).status,
            maxPerQueryCentavos: chosen.mandate.maxPerQueryCentavos,
            monthlyCapCentavos: chosen.mandate.monthlyCapCentavos,
            validUntil: chosen.mandate.validUntil,
            por: chosen.mandate.createdBy,
            em: chosen.mandate.createdAt,
            pausado,
          }
        : null,
      pausado,
      gastoCentavos: isAdmin ? usage.settledCentavos : ownSettledCentavos,
      pesquisas: visibleSettled.length,
      porPessoa: Array.from(people.values()).sort((a, b) =>
        a.actorId.localeCompare(b.actorId),
      ),
    };
  }

  async history(
    ctx: TenantContext,
    query: SpendingQuery = {},
  ): Promise<SpendingHistoryPage> {
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Math.trunc(query.pageSize ?? 20)));
    if (query.month !== undefined && !isMonthKey(query.month)) {
      throw new ValidationError('VALIDATION_ERROR', 'month deve estar no formato YYYY-MM');
    }
    const fromMs = parseBound(query.from, 'from', false);
    const toMs = parseBound(query.to, 'to', true);
    if (fromMs !== null && toMs !== null && fromMs > toMs) {
      throw new ValidationError('VALIDATION_ERROR', 'from deve ser anterior a to');
    }
    const ownActorId = ctx.actorId ?? 'local-user';
    const actorFilter =
      ctx.role === 'ADMIN' ? query.actorId : ownActorId;
    const events = await this.deps.auditRepository.list(ctx.companyId);
    const mapped: SpendingHistoryEvent[] = [];
    for (const event of events) {
      const type = eventType(event);
      if (!type) {
        continue;
      }
      if (query.type !== undefined && type !== query.type) {
        continue;
      }
      if (query.month !== undefined && eventMonth(event) !== query.month) {
        continue;
      }
      const occurredTimestamp = Date.parse(event.createdAt);
      if (fromMs !== null && occurredTimestamp < fromMs) {
        continue;
      }
      if (toMs !== null && occurredTimestamp > toMs) {
        continue;
      }
      if (actorFilter !== undefined && event.actorId !== actorFilter) {
        continue;
      }
      mapped.push({
        id: event.id,
        type,
        kind: event.type,
        outcome: event.outcome,
        occurredAt: event.createdAt,
        actorId: event.actorId,
        month: eventMonth(event),
        ...(event.mandateId !== undefined ? { mandateId: event.mandateId } : {}),
        ...(event.taskId !== undefined ? { taskId: event.taskId } : {}),
        ...(event.toolUseId !== undefined ? { toolUseId: event.toolUseId } : {}),
        ...(event.providerId !== undefined ? { providerId: event.providerId } : {}),
        ...(event.amountCentavos !== undefined ? { amountCentavos: event.amountCentavos } : {}),
        ...(event.reason !== undefined ? { reason: event.reason } : {}),
      });
    }
    mapped.sort(
      (a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id),
    );
    const totals: Record<SpendingHistoryType, number> = {
      COMPRA: 0,
      RECUSA: 0,
      LIMITE: 0,
    };
    for (const event of mapped) {
      totals[event.type] += 1;
    }
    const actors = Array.from(new Set(mapped.map((event) => event.actorId))).sort();
    const start = (page - 1) * pageSize;
    return {
      events: mapped.slice(start, start + pageSize),
      total: mapped.length,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(mapped.length / pageSize)),
      actors,
      totals,
    };
  }

  private resolveMonth(input: string | undefined, now: Date): string {
    if (input === undefined) {
      return monthKey(now);
    }
    if (!isMonthKey(input)) {
      throw new ValidationError('VALIDATION_ERROR', 'month deve estar no formato YYYY-MM');
    }
    return input;
  }
}
