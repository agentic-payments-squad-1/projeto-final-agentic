import type { AutorizacaoAssinada, Relatorio } from './autorizacao';
import { ehObjeto, lerJsonLimitado } from './http';
import type { ClienteDoVendedor, RespostaDoVendedor } from './pagamento';
import type { Exigencia } from './policy-guard';

export const PERGUNTA_TIMEOUT_MS = 5_000;
/** Maior porque o vendedor espera a rede. Fica abaixo dos 30 s de um pedido na AWS. */
export const PAGAMENTO_TIMEOUT_MS = 15_000;

export interface PedidoAoSeller {
  url: string;
  cnpj: string;
  offerId: string;
  idempotencyKey: string;
}

export interface ClienteDoSeller extends ClienteDoVendedor {
  /** Pede a consulta sem pagar, para receber a cobrança do 402. */
  pedirCobranca(pedido: PedidoAoSeller): Promise<Exigencia[]>;
}

const codificar = (valor: unknown): string =>
  Buffer.from(JSON.stringify(valor), 'utf8').toString('base64');

const lerCabecalho = (resposta: Response, nome: string): Record<string, unknown> | undefined => {
  const valor = resposta.headers.get(nome);
  if (!valor) return undefined;
  try {
    const conteudo: unknown = JSON.parse(Buffer.from(valor, 'base64').toString('utf8'));
    return ehObjeto(conteudo) ? conteudo : undefined;
  } catch {
    return undefined;
  }
};

const texto = (valor: unknown): string => (typeof valor === 'string' ? valor : '');

const paraExigencia = (item: Record<string, unknown>): Exigencia => ({
  scheme: texto(item.scheme),
  network: texto(item.network),
  asset: texto(item.asset),
  payTo: texto(item.payTo),
  amount: texto(item.amount),
  maxTimeoutSeconds: typeof item.maxTimeoutSeconds === 'number' ? item.maxTimeoutSeconds : 0,
  ...(ehObjeto(item.extra) && { extra: item.extra }),
});

const lerRelatorio = (corpo: unknown): Relatorio => {
  if (!ehObjeto(corpo) || typeof corpo.cnpj !== 'string') {
    throw new Error('Relatório sem CNPJ.');
  }
  if (corpo.riskLevel !== 'low' && corpo.riskLevel !== 'high') {
    throw new Error('Relatório sem nível de risco válido.');
  }
  return { ...corpo, cnpj: corpo.cnpj.replace(/[./-]/g, '') };
};

const chamar = async (
  { url, cnpj, offerId, idempotencyKey }: PedidoAoSeller,
  timeoutMs: number,
  pagamento?: string,
): Promise<Response> =>
  fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      ...(pagamento && { 'PAYMENT-SIGNATURE': pagamento }),
    },
    // O manifesto chama de `offerId`; o corpo do pedido, de `ofertaId` (README do projeto).
    body: JSON.stringify({ cnpj, ofertaId: offerId, idempotencyKey }),
    // Um redirecionamento mandaria a assinatura para fora do cadastro.
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });

/** Monta o `PaymentPayload` do x402 v2 só com o que está gravado: reenviar gera sempre o mesmo. */
export const montarPagamento = (registro: AutorizacaoAssinada) => ({
  x402Version: 2,
  resource: { url: registro.url },
  accepted: JSON.parse(registro.cobranca) as Exigencia,
  payload: { signature: registro.assinatura, authorization: registro.autorizacao },
});

const interpretar = async (resposta: Response): Promise<RespostaDoVendedor> => {
  if (resposta.status === 200) {
    const relatorio = lerRelatorio(await lerJsonLimitado(resposta));
    const recibo = lerCabecalho(resposta, 'PAYMENT-RESPONSE');
    const txHash = texto(recibo?.transaction) || texto(relatorio.txHash);
    return { status: 'entregue', relatorio, ...(txHash && { txHash }) };
  }
  await resposta.body?.cancel();
  if (resposta.status === 202) return { status: 'pendente' };
  if (resposta.status === 402) {
    const recibo = lerCabecalho(resposta, 'PAYMENT-RESPONSE');
    return recibo?.success === false
      ? { status: 'recusado', motivo: texto(recibo.errorReason) || 'sem motivo' }
      : { status: 'nao_pago' };
  }
  if (resposta.status >= 400 && resposta.status < 500) {
    return { status: 'recusado', motivo: `HTTP ${resposta.status}` };
  }
  throw new Error(`O vendedor respondeu ${resposta.status}.`);
};

/** Conversa com o seller por x402 v2: `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE` e `PAYMENT-RESPONSE`. */
export const criarClienteDoSeller = (
  timeouts = { pergunta: PERGUNTA_TIMEOUT_MS, pagamento: PAGAMENTO_TIMEOUT_MS },
): ClienteDoSeller => ({
  async pedirCobranca(pedido) {
    const resposta = await chamar(pedido, timeouts.pergunta);
    await resposta.body?.cancel();
    if (resposta.status !== 402) {
      throw new Error(`Era esperado o 402, mas o vendedor respondeu ${resposta.status}.`);
    }
    const cobranca = lerCabecalho(resposta, 'PAYMENT-REQUIRED');
    if (cobranca?.x402Version !== 2 || !Array.isArray(cobranca.accepts)) {
      throw new Error('Cobrança fora do formato x402 v2.');
    }
    return cobranca.accepts.filter(ehObjeto).map(paraExigencia);
  },
  consultar: async (registro) => interpretar(await chamar(registro, timeouts.pergunta)),
  enviar: async (registro) =>
    interpretar(
      await chamar(registro, timeouts.pagamento, codificar(montarPagamento(registro))),
    ),
});
