import { isAddress, isAddressEqual, type Address } from 'viem';
import { REDE_CAIP2, USDC } from './rede';

/**
 * Teto por pagamento na rede: 1 USDC de teste. O mandato limita o preço de referência em reais;
 * este teto limita o que sai da carteira, já que os dois valores não têm conversão entre si.
 */
export const TETO_USDC_ATOMICO = 1_000_000n;

/** Autorização curta: se a resposta se perder, a reserva não fica presa por muito tempo. */
export const VALIDADE_MAXIMA_SEGUNDOS = 600;

export type Produto = 'consulta_basica' | 'dossie_completo';

/**
 * O que cada produto é no vendedor e quanto pode custar. O caminho sozinho não basta: o seller
 * publica a básica e a completa no mesmo endereço.
 */
export interface Recurso {
  offerId: string;
  caminho: string;
  /** Faixa aceita em reais. Um preço baixo demais esconderia o gasto do limite mensal. */
  precoCentavos: { min: number; max: number };
  /** Máximo que pode sair da carteira por este produto, em unidades atômicas do USDC. */
  maximoUsdcAtomico: bigint;
}

/** Cadastro mantido por nós. Nunca é preenchido com dados do vendedor ou do chat. */
export interface FornecedorConfiavel {
  providerId: string;
  origem: string;
  payTo: Address;
  recursos: Partial<Record<Produto, Recurso>>;
}

export interface TermosDePagamento {
  scheme: string;
  network: string;
  asset: string;
  payTo: string;
  /** Unidades atômicas do USDC (6 casas), como no x402. */
  amount: string;
}

/** Oferta publicada pelo vendedor na descoberta. */
export interface Oferta {
  providerId: string;
  offerId: string;
  url: string;
  precoReferenciaCentavos: number;
  pagamento: TermosDePagamento;
}

/** Item de `accepts` da resposta 402. */
export interface Exigencia extends TermosDePagamento {
  maxTimeoutSeconds: number;
  extra?: Record<string, unknown>;
}

export interface PedidoDeCompra {
  mandateId: string;
  taskId: string;
  toolUseId: string;
  /** A mesma usada para pedir a cobrança: identifica o pedido no vendedor. */
  idempotencyKey: string;
  /** Quem será consultado, sem pontuação. */
  cnpj: string;
  oferta: Oferta;
  exigencias: readonly Exigencia[];
}

export interface PedidoDeReserva {
  mandateId: string;
  taskId: string;
  toolUseId: string;
  providerId: string;
  amountCentavos: number;
}

export type RespostaDaReserva =
  | { status: 'reserved' }
  | { status: 'idempotent'; reservation: { state: string } }
  | { status: 'blocked'; reason: string; message: string };

/**
 * Compatível com `LedgerService.reserve` do Buyer Core, já ligado à empresa autenticada.
 * O ledger valida mandato, assinatura, fornecedor, teto por consulta e saldo mensal.
 */
export interface Ledger {
  reserve(pedido: PedidoDeReserva): Promise<RespostaDaReserva>;
}

const MENSAGENS = {
  CNPJ_INVALIDO: 'CNPJ da consulta inválido.',
  FORNECEDOR_NAO_CADASTRADO: 'Fornecedor fora do cadastro de vendedores confiáveis.',
  ORIGEM_NAO_PERMITIDA: 'O endereço da oferta não é o do fornecedor cadastrado.',
  METODO_NAO_PERMITIDO: 'Só é aceito o pagamento por EIP-3009, liquidado depois da entrega.',
  OFERTA_NAO_CADASTRADA: 'A oferta não é de um produto cadastrado deste fornecedor.',
  PRECO_FORA_DO_CADASTRO: 'O preço em reais ou em USDC está fora do cadastrado para o produto.',
  ESQUEMA_NAO_PERMITIDO: 'Só é aceito o esquema de pagamento "exact".',
  REDE_NAO_PERMITIDA: 'Só é aceita a rede de teste Base Sepolia.',
  ATIVO_NAO_PERMITIDO: 'Só é aceito o USDC de teste da Base Sepolia.',
  DESTINO_NAO_PERMITIDO: 'A carteira de destino não é a do fornecedor cadastrado.',
  VALOR_INVALIDO: 'Valor do pagamento inválido.',
  ACIMA_DO_TETO_NA_REDE: 'Valor acima do teto por pagamento em USDC de teste.',
  COBRANCA_DIFERENTE_DA_OFERTA: 'A cobrança do 402 não corresponde à oferta escolhida.',
  VALIDADE_INVALIDA: 'Prazo da autorização fora do permitido.',
} as const;

export type MotivoLocal = keyof typeof MENSAGENS;

declare const aprovada: unique symbol;

/** Só o Policy Guard produz uma ordem. Quem assina deve aceitar apenas este tipo. */
export interface OrdemDePagamento {
  readonly [aprovada]: true;
  readonly mandateId: string;
  readonly taskId: string;
  readonly toolUseId: string;
  readonly idempotencyKey: string;
  readonly cnpj: string;
  readonly providerId: string;
  readonly offerId: string;
  readonly url: string;
  readonly precoReferenciaCentavos: number;
  readonly network: typeof REDE_CAIP2;
  readonly asset: Address;
  readonly payTo: Address;
  readonly valorAtomico: bigint;
  readonly validadeSegundos: number;
  /** Cobrança aceita, em JSON: o x402 pede que ela volte igual junto com a assinatura. */
  readonly cobranca: string;
}

export type Decisao =
  | { status: 'aprovado'; ordem: OrdemDePagamento }
  /** Já houve reserva para esta tarefa: seguir para a recuperação, nunca assinar de novo (RN08). */
  | { status: 'ja_reservado'; estado: string }
  | { status: 'bloqueado'; motivo: string; mensagem: string };

const bloquear = (motivo: MotivoLocal): Decisao => ({
  status: 'bloqueado',
  motivo,
  mensagem: MENSAGENS[motivo],
});

/** Aceita também o CNPJ alfanumérico, emitido desde julho de 2026. */
const CNPJ = /^[0-9A-Z]{12}\d{2}$/;

const mesmoEndereco = (recebido: string, esperado: Address): boolean =>
  isAddress(recebido) && isAddressEqual(recebido, esperado);

const lerValor = (valor: unknown): bigint | undefined =>
  typeof valor === 'string' && /^[1-9]\d{0,30}$/.test(valor) ? BigInt(valor) : undefined;

const origemDe = (url: string): string | undefined =>
  URL.canParse(url) ? new URL(url).origin : undefined;

export const conferirTermos = (
  termos: TermosDePagamento,
  fornecedor: FornecedorConfiavel,
): MotivoLocal | undefined => {
  if (termos.scheme !== 'exact') return 'ESQUEMA_NAO_PERMITIDO';
  if (termos.network !== REDE_CAIP2) return 'REDE_NAO_PERMITIDA';
  if (!mesmoEndereco(termos.asset, USDC)) return 'ATIVO_NAO_PERMITIDO';
  if (!mesmoEndereco(termos.payTo, fornecedor.payTo)) return 'DESTINO_NAO_PERMITIDO';
  const valor = lerValor(termos.amount);
  if (valor === undefined) return 'VALOR_INVALIDO';
  if (valor > TETO_USDC_ATOMICO) return 'ACIMA_DO_TETO_NA_REDE';
  return undefined;
};

/** Os dois preços vêm do vendedor: conferir só um deles deixaria o outro livre. */
export const precoDentroDoCadastro = (
  recurso: Recurso,
  precoReferenciaCentavos: number,
  valorAtomico: bigint,
): boolean =>
  precoReferenciaCentavos >= recurso.precoCentavos.min &&
  precoReferenciaCentavos <= recurso.precoCentavos.max &&
  valorAtomico <= recurso.maximoUsdcAtomico;

/**
 * Última barreira antes de assinar (RN06, RN07). Compara a oferta e o 402 com o nosso cadastro e,
 * se tudo bater, reserva o valor no ledger. Se o ledger falhar, o erro sobe e nada é assinado.
 */
export const criarPolicyGuard = (fornecedores: readonly FornecedorConfiavel[], ledger: Ledger) => ({
  async autorizar(pedido: PedidoDeCompra): Promise<Decisao> {
    const { mandateId, taskId, toolUseId, idempotencyKey, cnpj } = pedido;
    const { providerId, offerId, url, precoReferenciaCentavos, pagamento } = pedido.oferta;

    if (!CNPJ.test(cnpj)) return bloquear('CNPJ_INVALIDO');
    const fornecedor = fornecedores.find((item) => item.providerId === providerId);
    if (!fornecedor) return bloquear('FORNECEDOR_NAO_CADASTRADO');
    if (origemDe(url) !== new URL(fornecedor.origem).origin) return bloquear('ORIGEM_NAO_PERMITIDA');
    const recurso = Object.values(fornecedor.recursos).find(
      (item) =>
        item.offerId === offerId && new URL(item.caminho, fornecedor.origem).href === url,
    );
    if (!recurso) return bloquear('OFERTA_NAO_CADASTRADA');
    if (!Number.isSafeInteger(precoReferenciaCentavos) || precoReferenciaCentavos <= 0) {
      return bloquear('VALOR_INVALIDO');
    }

    const problemaNaOferta = conferirTermos(pagamento, fornecedor);
    if (problemaNaOferta) return bloquear(problemaNaOferta);
    const valorAtomico = BigInt(pagamento.amount);
    if (!precoDentroDoCadastro(recurso, precoReferenciaCentavos, valorAtomico)) {
      return bloquear('PRECO_FORA_DO_CADASTRO');
    }

    // Com uma única cobrança, informa o motivo exato (por exemplo, destino trocado).
    const [unica] = pedido.exigencias;
    if (unica && pedido.exigencias.length === 1) {
      const problemaNaCobranca = conferirTermos(unica, fornecedor);
      if (problemaNaCobranca) return bloquear(problemaNaCobranca);
    }

    const exigencia = pedido.exigencias.find(
      (item) => !conferirTermos(item, fornecedor) && BigInt(item.amount) === valorAtomico,
    );
    if (!exigencia) return bloquear('COBRANCA_DIFERENTE_DA_OFERTA');

    const { assetTransferMethod = 'eip3009', paymentFlow = 'authorization' } = exigencia.extra ?? {};
    if (assetTransferMethod !== 'eip3009' || paymentFlow !== 'authorization') {
      return bloquear('METODO_NAO_PERMITIDO');
    }

    const validadeSegundos = exigencia.maxTimeoutSeconds;
    if (
      !Number.isSafeInteger(validadeSegundos) ||
      validadeSegundos <= 0 ||
      validadeSegundos > VALIDADE_MAXIMA_SEGUNDOS
    ) {
      return bloquear('VALIDADE_INVALIDA');
    }

    // Montada antes do await: mudanças posteriores no pedido não alteram o que foi conferido.
    const ordem = Object.freeze({
      mandateId,
      taskId,
      toolUseId,
      idempotencyKey,
      cnpj,
      providerId,
      offerId,
      url,
      precoReferenciaCentavos,
      network: REDE_CAIP2,
      asset: USDC,
      payTo: fornecedor.payTo,
      valorAtomico,
      validadeSegundos,
      cobranca: JSON.stringify(exigencia),
    }) as OrdemDePagamento;

    const reserva = await ledger.reserve({
      mandateId,
      taskId,
      toolUseId,
      providerId,
      amountCentavos: precoReferenciaCentavos,
    });
    switch (reserva.status) {
      case 'reserved':
        return { status: 'aprovado', ordem };
      case 'idempotent':
        return { status: 'ja_reservado', estado: reserva.reservation.state };
      case 'blocked':
        return { status: 'bloqueado', motivo: reserva.reason, mensagem: reserva.message };
      default:
        throw new Error('Resposta desconhecida do ledger.');
    }
  },
});
