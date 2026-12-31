import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { keccak256, verifyTypedData, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  criarAssinador,
  criarRepositorioEmMemoria,
  DOMINIO_USDC,
  TIPOS_EIP3009,
} from '../src/autorizacao';
import { criarClienteDoSeller } from '../src/cliente-seller';
import { criarComprador, type PedidoDeVerificacao } from '../src/compra';
import { CORPO_MAXIMO_BYTES } from '../src/http';
import type { Vendedor } from '../src/ofertas';
import { criarPagamento } from '../src/pagamento';
import { criarPolicyGuard } from '../src/policy-guard';
import { REDE_CAIP2, USDC } from '../src/rede';

const CNPJ = '11222333000181';
const CARTEIRA = '0x1111111111111111111111111111111111111111';
const GOLPISTA = '0x2222222222222222222222222222222222222222';
const CAMINHO = '/v1/risk-dossier';
const VALORES: Record<string, string> = { 'consulta-basica': '1000', 'dossie-completo': '10000' };

const b64 = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString('base64');
const deB64 = (valor: string) => JSON.parse(Buffer.from(valor, 'base64').toString());

interface Resposta {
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
afterEach(async () => {
  await Promise.all(
    servidores.splice(0).map((servidor) => {
      servidor.closeAllConnections();
      return new Promise((resolve) => servidor.close(resolve));
    }),
  );
});

/** Seller falso por HTTP, no formato combinado. Confere a assinatura e cobra cada nonce uma vez. */
const montar = async () => {
  const usados = new Map<Hex, Hex>();
  const entregues = new Map<string, { pedido: Pedido; resposta: Resposta }>();
  const recebidos: { corpo: Pedido; cabecalhos: IncomingHttpHeaders }[] = [];
  const estado = {
    falha: undefined as Falha,
    comPreco: true,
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
  const reservas = new Map<string, string>();
  const ledger = {
    reserve: vi.fn(async ({ taskId, toolUseId }: { taskId: string; toolUseId: string }) => {
      const id = `${taskId}|${toolUseId}`;
      const state = reservas.get(id);
      if (state) return { status: 'idempotent' as const, reservation: { state } };
      reservas.set(id, 'RESERVED');
      return { status: 'reserved' as const };
    }),
    settle: vi.fn(async () => ({ status: 'settled' as const })),
    release: vi.fn(async () => ({ status: 'released' as const })),
  };
  const repositorio = criarRepositorioEmMemoria();
  const seller = criarClienteDoSeller({ pergunta: 500, pagamento: 500 });
  const conta = privateKeyToAccount(generatePrivateKey());
  const comprador = criarComprador({
    vendedores,
    seller,
    guard: criarPolicyGuard(vendedores, ledger),
    pagamento: criarPagamento({
      assinador: criarAssinador(conta, repositorio),
      repositorio,
      vendedor: seller,
      rede: {
        consultar: async (_de, nonce) => ({
          usado: usados.has(nonce),
          horaDaRede: BigInt(Math.floor(Date.now() / 1000)),
        }),
        acharTransacao: async (_de, nonce) => usados.get(nonce),
      },
      ledger,
    }),
  });
  const pedido: PedidoDeVerificacao = {
    mandateId: 'm1',
    taskId: 't1',
    toolUseId: 'u1',
    cnpj: CNPJ,
    produto: 'dossie_completo',
    limites: {
      fornecedoresPermitidos: ['seller'],
      maxPorConsultaCentavos: 1_500,
      saldoCentavos: 50_000,
    },
  };
  const pagos = () => recebidos.filter((item) => item.cabecalhos['payment-signature']);
  return { comprador, pedido, estado, usados, recebidos, pagos, ledger, reservas, seller, vendedores };
};

describe('compra completa por x402 v2', () => {
  it.each([
    ['dossie_completo', 'dossie-completo', '10000', 1_403],
    ['consulta_basica', 'consulta-basica', '1000', 36],
  ] as const)('%s: oferta, 402, assinatura, relatório', async (produto, ofertaId, valor, preco) => {
    const m = await montar();
    const resultado = await m.comprador.comprar({ ...m.pedido, produto });
    expect(resultado).toMatchObject({
      status: 'concluido',
      relatorio: { cnpj: CNPJ, riskLevel: 'low' },
      registro: {
        estado: 'COMPLETED',
        offerId: ofertaId,
        precoReferenciaCentavos: preco,
        autorizacao: { value: valor },
        txHash: [...m.usados.values()][0],
      },
    });
    expect(m.usados.size).toBe(1);

    // O mesmo pedido, antes e depois do 402: só muda o cabeçalho do pagamento.
    expect(m.recebidos).toHaveLength(2);
    expect(m.recebidos[0]!.corpo).toEqual(m.recebidos[1]!.corpo);
    expect(m.recebidos[0]!.corpo).toMatchObject({ cnpj: CNPJ, ofertaId });
  });

  it('segue o PaymentPayload da especificação', async () => {
    const m = await montar();
    await m.comprador.comprar(m.pedido);
    const enviado = deB64(m.pagos()[0]!.cabecalhos['payment-signature'] as string);
    expect(enviado).toEqual({
      x402Version: 2,
      resource: { url: `${m.vendedores[0]!.origem}${CAMINHO}` },
      accepted: {
        scheme: 'exact',
        network: REDE_CAIP2,
        amount: '10000',
        asset: USDC,
        payTo: CARTEIRA,
        maxTimeoutSeconds: 300,
        extra: { name: 'USDC', version: '2' },
      },
      payload: {
        signature: expect.stringMatching(/^0x[0-9a-f]{130}$/),
        authorization: {
          from: expect.any(String),
          to: CARTEIRA,
          value: '10000',
          validAfter: expect.any(String),
          validBefore: expect.any(String),
          nonce: expect.any(String),
        },
      },
    });
  });

  it('repetir a compra devolve o mesmo relatório sem nova cobrança', async () => {
    const m = await montar();
    const primeira = await m.comprador.comprar(m.pedido);
    m.estado.falha = 'fora-do-ar';
    expect(await m.comprador.comprar(m.pedido)).toEqual(primeira);
    expect(m.usados.size).toBe(1);
  });

  it.each([
    { cnpj: '99888777000166' },
    { produto: 'consulta_basica' as const },
    { mandateId: 'm2' },
  ])('o mesmo toolUseId com %o não devolve o relatório da outra compra', async (mudanca) => {
    const m = await montar();
    await m.comprador.comprar(m.pedido);
    await expect(m.comprador.comprar({ ...m.pedido, ...mudanca })).rejects.toThrow('outra compra');
    expect(m.usados.size).toBe(1);
  });

  it('conexão cai depois de pagar: a próxima chamada traz o relatório (RF13)', async () => {
    const m = await montar();
    m.estado.falha = 'perder-resposta';
    expect((await m.comprador.comprar(m.pedido)).status).toBe('aguardando');
    m.estado.falha = undefined;
    expect((await m.comprador.comprar(m.pedido)).status).toBe('concluido');
    expect(m.usados.size).toBe(1);
    expect(m.pagos()).toHaveLength(1);
  });
});

describe('nada é assinado quando', () => {
  const semPagar = (m: Awaited<ReturnType<typeof montar>>) => {
    expect(m.pagos()).toHaveLength(0);
    expect(m.usados.size).toBe(0);
  };

  it.each([
    [{ payTo: GOLPISTA }, 'DESTINO_NAO_PERMITIDO'],
    [{ amount: '10001' }, 'COBRANCA_DIFERENTE_DA_OFERTA'],
    [{ network: 'eip155:8453' }, 'REDE_NAO_PERMITIDA'],
    [{ maxTimeoutSeconds: '300' }, 'VALIDADE_INVALIDA'],
    [{ extra: { assetTransferMethod: 'permit2' } }, 'METODO_NAO_PERMITIDO'],
  ])('o 402 muda %o', async (mudanca, motivo) => {
    const m = await montar();
    m.estado.mudarCobranca = mudanca;
    expect(await m.comprador.comprar(m.pedido)).toMatchObject({ status: 'bloqueado', motivo });
    expect(m.ledger.reserve).not.toHaveBeenCalled();
    semPagar(m);
  });

  it('o seller não informa o preço em reais', async () => {
    const m = await montar();
    m.estado.comPreco = false;
    expect(await m.comprador.comprar(m.pedido)).toMatchObject({
      status: 'sem_oferta',
      descartes: [{ motivo: 'SEM_PRECO_DE_REFERENCIA' }],
    });
    semPagar(m);
  });

  it.each<[string, Resposta]>([
    ['200 sem cobrar', { status: 200, corpo: { cnpj: CNPJ, riskLevel: 'low' } }],
    ['402 sem cabeçalho', { status: 402, corpo: {} }],
    ['cabeçalho que não é JSON', { status: 402, cabecalhos: { 'PAYMENT-REQUIRED': 'lixo' } }],
    [
      'x402 v1',
      { status: 402, cabecalhos: { 'PAYMENT-REQUIRED': b64({ x402Version: 1, accepts: [] }) } },
    ],
    ['erro 500', { status: 500 }],
    ['redirecionamento', { status: 307, cabecalhos: { location: 'http://127.0.0.1:1/' } }],
  ])('a cobrança vem como %s', async (_nome, resposta) => {
    const m = await montar();
    m.estado.substituir = () => resposta;
    expect(await m.comprador.comprar(m.pedido)).toEqual({ status: 'cobranca_indisponivel' });
    semPagar(m);
  });

  it('há uma reserva sem autorização gravada', async () => {
    const m = await montar();
    m.reservas.set('t1|u1', 'RESERVED');
    expect(await m.comprador.comprar(m.pedido)).toEqual({ status: 'em_andamento' });
    semPagar(m);
  });
});

describe('resposta ruim depois de pagar não conclui a compra', () => {
  it.each<[string, Resposta]>([
    ['sem CNPJ', { status: 200, corpo: { riskLevel: 'low' } }],
    ['sem nível de risco', { status: 200, corpo: { cnpj: CNPJ } }],
    ['risco desconhecido', { status: 200, corpo: { cnpj: CNPJ, riskLevel: 'ok' } }],
    ['de outro CNPJ', { status: 200, corpo: { cnpj: '99888777000166', riskLevel: 'low' } }],
    [
      'grande demais',
      { status: 200, corpo: { cnpj: CNPJ, riskLevel: 'low', x: 'x'.repeat(CORPO_MAXIMO_BYTES) } },
    ],
    ['ainda confirmando', { status: 202 }],
    ['conflito', { status: 409 }],
    ['erro 503', { status: 503 }],
    ['redirecionamento', { status: 307, cabecalhos: { location: 'http://127.0.0.1:1/' } }],
  ])('%s', async (_nome, resposta) => {
    const m = await montar();
    m.estado.substituir = (pago) => (pago ? resposta : undefined);
    expect((await m.comprador.comprar(m.pedido)).status).toBe('aguardando');
    expect(m.ledger.settle).not.toHaveBeenCalled();
    expect(m.ledger.release).not.toHaveBeenCalled();
  });

  it('guarda o motivo da recusa do facilitador', async () => {
    const m = await montar();
    const recibo = { success: false, errorReason: 'insufficient_funds' };
    m.estado.substituir = (pago) =>
      pago ? { status: 402, cabecalhos: { 'PAYMENT-RESPONSE': b64(recibo) } } : undefined;
    expect(await m.comprador.comprar(m.pedido)).toMatchObject({
      status: 'aguardando',
      registro: { motivo: 'RECUSADO_PELO_VENDEDOR: insufficient_funds' },
    });
  });
});
