import { randomUUID } from 'node:crypto';
import type { AutorizacaoAssinada } from './autorizacao';
import type { ClienteDoSeller } from './cliente-seller';
import {
  escolherOferta,
  type Descarte,
  type LimitesDaCompra,
  type Produto,
  type Vendedor,
} from './ofertas';
import type { criarPagamento, ResultadoDoPagamento } from './pagamento';
import type { criarPolicyGuard, Exigencia } from './policy-guard';

export interface PedidoDeVerificacao {
  mandateId: string;
  taskId: string;
  toolUseId: string;
  cnpj: string;
  produto: Produto;
  limites: LimitesDaCompra;
}

export type ResultadoDaCompra =
  | Exclude<ResultadoDoPagamento, { status: 'nao_encontrado' }>
  | { status: 'sem_oferta'; descartes: Descarte[] }
  | { status: 'cobranca_indisponivel' }
  | { status: 'bloqueado'; motivo: string; mensagem: string }
  /** Há reserva, mas nenhuma autorização gravada: outra execução está no meio ou caiu ali. */
  | { status: 'em_andamento' };

interface Dependencias {
  vendedores: readonly Vendedor[];
  seller: Pick<ClienteDoSeller, 'pedirCobranca'>;
  guard: Pick<ReturnType<typeof criarPolicyGuard>, 'autorizar'>;
  pagamento: Pick<ReturnType<typeof criarPagamento>, 'pagar' | 'recuperar'>;
}

/** O toolUseId identifica uma compra: repetido com outro pedido, traria o relatório errado. */
const conferirMesmoPedido = (
  { registro }: { registro: AutorizacaoAssinada },
  { mandateId, cnpj, produto }: PedidoDeVerificacao,
  vendedores: readonly Vendedor[],
): void => {
  const recurso = vendedores.find((item) => item.providerId === registro.providerId)?.recursos[
    produto
  ];
  if (
    registro.mandateId !== mandateId ||
    registro.cnpj !== cnpj ||
    (recurso && recurso.offerId !== registro.offerId)
  ) {
    throw new Error('Este toolUseId já foi usado em outra compra.');
  }
};

/** A compra inteira: recupera se já começou; se não, escolhe, confere, assina e paga. */
export const criarComprador = ({ vendedores, seller, guard, pagamento }: Dependencias) => ({
  async comprar(pedido: PedidoDeVerificacao): Promise<ResultadoDaCompra> {
    const { mandateId, taskId, toolUseId, cnpj, produto, limites } = pedido;

    const anterior = await pagamento.recuperar({ taskId, toolUseId });
    if (anterior.status !== 'nao_encontrado') {
      conferirMesmoPedido(anterior, pedido, vendedores);
      return anterior;
    }

    const { oferta, descartes } = await escolherOferta(produto, vendedores, limites);
    if (!oferta) return { status: 'sem_oferta', descartes };

    // Sorteada: não se repete entre empresas, e o vendedor não consegue adivinhar outra.
    const idempotencyKey = randomUUID();
    let exigencias: Exigencia[];
    try {
      exigencias = await seller.pedirCobranca({ ...oferta, cnpj, idempotencyKey });
    } catch {
      return { status: 'cobranca_indisponivel' };
    }

    const decisao = await guard.autorizar({
      mandateId,
      taskId,
      toolUseId,
      idempotencyKey,
      cnpj,
      oferta,
      exigencias,
    });
    if (decisao.status === 'bloqueado') return decisao;

    const resultado =
      decisao.status === 'aprovado'
        ? await pagamento.pagar(decisao.ordem)
        : await pagamento.recuperar({ taskId, toolUseId });
    if (resultado.status === 'nao_encontrado') return { status: 'em_andamento' };
    conferirMesmoPedido(resultado, pedido, vendedores);
    return resultado;
  },
});
