import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { keccak256, verifyTypedData, type Hex } from 'viem';
import { DOMINIO_USDC, TIPOS_EIP3009 } from '../src/autorizacao';
import { criarClienteDoSeller } from '../src/cliente-seller';
import type { LeitorDeNonce } from '../src/nonce';
import type { Vendedor } from '../src/ofertas';
import { REDE_CAIP2, USDC } from '../src/rede';

export const CNPJ = '11222333000181';
export const CARTEIRA = '0x1111111111111111111111111111111111111111';
export const GOLPISTA = '0x2222222222222222222222222222222222222222';
export const CAMINHO = '/v1/risk-dossier';
const VALORES: Record<string, string> = { 'consulta-basica': '1000', 'dossie-completo': '10000' };

export const b64 = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString('base64');
export const deB64 = (valor: string) => JSON.parse(Buffer.from(valor, 'base64').toString());

export interface Resposta {
  status: number;
  corpo?: unknown;
  cabecalhos?: Record<string, string>;
}
interface Pedido {
  cnpj: string;
  ofertaId: string;
  idempotencyKey: string;
}
type Falha = 'perder-resposta' | 'fora-do-ar' | undefined;

const servidores: Server[] = [];
export const fecharSellers = async (): Promise<void> => {
  await Promise.all(
    servidores.splice(0).map((servidor) => {
      servidor.closeAllConnections();
      return new Promise((resolve) => servidor.close(resolve));
    }),
  );
};

/** Seller falso por HTTP, no formato combinado. Confere a assinatura e cobra cada nonce uma vez. */
export const abrirSellerFalso = async () => {
  const usados = new Map<Hex, Hex>();
  const entregues = new Map<string, { pedido: Pedido; resposta: Resposta }>();
  const recebidos: { corpo: Pedido; cabecalhos: IncomingHttpHeaders }[] = [];
  const estado = {
    falha: undefined as Falha,
    comPreco: true,
    /** Quanto a hora da rede está à frente da nossa. */
    adiantarSegundos: 0,
    mudarCobranca: {} as Record<string, unknown>,
    substituir: undefined as undefined | ((pago: boolean) => Resposta | undefined),
  };

  const termos = (ofertaId: string) => ({
    scheme: 'exact',
    network: REDE_CAIP2,
    asset: USDC,
    payTo: CARTEIRA,
    amount: VALORES[ofertaId]!,
  });
  const cobranca = (ofertaId: string) => ({
    ...termos(ofertaId),
    maxTimeoutSeconds: 300,
    extra: { name: 'USDC', version: '2' },
    ...estado.mudarCobranca,
  });

  const atender = async (corpo: Pedido, assinado?: string): Promise<Resposta> => {
    const anterior = entregues.get(corpo.idempotencyKey);
    if (anterior) {
      const mesmo = JSON.stringify(anterior.pedido) === JSON.stringify(corpo);
      return mesmo ? anterior.resposta : { status: 409 };
    }
    if (!assinado) {
      const exigencia = { x402Version: 2, resource: { url: CAMINHO }, accepts: [cobranca(corpo.ofertaId)] };
      return { status: 402, corpo: {}, cabecalhos: { 'PAYMENT-REQUIRED': b64(exigencia) } };
    }
    const { accepted, payload, x402Version } = deB64(assinado);
    const a = payload.authorization;
    const valida =
      x402Version === 2 &&
      JSON.stringify(accepted) === JSON.stringify(cobranca(corpo.ofertaId)) &&
      a.to === CARTEIRA &&
      a.value === accepted.amount &&
      !usados.has(a.nonce) &&
      (await verifyTypedData({
        address: a.from,
        domain: DOMINIO_USDC,
        types: TIPOS_EIP3009,
        primaryType: 'TransferWithAuthorization',
        message: {
          ...a,
          value: BigInt(a.value),
          validAfter: BigInt(a.validAfter),
          validBefore: BigInt(a.validBefore),
        },
        signature: payload.signature,
      }));
    if (!valida) {
      const recibo = { success: false, errorReason: 'invalid_payload' };
      return { status: 402, cabecalhos: { 'PAYMENT-RESPONSE': b64(recibo) } };
    }
    const txHash = keccak256(a.nonce);
    usados.set(a.nonce, txHash);
    const resposta: Resposta = {
      status: 200,
      corpo: { cnpj: '11.222.333/0001-81', riskLevel: 'low', summary: 'Nada consta' },
      cabecalhos: { 'PAYMENT-RESPONSE': b64({ success: true, transaction: txHash }) },
    };
    entregues.set(corpo.idempotencyKey, { pedido: corpo, resposta });
    return resposta;
  };

  const servidor = createServer(async (req, res) => {
    if (estado.falha === 'fora-do-ar') return void req.socket.destroy();
    if (req.method === 'GET') {
      const services = Object.keys(VALORES).map((offerId) => ({
        offerId,
        method: 'POST',
        path: CAMINHO,
        ...(estado.comPreco && {
          precoReferenciaCentavos: offerId === 'consulta-basica' ? 36 : 1_403,
        }),
        payment: termos(offerId),
      }));
      return void res.end(JSON.stringify({ x402Version: 2, services }));
    }
    let texto = '';
    for await (const parte of req) texto += parte;
    const corpo = JSON.parse(texto) as Pedido;
    recebidos.push({ corpo, cabecalhos: req.headers });
    const assinado = req.headers['payment-signature'] as string | undefined;
    const resposta = estado.substituir?.(!!assinado) ?? (await atender(corpo, assinado));
    if (assinado && estado.falha === 'perder-resposta') return void req.socket.destroy();
    res.writeHead(resposta.status, resposta.cabecalhos);
    res.end(resposta.corpo === undefined ? '' : JSON.stringify(resposta.corpo));
  });
  servidores.push(servidor);
  await new Promise<void>((resolve) => servidor.listen(0, '127.0.0.1', resolve));

  const vendedores: Vendedor[] = [
    {
      providerId: 'seller',
      origem: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
      payTo: CARTEIRA,
      recursos: {
        consulta_basica: {
          offerId: 'consulta-basica',
          caminho: CAMINHO,
          precoCentavos: { min: 30, max: 50 },
          maximoUsdcAtomico: 1_000n,
        },
        dossie_completo: {
          offerId: 'dossie-completo',
          caminho: CAMINHO,
          precoCentavos: { min: 1_000, max: 1_500 },
          maximoUsdcAtomico: 10_000n,
        },
      },
    },
  ];
  const rede: LeitorDeNonce = {
    consultar: async (_de, nonce) => ({
      usado: usados.has(nonce),
      horaDaRede: BigInt(Math.floor(Date.now() / 1000) + estado.adiantarSegundos),
    }),
    acharTransacao: async (_de, nonce) => usados.get(nonce),
  };
  const seller = criarClienteDoSeller({ pergunta: 500, pagamento: 500 });
  const pagos = () => recebidos.filter((item) => item.cabecalhos['payment-signature']);
  return { vendedores, estado, usados, recebidos, pagos, rede, seller };
};
