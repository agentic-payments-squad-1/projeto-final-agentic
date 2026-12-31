import { isHash, type Hex } from 'viem';
import type {
  AutorizacaoAssinada,
  Relatorio,
  RepositorioDeAutorizacoes,
  ResultadoDaAssinatura,
} from './autorizacao';
import type { LeitorDeNonce } from './nonce';
import type { OrdemDePagamento } from './policy-guard';

/** Espera depois do vencimento, antes de liberar a reserva, para a rede não voltar atrás. */
export const ESPERA_APOS_VENCER_SEGUNDOS = 60n;

export type RespostaDoVendedor =
  | { status: 'entregue'; relatorio: Relatorio; txHash?: string }
  /** Recebeu o pagamento e ainda está confirmando. */
  | { status: 'pendente' }
  /** Não conhece o pedido ou ainda não recebeu pagamento por ele. */
  | { status: 'nao_pago' }
  | { status: 'recusado'; motivo: string };

/** Fora do ar ou sem resposta a tempo: lança erro. Quem implementa deve impor um tempo limite. */
export interface ClienteDoVendedor {
  /** Pergunta pelo pedido com a `idempotencyKey`, sem mandar pagamento. */
  consultar(registro: AutorizacaoAssinada): Promise<RespostaDoVendedor>;
  /** Manda a autorização gravada. Pode repetir: a rede só aceita cada nonce uma vez. */
  enviar(registro: AutorizacaoAssinada): Promise<RespostaDoVendedor>;
}

export interface ChaveDaReserva {
  taskId: string;
  toolUseId: string;
}

type RespostaDoFechamento =
  | { status: 'settled' | 'released' }
  | { status: 'blocked'; reason: string; message: string };

/** Compatível com `LedgerService.settle` e `release`, já ligados à empresa autenticada. */
export interface FechamentoNoLedger {
  settle(chave: ChaveDaReserva): Promise<RespostaDoFechamento>;
  release(chave: ChaveDaReserva & { reason: 'EXPIRED_NONCE' }): Promise<RespostaDoFechamento>;
}

export type ResultadoDoPagamento =
  | { status: 'concluido'; registro: AutorizacaoAssinada; relatorio: Relatorio }
  /** O dinheiro saiu. Recuperar mais tarde, sem pagar de novo. */
  | { status: 'pago_sem_relatorio'; registro: AutorizacaoAssinada }
  /** Ainda não dá para saber. Recuperar mais tarde, sem pagar de novo. */
  | { status: 'aguardando'; registro: AutorizacaoAssinada }
  /** Venceu sem cobrança e a reserva foi liberada. Nova tentativa exige outro `toolUseId`. */
  | { status: 'vencido'; registro: AutorizacaoAssinada }
  | { status: 'nao_encontrado' };

interface Dependencias {
  assinador: { assinar(ordem: OrdemDePagamento): Promise<ResultadoDaAssinatura> };
  repositorio: RepositorioDeAutorizacoes;
  vendedor: ClienteDoVendedor;
  rede: LeitorDeNonce;
  ledger: FechamentoNoLedger;
}

class RegistroMudou extends Error {}

const terminou = ({ estado }: AutorizacaoAssinada): boolean =>
  estado === 'COMPLETED' || estado === 'BLOCKED';

const resumir = (registro: AutorizacaoAssinada): ResultadoDoPagamento => {
  if (registro.estado === 'COMPLETED' && registro.relatorio) {
    return { status: 'concluido', registro, relatorio: registro.relatorio };
  }
  if (registro.estado === 'BLOCKED') return { status: 'vencido', registro };
  return { status: registro.pago ? 'pago_sem_relatorio' : 'aguardando', registro };
};

const segundosDaAssinatura = ({ assinadaEm }: AutorizacaoAssinada): bigint =>
  BigInt(Math.floor(Date.parse(assinadaEm) / 1000));

/** Envia pagamentos e recupera os que ficaram sem resposta (RF13, RF25, RN08). */
export const criarPagamento = ({ assinador, repositorio, vendedor, rede, ledger }: Dependencias) => {
  const mudar = async (
    registro: AutorizacaoAssinada,
    mudanca: Partial<Pick<AutorizacaoAssinada, 'estado' | 'pago' | 'motivo' | 'txHash' | 'relatorio'>>,
  ): Promise<AutorizacaoAssinada> => {
    const novo = { ...registro, ...mudanca, versao: registro.versao + 1 };
    if (!(await repositorio.atualizar(novo, registro.versao))) throw new RegistroMudou();
    return novo;
  };

  const falhar = (registro: AutorizacaoAssinada, motivo: string) =>
    mudar(registro, { estado: 'FAILED_RECOVERABLE', motivo });

  const perguntar = async (
    chamada: () => Promise<RespostaDoVendedor>,
  ): Promise<RespostaDoVendedor | { status: 'indisponivel' }> => {
    try {
      return await chamada();
    } catch {
      return { status: 'indisponivel' };
    }
  };

  const acharTransacao = async (
    registro: AutorizacaoAssinada,
    informada?: string,
  ): Promise<Hex | undefined> => {
    if (registro.txHash) return registro.txHash;
    const { from, nonce, validBefore } = registro.autorizacao;
    try {
      // Prefere a rede ao que o vendedor informou.
      const naRede = await rede.acharTransacao(
        from,
        nonce,
        segundosDaAssinatura(registro),
        BigInt(validBefore),
      );
      if (naRede) return naRede;
    } catch {
      // Sem a rede, fica com o que o vendedor informou.
    }
    return informada !== undefined && isHash(informada) ? informada : undefined;
  };

  const confirmarGasto = async ({ taskId, toolUseId }: AutorizacaoAssinada): Promise<void> => {
    const resposta = await ledger.settle({ taskId, toolUseId });
    if (resposta.status === 'blocked') {
      throw new Error(`O ledger não confirmou o gasto: ${resposta.reason}.`);
    }
  };

  /** Conclui se o relatório for deste pedido. Confirma o gasto antes, para nunca ficar sem registro. */
  const concluir = async (
    registro: AutorizacaoAssinada,
    resposta: { relatorio: Relatorio; txHash?: string },
  ): Promise<AutorizacaoAssinada> => {
    await confirmarGasto(registro);
    const txHash = await acharTransacao(registro, resposta.txHash);
    return mudar(registro, {
      estado: 'COMPLETED',
      motivo: undefined,
      relatorio: resposta.relatorio,
      ...(txHash && { txHash }),
    });
  };

  const relatorioConfere = (registro: AutorizacaoAssinada, relatorio: Relatorio): boolean =>
    relatorio.cnpj === registro.cnpj;

  const enviar = async (registro: AutorizacaoAssinada): Promise<AutorizacaoAssinada> => {
    // Marca antes de mandar: se cair no meio, a recuperação sabe que pode ter saído.
    const enviado = await mudar(registro, { estado: 'PAYMENT_SENT', motivo: undefined });
    const resposta = await perguntar(() => vendedor.enviar(enviado));
    switch (resposta.status) {
      case 'entregue':
        return relatorioConfere(enviado, resposta.relatorio)
          ? concluir(enviado, resposta)
          : falhar(enviado, 'RELATORIO_DE_OUTRO_CNPJ');
      case 'recusado':
        // A reserva continua: o vendedor ainda tem uma assinatura que vale até vencer.
        return falhar(enviado, `RECUSADO_PELO_VENDEDOR: ${resposta.motivo.slice(0, 200)}`);
      case 'pendente':
        return falhar(enviado, 'CONFIRMACAO_PENDENTE');
      case 'nao_pago':
        return falhar(enviado, 'PAGAMENTO_NAO_RECONHECIDO');
      case 'indisponivel':
        return falhar(enviado, 'VENDEDOR_INDISPONIVEL');
    }
  };

  const recuperarRegistro = async (
    registro: AutorizacaoAssinada,
  ): Promise<AutorizacaoAssinada> => {
    const resposta = await perguntar(() => vendedor.consultar(registro));
    if (resposta.status === 'entregue' && relatorioConfere(registro, resposta.relatorio)) {
      return concluir(registro, resposta);
    }
    if (registro.pago) return registro;

    // O vendedor não resolveu. Quem decide se houve cobrança é a rede, não a palavra dele.
    const { from, nonce, validBefore } = registro.autorizacao;
    let situacao;
    try {
      situacao = await rede.consultar(from, nonce);
    } catch {
      return falhar(registro, 'REDE_INDISPONIVEL');
    }

    if (situacao.usado) {
      await confirmarGasto(registro);
      const txHash = await acharTransacao(registro);
      return mudar(registro, {
        estado: 'FAILED_RECOVERABLE',
        pago: true,
        motivo: 'PAGO_SEM_RELATORIO',
        ...(txHash && { txHash }),
      });
    }

    const vencimento = BigInt(validBefore);
    if (situacao.horaDaRede < vencimento) {
      // Já está confirmando do lado dele: reenviar só atrapalharia.
      if (resposta.status === 'pendente') return falhar(registro, 'CONFIRMACAO_PENDENTE');
      return enviar(registro);
    }
    if (situacao.horaDaRede < vencimento + ESPERA_APOS_VENCER_SEGUNDOS) {
      return falhar(registro, 'AGUARDANDO_VENCIMENTO');
    }

    const { taskId, toolUseId } = registro;
    const liberacao = await ledger.release({ taskId, toolUseId, reason: 'EXPIRED_NONCE' });
    if (liberacao.status === 'blocked') {
      throw new Error(`O ledger não liberou a reserva: ${liberacao.reason}.`);
    }
    return mudar(registro, { estado: 'BLOCKED', motivo: 'AUTORIZACAO_VENCIDA' });
  };

  const executar = async (
    registro: AutorizacaoAssinada,
    acao: (registro: AutorizacaoAssinada) => Promise<AutorizacaoAssinada>,
  ): Promise<ResultadoDoPagamento> => {
    if (terminou(registro)) return resumir(registro);
    try {
      return resumir(await acao(registro));
    } catch (erro) {
      if (!(erro instanceof RegistroMudou)) throw erro;
      // Outra execução cuidou deste pedido ao mesmo tempo: vale o que ela gravou.
      const atual = await repositorio.buscar(registro.taskId, registro.toolUseId);
      return atual ? resumir(atual) : { status: 'nao_encontrado' };
    }
  };

  return {
    /** Assina, grava e envia. Se a tarefa já tinha autorização, recupera em vez de pagar de novo. */
    async pagar(ordem: OrdemDePagamento): Promise<ResultadoDoPagamento> {
      const { registro, nova } = await assinador.assinar(ordem);
      return executar(registro, nova ? enviar : recuperarRegistro);
    },

    /** Pode ser chamada quantas vezes for preciso: nunca assina outra autorização. */
    async recuperar({ taskId, toolUseId }: ChaveDaReserva): Promise<ResultadoDoPagamento> {
      const registro = await repositorio.buscar(taskId, toolUseId);
      return registro ? executar(registro, recuperarRegistro) : { status: 'nao_encontrado' };
    },
  };
};
