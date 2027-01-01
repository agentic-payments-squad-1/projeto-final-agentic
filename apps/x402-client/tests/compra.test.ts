import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { criarAssinador, criarRepositorioEmMemoria } from '../src/autorizacao';
import { criarComprador, type PedidoDeVerificacao } from '../src/compra';
import { CORPO_MAXIMO_BYTES } from '../src/http';
import { criarPagamento } from '../src/pagamento';
import { criarPolicyGuard } from '../src/policy-guard';
import { REDE_CAIP2, USDC } from '../src/rede';
import {
  abrirSellerFalso,
  b64,
  CAMINHO,
  CARTEIRA,
  CNPJ,
  deB64,
  fecharSellers,
  GOLPISTA,
  type Resposta,
} from './seller-falso';

afterEach(fecharSellers);

const montar = async () => {
  const falso = await abrirSellerFalso();
  const { vendedores, seller, rede } = falso;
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
  const conta = privateKeyToAccount(generatePrivateKey());
  const comprador = criarComprador({
    vendedores,
    seller,
    guard: criarPolicyGuard(vendedores, ledger),
    pagamento: criarPagamento({
      assinador: criarAssinador(conta, repositorio),
      repositorio,
      vendedor: seller,
      rede,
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
  return { ...falso, comprador, pedido, ledger, reservas };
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
