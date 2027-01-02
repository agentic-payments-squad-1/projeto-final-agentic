import {
  criarAssinador,
  type AutorizacaoAssinada,
  type ContaPagadora,
  type Relatorio,
  type RepositorioDeAutorizacoes,
} from './autorizacao';
import type { ClienteDoSeller } from './cliente-seller';
import { criarComprador, type ResultadoDaCompra } from './compra';
import type { LeitorDeNonce } from './nonce';
import type { Produto, Vendedor } from './ofertas';
import { criarPagamento, type ChaveDaReserva, type FechamentoNoLedger } from './pagamento';
import { criarPolicyGuard, type PedidoDeReserva, type RespostaDaReserva } from './policy-guard';

/** Mesmo prazo do cache de dossiê do Buyer Core (RF11). */
export const VALIDADE_DO_RELATORIO_MS = 30 * 24 * 60 * 60 * 1000;

/** Quem age no Buyer Core: aparece na auditoria dele. */
export interface ContextoDaEmpresa {
  companyId: string;
  actorId: string;
}

type Fechamento = ReturnType<FechamentoNoLedger['settle']>;

/** Compatível com `BuyerCore`, de apps/buyer-core. Só o que a compra usa. */
export interface BuyerCore {
  mandateService: {
    list(ctx: ContextoDaEmpresa): Promise<
      readonly {
        id: string;
        status: string;
        allowedProviders: readonly string[];
        maxPerQueryCentavos: number;
      }[]
    >;
  };
  ledgerService: {
    getUsage(ctx: ContextoDaEmpresa, mandateId: string): Promise<{ remainingCentavos: number }>;
    reserve(ctx: ContextoDaEmpresa, pedido: PedidoDeReserva): Promise<RespostaDaReserva>;
    settle(ctx: ContextoDaEmpresa, chave: ChaveDaReserva): Fechamento;
    release(
      ctx: ContextoDaEmpresa,
      chave: ChaveDaReserva & { reason: 'EXPIRED_NONCE' },
    ): Fechamento;
  };
}

/** O que a compra usa de `PaidVerificationRequest`, da triagem. */
export interface PedidoDaTriagem {
  tenantId: string;
  cnpj: string;
  queryType: 'basic' | 'full';
}

/** Mesmo formato de `PaidVerificationResult`, da triagem. */
export interface ResultadoDaTriagem {
  dossier: { cnpj: string; riskLevel: 'low' | 'high'; summary?: string; checkedAt: string };
  costCentavos: number;
}

/** A triagem só recebe "não deu". O motivo sai por aqui, sem dados da assinatura. */
export interface Ocorrencia {
  tenantId: string;
  cnpj: string;
  situacao: Exclude<ResultadoDaCompra['status'], 'concluido'> | 'sem_mandato' | 'erro';
  detalhe?: string;
}

interface Dependencias {
  buyer: BuyerCore;
  vendedores: readonly Vendedor[];
  conta: ContaPagadora;
  /** Sempre o repositório da própria empresa (RNF02). */
  repositorioDa: (companyId: string) => RepositorioDeAutorizacoes;
  seller: ClienteDoSeller;
  rede: LeitorDeNonce;
  registrar: (ocorrencia: Ocorrencia) => void;
  agora?: () => Date;
}

const PRODUTOS: Record<PedidoDaTriagem['queryType'], Produto> = {
  basic: 'consulta_basica',
  full: 'dossie_completo',
};

const detalhar = (resultado: ResultadoDaCompra): string | undefined => {
  if ('registro' in resultado) return resultado.registro.motivo;
  if (resultado.status === 'bloqueado') return resultado.motivo;
  if (resultado.status === 'sem_oferta') {
    return resultado.descartes.map((item) => `${item.providerId}: ${item.motivo}`).join(', ');
  }
  return undefined;
};

const paraTriagem = (
  registro: AutorizacaoAssinada,
  { cnpj, riskLevel, summary }: Relatorio,
  costCentavos: number,
): ResultadoDaTriagem => {
  if (riskLevel !== 'low' && riskLevel !== 'high') {
    throw new Error('Relatório sem nível de risco válido.');
  }
  return {
    dossier: {
      cnpj,
      riskLevel,
      checkedAt: registro.assinadaEm,
      ...(typeof summary === 'string' && { summary }),
    },
    costCentavos,
  };
};

/**
 * Liga a compra x402 à triagem do Buyer Core, como um `PaidVerificationPort`.
 *
 * A chave da compra sai da empresa, do CNPJ e do produto. Assim, analisar de novo continua a
 * compra que já começou, em vez de pagar outra, mesmo em outro processo.
 */
export const criarVerificacaoPaga = ({
  buyer,
  vendedores,
  conta,
  repositorioDa,
  seller,
  rede,
  registrar,
  agora = () => new Date(),
}: Dependencias) => {
  const verificar = async (
    pedido: PedidoDaTriagem,
    avisar: (situacao: Ocorrencia['situacao'], detalhe?: string) => void,
  ): Promise<ResultadoDaTriagem | null> => {
    const ctx = { companyId: pedido.tenantId, actorId: 'x402-client' };
    const cnpj = pedido.cnpj.replace(/[./-]/g, '');
    const produto = PRODUTOS[pedido.queryType];
    const { ledgerService, mandateService } = buyer;
    const repositorio = repositorioDa(ctx.companyId);
    const pagamento = criarPagamento({
      assinador: criarAssinador(conta, repositorio, agora),
      repositorio,
      vendedor: seller,
      rede,
      ledger: {
        settle: (chave) => ledgerService.settle(ctx, chave),
        release: (chave) => ledgerService.release(ctx, chave),
      },
    });

    const concluir = (resultado: ResultadoDaCompra): ResultadoDaTriagem | null => {
      if (resultado.status === 'concluido') {
        const { registro, relatorio } = resultado;
        return paraTriagem(registro, relatorio, registro.precoReferenciaCentavos);
      }
      avisar(resultado.status, detalhar(resultado));
      return null;
    };

    const taskId = `verificacao-${cnpj}`;
    /** O relatório já pago, se ainda vale. O custo é zero: já apareceu na análise que pagou. */
    const reaproveitar = (registro: AutorizacaoAssinada): ResultadoDaTriagem | null => {
      const idade = agora().getTime() - Date.parse(registro.assinadaEm);
      return registro.estado === 'COMPLETED' &&
        registro.relatorio &&
        idade < VALIDADE_DO_RELATORIO_MS
        ? paraTriagem(registro, registro.relatorio, 0)
        : null;
    };
    /** Para a triagem, o dossiê completo também atende a quem pede a consulta básica. */
    const reaproveitarCompleto = async (): Promise<ResultadoDaTriagem | null> => {
      if (produto === PRODUTOS.full) return null;
      for (let numero = 1; ; numero += 1) {
        const registro = await repositorio.buscar(taskId, `${PRODUTOS.full}-${numero}`);
        if (!registro) return null;
        const resultado = reaproveitar(registro);
        if (resultado) return resultado;
      }
    };

    // Cada número é uma compra. Passa para o próximo só se a anterior venceu sem cobrança ou se o
    // relatório dela já está velho.
    for (let numero = 1; ; numero += 1) {
      const chave = { taskId, toolUseId: `${produto}-${numero}` };
      const anterior = await repositorio.buscar(chave.taskId, chave.toolUseId);

      if (!anterior) {
        const completo = await reaproveitarCompleto();
        if (completo) return completo;

        const mandatos = await mandateService.list(ctx);
        const mandato = mandatos.find((item) => item.status === 'ACTIVE');
        if (!mandato) {
          avisar('sem_mandato');
          return null;
        }
        const { remainingCentavos } = await ledgerService.getUsage(ctx, mandato.id);
        const comprador = criarComprador({
          vendedores,
          seller,
          pagamento,
          guard: criarPolicyGuard(vendedores, {
            reserve: (reserva) => ledgerService.reserve(ctx, reserva),
          }),
        });
        return concluir(
          await comprador.comprar({
            ...chave,
            mandateId: mandato.id,
            cnpj,
            produto,
            limites: {
              fornecedoresPermitidos: mandato.allowedProviders,
              maxPorConsultaCentavos: mandato.maxPerQueryCentavos,
              saldoCentavos: remainingCentavos,
            },
          }),
        );
      }

      if (anterior.estado === 'BLOCKED') continue;
      if (anterior.estado === 'COMPLETED' && anterior.relatorio) {
        const resultado = reaproveitar(anterior);
        if (!resultado) continue;
        // O completo vale mais: pode ter achado um risco que a básica não viu.
        return (await reaproveitarCompleto()) ?? resultado;
      }

      // Recuperar não depende do mandato: o dinheiro pode já ter saído.
      const resultado = await pagamento.recuperar(chave);
      if (resultado.status === 'vencido') continue;
      return concluir(resultado.status === 'nao_encontrado' ? { status: 'em_andamento' } : resultado);
    }
  };

  return {
    async verify(pedido: PedidoDaTriagem): Promise<ResultadoDaTriagem | null> {
      const avisar = (situacao: Ocorrencia['situacao'], detalhe?: string): void =>
        registrar({
          tenantId: pedido.tenantId,
          cnpj: pedido.cnpj,
          situacao,
          ...(detalhe && { detalhe }),
        });
      try {
        return await verificar(pedido, avisar);
      } catch (erro) {
        // A triagem engole o erro e responde "Confirmar antes". Sem isto, ninguém saberia o motivo.
        avisar('erro', erro instanceof Error ? erro.message : undefined);
        throw erro;
      }
    },
  };
};
