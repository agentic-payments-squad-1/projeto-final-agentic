import { randomBytes } from 'node:crypto';
import { isAddressEqual, toHex, type Address, type Hex, type LocalAccount } from 'viem';
import type { OrdemDePagamento } from './policy-guard';
import { REDE, USDC } from './rede';

/** Domínio EIP-712 do USDC na Base Sepolia. Fixo aqui: o `extra` do 402 não é usado para assinar. */
export const DOMINIO_USDC = {
  name: 'USDC',
  version: '2',
  chainId: REDE.id,
  verifyingContract: USDC,
} as const;

/** EIP-3009: o comprador assina a transferência e outra parte a envia à rede, pagando o gás. */
export const TIPOS_EIP3009 = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
} as const;

/** Folga para diferença entre o nosso relógio e o da rede. */
export const FOLGA_RELOGIO_SEGUNDOS = 600;

/** Números em texto, como no x402, para o registro poder virar JSON sem perder precisão. */
export interface Autorizacao {
  from: Address;
  to: Address;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: Hex;
}

/** Estados da auditoria combinados no README do projeto, da parte paga em diante. */
export type EstadoDoPagamento =
  | 'AWAITING_PAYMENT'
  | 'PAYMENT_SENT'
  | 'COMPLETED'
  | 'BLOCKED'
  | 'FAILED_RECOVERABLE';

export interface Relatorio {
  cnpj: string;
  [campo: string]: unknown;
}

export interface AutorizacaoAssinada {
  mandateId: string;
  taskId: string;
  toolUseId: string;
  idempotencyKey: string;
  cnpj: string;
  providerId: string;
  offerId: string;
  url: string;
  precoReferenciaCentavos: number;
  network: string;
  asset: Address;
  autorizacao: Autorizacao;
  /** Cobrança aceita, em JSON, para reenviar o pagamento igual ao original. */
  cobranca: string;
  /** Permite executar a transferência até `validBefore`. Não registrar em log. */
  assinatura: Hex;
  assinadaEm: string;
  estado: EstadoDoPagamento;
  /** Sobe a cada mudança. Evita que uma execução atrasada desfaça o que outra já gravou. */
  versao: number;
  /** O nonce apareceu como usado na rede: o dinheiro saiu, com ou sem relatório. */
  pago: boolean;
  motivo?: string;
  txHash?: Hex;
  relatorio?: Relatorio;
}

/** Já ligado à empresa autenticada, como o `Ledger`. A chave é `taskId` + `toolUseId`. */
export interface RepositorioDeAutorizacoes {
  buscar(taskId: string, toolUseId: string): Promise<AutorizacaoAssinada | undefined>;
  /** Grava só se a chave ainda não existir, de forma atômica. Devolve false se já existir. */
  criar(registro: AutorizacaoAssinada): Promise<boolean>;
  /** Grava só se a versão atual for `versaoEsperada`, de forma atômica. */
  atualizar(registro: AutorizacaoAssinada, versaoEsperada: number): Promise<boolean>;
}

export interface ResultadoDaAssinatura {
  registro: AutorizacaoAssinada;
  /** false: já havia uma autorização para a tarefa. Seguir para a recuperação antes de enviar. */
  nova: boolean;
}

export type ContaPagadora = Pick<LocalAccount, 'address' | 'signTypedData'>;

/** Impede que uma tarefa receba a assinatura de outra compra. */
const conferirMesmaCompra = (registro: AutorizacaoAssinada, ordem: OrdemDePagamento): void => {
  const mesma =
    registro.mandateId === ordem.mandateId &&
    registro.cnpj === ordem.cnpj &&
    registro.providerId === ordem.providerId &&
    registro.offerId === ordem.offerId &&
    registro.url === ordem.url &&
    registro.precoReferenciaCentavos === ordem.precoReferenciaCentavos &&
    registro.network === ordem.network &&
    isAddressEqual(registro.asset, ordem.asset) &&
    isAddressEqual(registro.autorizacao.to, ordem.payTo) &&
    registro.autorizacao.value === ordem.valorAtomico.toString();
  if (!mesma) {
    throw new Error('Já existe uma autorização de outra compra nesta tarefa. Use outro toolUseId.');
  }
};

/**
 * Assina uma ordem aprovada e só devolve a assinatura depois de gravada (RF25). Se a gravação
 * falhar, o erro sobe e nada pode ser enviado.
 */
export const criarAssinador = (
  conta: ContaPagadora,
  repositorio: RepositorioDeAutorizacoes,
  agora: () => Date = () => new Date(),
) => ({
  async assinar(ordem: OrdemDePagamento): Promise<ResultadoDaAssinatura> {
    const existente = await repositorio.buscar(ordem.taskId, ordem.toolUseId);
    if (existente) {
      conferirMesmaCompra(existente, ordem);
      return { registro: existente, nova: false };
    }

    if (isAddressEqual(conta.address, ordem.payTo)) {
      throw new Error('A carteira do comprador e a do vendedor não podem ser a mesma.');
    }

    const momento = agora();
    const segundos = BigInt(Math.floor(momento.getTime() / 1000));
    const mensagem = {
      from: conta.address,
      to: ordem.payTo,
      value: ordem.valorAtomico,
      validAfter: segundos - BigInt(FOLGA_RELOGIO_SEGUNDOS),
      validBefore: segundos + BigInt(ordem.validadeSegundos),
      nonce: toHex(randomBytes(32)),
    };
    const assinatura = await conta.signTypedData({
      domain: DOMINIO_USDC,
      types: TIPOS_EIP3009,
      primaryType: 'TransferWithAuthorization',
      message: mensagem,
    });

    const registro: AutorizacaoAssinada = {
      mandateId: ordem.mandateId,
      taskId: ordem.taskId,
      toolUseId: ordem.toolUseId,
      idempotencyKey: ordem.idempotencyKey,
      cnpj: ordem.cnpj,
      providerId: ordem.providerId,
      offerId: ordem.offerId,
      url: ordem.url,
      precoReferenciaCentavos: ordem.precoReferenciaCentavos,
      network: ordem.network,
      asset: ordem.asset,
      autorizacao: {
        from: mensagem.from,
        to: mensagem.to,
        value: mensagem.value.toString(),
        validAfter: mensagem.validAfter.toString(),
        validBefore: mensagem.validBefore.toString(),
        nonce: mensagem.nonce,
      },
      cobranca: ordem.cobranca,
      assinatura,
      assinadaEm: momento.toISOString(),
      estado: 'AWAITING_PAYMENT',
      versao: 1,
      pago: false,
    };

    if (await repositorio.criar(registro)) return { registro, nova: true };

    // Outra execução gravou primeiro: a assinatura feita aqui é descartada e vale a gravada.
    const vencedora = await repositorio.buscar(ordem.taskId, ordem.toolUseId);
    if (!vencedora) throw new Error('A autorização gravada não foi encontrada.');
    conferirMesmaCompra(vencedora, ordem);
    return { registro: vencedora, nova: false };
  },
});

/** Para testes e uso local. Em produção, os registros precisam sobreviver a uma queda. */
export const criarRepositorioEmMemoria = (): RepositorioDeAutorizacoes => {
  const registros = new Map<string, AutorizacaoAssinada>();
  const chave = (taskId: string, toolUseId: string): string => JSON.stringify([taskId, toolUseId]);
  return {
    async buscar(taskId, toolUseId) {
      const registro = registros.get(chave(taskId, toolUseId));
      return registro && structuredClone(registro);
    },
    async criar(registro) {
      const id = chave(registro.taskId, registro.toolUseId);
      if (registros.has(id)) return false;
      registros.set(id, structuredClone(registro));
      return true;
    },
    async atualizar(registro, versaoEsperada) {
      const id = chave(registro.taskId, registro.toolUseId);
      if (registros.get(id)?.versao !== versaoEsperada) return false;
      registros.set(id, structuredClone(registro));
      return true;
    },
  };
};
