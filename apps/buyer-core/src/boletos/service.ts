import type { AnalyzeBoletoResponse } from '../domain/boleto';
import type {
  DecisionAuditStorePort,
  DecisionRepositoryPort,
  TriageLookupPort,
} from '../decisions/ports';
import { MAX_LINHA_DIGITAVEL_LENGTH } from '../decisions/schemas';
import type { BoletoDecisionState, DecisionSnapshot, TriageStatus } from '../decisions/types';
import { normalizeLinhaDigitavel, parseLinhaDigitavel } from '../parser/febraban';
import { DECISIONS } from '../triage';
import {
  boletoAlreadyExistsError,
  boletoNotFoundError,
  invalidLinhaDigitavelError,
} from './errors';
import type { BoletoRepositoryPort } from './ports';
import type {
  BoletoDetailView,
  BoletoListFilter,
  BoletoRecord,
  BoletoTenant,
  BoletoView,
  IngestBoletoInput,
  IngestBoletoResult,
  LoteView,
} from './types';

export interface BoletosServiceDependencies {
  repository: BoletoRepositoryPort;
  decisionRepository: DecisionRepositoryPort;
  decisionAuditStore: DecisionAuditStorePort;
  triageStore: TriageLookupPort;
  now: () => Date;
}

const DEFAULT_SNAPSHOT: DecisionSnapshot = {
  status: 'PENDING',
  justification: null,
  decidedBy: null,
  decidedAt: null,
};

const TRIAGE_SEVERITY: Record<TriageStatus, number> = {
  [DECISIONS.podePagar]: 0,
  [DECISIONS.confirmarAntes]: 1,
  [DECISIONS.naoPagar]: 2,
};

const isWorseTriage = (previous: TriageStatus | null, next: TriageStatus): boolean =>
  previous !== null && TRIAGE_SEVERITY[next] > TRIAGE_SEVERITY[previous];

export class BoletosService {
  private readonly repository: BoletoRepositoryPort;
  private readonly decisionRepository: DecisionRepositoryPort;
  private readonly decisionAuditStore: DecisionAuditStorePort;
  private readonly triageStore: TriageLookupPort;
  private readonly now: () => Date;

  constructor(deps: BoletosServiceDependencies) {
    this.repository = deps.repository;
    this.decisionRepository = deps.decisionRepository;
    this.decisionAuditStore = deps.decisionAuditStore;
    this.triageStore = deps.triageStore;
    this.now = deps.now;
  }

  async ingest(tenant: BoletoTenant, input: IngestBoletoInput): Promise<IngestBoletoResult> {
    const parsed = parseLinhaDigitavel(input.linhaDigitavel, { referenceDate: this.now() });
    if (!parsed.valid) {
      throw invalidLinhaDigitavelError(parsed.errors);
    }
    const linhaDigitavel = normalizeLinhaDigitavel(parsed.linhaDigitavel);
    if (!linhaDigitavel || linhaDigitavel.length > MAX_LINHA_DIGITAVEL_LENGTH) {
      throw invalidLinhaDigitavelError(['linhaDigitavel inválida']);
    }
    const existing = await this.repository.get(tenant.companyId, linhaDigitavel);
    if (existing) {
      throw boletoAlreadyExistsError(linhaDigitavel);
    }

    const incluidoEm = this.now().toISOString();
    const record: BoletoRecord = {
      companyId: tenant.companyId,
      linhaDigitavel,
      source: input.source ?? 'PORTAL',
      beneficiarioNome: input.beneficiarioNome,
      beneficiarioCnpj: input.beneficiarioCnpj.replace(/\D/g, ''),
      bancoCodigo: parsed.bancoCodigo,
      valorCentavos: parsed.valorCentavos,
      vencimento: parsed.vencimento,
      categoriaServico: input.categoriaServico ?? null,
      incluidoPor: tenant.actorId ?? null,
      incluidoEm,
      analise: null,
      analisadoEm: null,
      triageStatus: null,
      triageMotivo: null,
    };
    const created = await this.repository.create(record);
    return { boleto: this.toView(created.record, null) };
  }

  async list(companyId: string, filter: BoletoListFilter = {}): Promise<LoteView> {
    const records = await this.repository.listByCompany(companyId);
    const decisions = await this.decisionRepository.listByCompany(companyId);
    const decisionsByLine = new Map(decisions.map((state) => [state.linhaDigitavel, state]));
    const search = filter.search?.trim().toLowerCase();

    const views = records
      .map((record) => this.toView(record, decisionsByLine.get(record.linhaDigitavel) ?? null))
      .filter((view) => {
        if (filter.status !== undefined && view.triagem?.status !== filter.status) {
          return false;
        }
        if (filter.decisao !== undefined && view.decisao.status !== filter.decisao) {
          return false;
        }
        if (filter.source !== undefined && view.source !== filter.source) {
          return false;
        }
        if (search) {
          const haystack = [
            view.linhaDigitavel,
            view.source,
            view.beneficiarioNome,
            view.beneficiarioCnpj,
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(search)) {
            return false;
          }
        }
        return true;
      });

    const verificadoAs =
      views.length > 0 && views.every((view) => view.triagem !== null)
        ? views
            .map((view) => view.triagem!.analisadoEm)
            .reduce((latest, value) => (value > latest ? value : latest))
        : null;
    return { boletos: views, verificadoAs };
  }

  async get(companyId: string, linhaDigitavel: string): Promise<BoletoDetailView> {
    const identifier = normalizeLinhaDigitavel(linhaDigitavel.trim());
    const record =
      identifier && identifier.length <= MAX_LINHA_DIGITAVEL_LENGTH
        ? await this.repository.get(companyId, identifier)
        : null;
    if (!record) {
      throw boletoNotFoundError(linhaDigitavel);
    }
    const [state, auditoria] = await Promise.all([
      this.decisionRepository.get(companyId, record.linhaDigitavel),
      this.decisionAuditStore.listByBoleto(companyId, record.linhaDigitavel),
    ]);
    return {
      ...this.toView(record, state),
      analise: record.analise,
      auditoria,
    };
  }

  async recordAnalysis(
    companyId: string,
    response: AnalyzeBoletoResponse,
  ): Promise<void> {
    if (!response.parsed.valid) {
      return;
    }
    const linhaDigitavel = normalizeLinhaDigitavel(response.boleto.linhaDigitavel ?? '');
    if (!linhaDigitavel || linhaDigitavel.length > MAX_LINHA_DIGITAVEL_LENGTH) {
      return;
    }
    if (!parseLinhaDigitavel(linhaDigitavel, { referenceDate: this.now() }).valid) {
      return;
    }
    const nowIso = this.now().toISOString();
    const existing = await this.repository.get(companyId, linhaDigitavel);
    const record: BoletoRecord = existing
      ? {
          ...existing,
          source: response.boleto.source,
          beneficiarioNome: response.boleto.beneficiarioNome,
          beneficiarioCnpj: response.boleto.beneficiarioCnpj.replace(/\D/g, ''),
          bancoCodigo: response.boleto.bancoCodigo,
          valorCentavos: response.boleto.valorCentavos,
          vencimento: response.boleto.vencimento,
          categoriaServico:
            response.boleto.categoriaServico ?? existing.categoriaServico,
          analise: response,
          analisadoEm: nowIso,
          triageStatus: response.decisao,
          triageMotivo: response.motivo,
        }
      : {
          companyId,
          linhaDigitavel,
          source: response.boleto.source,
          beneficiarioNome: response.boleto.beneficiarioNome,
          beneficiarioCnpj: response.boleto.beneficiarioCnpj.replace(/\D/g, ''),
          bancoCodigo: response.boleto.bancoCodigo,
          valorCentavos: response.boleto.valorCentavos,
          vencimento: response.boleto.vencimento,
          categoriaServico: response.boleto.categoriaServico,
          incluidoPor: null,
          incluidoEm: nowIso,
          analise: response,
          analisadoEm: nowIso,
          triageStatus: response.decisao,
          triageMotivo: response.motivo,
        };
    await this.repository.save(record);
    await this.triageStore.save({
      companyId,
      linhaDigitavel,
      status: response.decisao,
    });

    if (existing && isWorseTriage(existing.triageStatus, response.decisao)) {
      const state = await this.decisionRepository.get(companyId, linhaDigitavel);
      if (state && state.status === 'RELEASED') {
        const newSnapshot: DecisionSnapshot = {
          status: 'PENDING',
          justification: null,
          decidedBy: null,
          decidedAt: null,
        };
        await this.decisionRepository.save({
          companyId,
          linhaDigitavel,
          ...newSnapshot,
          updatedAt: nowIso,
        });
        await this.decisionAuditStore.append({
          companyId,
          linhaDigitavel,
          actorId: 'system',
          action: 'UNDO',
          reason: 'Reanálise alterou o resultado para pior',
          triageStatus: response.decisao,
          previousStatus: 'RELEASED',
          newStatus: 'PENDING',
          previousSnapshot: {
            status: state.status,
            justification: state.justification,
            decidedBy: state.decidedBy,
            decidedAt: state.decidedAt,
          },
          newSnapshot,
          occurredAt: nowIso,
          targetEventId: null,
        });
      }
    }
  }

  private toView(record: BoletoRecord, state: BoletoDecisionState | null): BoletoView {
    const snapshot = state
      ? {
          status: state.status,
          justification: state.justification,
          decidedBy: state.decidedBy,
          decidedAt: state.decidedAt,
        }
      : DEFAULT_SNAPSHOT;
    return {
      companyId: record.companyId,
      linhaDigitavel: record.linhaDigitavel,
      source: record.source,
      beneficiarioNome: record.beneficiarioNome,
      beneficiarioCnpj: record.beneficiarioCnpj,
      bancoCodigo: record.bancoCodigo,
      valorCentavos: record.valorCentavos,
      vencimento: record.vencimento,
      categoriaServico: record.categoriaServico,
      incluidoPor: record.incluidoPor,
      incluidoEm: record.incluidoEm,
      triagem:
        record.triageStatus && record.analisadoEm
          ? {
              status: record.triageStatus,
              motivo: record.triageMotivo ?? '',
              analisadoEm: record.analisadoEm,
            }
          : null,
      decisao: {
        status: snapshot.status,
        triageStatus: record.triageStatus,
        justification: snapshot.justification,
        decidedBy: snapshot.decidedBy,
        decidedAt: snapshot.decidedAt,
      },
    };
  }
}
