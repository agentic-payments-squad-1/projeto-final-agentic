import { describe, expect, it, vi } from 'vitest';
import {
  criarPolicyGuard,
  TETO_USDC_ATOMICO,
  VALIDADE_MAXIMA_SEGUNDOS,
  type Exigencia,
  type Oferta,
  type PedidoDeCompra,
  type RespostaDaReserva,
  type TermosDePagamento,
} from '../src/policy-guard';
import { REDE_CAIP2, USDC } from '../src/rede';

const VENDEDOR = '0x1111111111111111111111111111111111111111';
const GOLPISTA = '0x2222222222222222222222222222222222222222';
const USDC_MAINNET = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

const termos: TermosDePagamento = {
  scheme: 'exact',
  network: REDE_CAIP2,
  asset: USDC,
  payTo: VENDEDOR,
  amount: '10000',
};

const montar = (
  mudancas: { oferta?: Partial<Oferta>; exigencias?: Exigencia[] } = {},
  resposta: RespostaDaReserva = { status: 'reserved' },
) => {
  const pedido: PedidoDeCompra = {
    mandateId: 'm1',
    taskId: 't1',
    toolUseId: 'u1',
    idempotencyKey: 'k1',
    cnpj: '11222333000181',
    oferta: {
      providerId: 'confere-seller',
      offerId: 'dossie-completo',
      url: 'https://seller.test/v1/risk-dossier',
      precoReferenciaCentavos: 1_403,
      pagamento: termos,
      ...mudancas.oferta,
    },
    exigencias: mudancas.exigencias ?? [{ ...termos, maxTimeoutSeconds: 60 }],
  };
  const reserve = vi.fn().mockResolvedValue(resposta);
  const guard = criarPolicyGuard(
    [
      {
        providerId: 'confere-seller',
        origem: 'https://seller.test',
        payTo: VENDEDOR,
        recursos: {
          consulta_basica: {
            offerId: 'consulta-basica',
            caminho: '/v1/risk-dossier',
            precoCentavos: { min: 30, max: 50 },
            maximoUsdcAtomico: 1_000n,
          },
          dossie_completo: {
            offerId: 'dossie-completo',
            caminho: '/v1/risk-dossier',
            precoCentavos: { min: 1_000, max: 1_500 },
            maximoUsdcAtomico: TETO_USDC_ATOMICO,
          },
        },
      },
    ],
    { reserve },
  );
  return { guard, pedido, reserve };
};

const cobranca = (mudancas: Partial<Exigencia>): Exigencia[] => [
  { ...termos, maxTimeoutSeconds: 60, ...mudancas },
];

describe('policy guard: compra aprovada', () => {
  it('reserva o preço da oferta e devolve a ordem conferida', async () => {
    const { guard, pedido, reserve } = montar();
    const decisao = await guard.autorizar(pedido);
    expect(decisao).toEqual({
      status: 'aprovado',
      ordem: {
        mandateId: 'm1',
        taskId: 't1',
        toolUseId: 'u1',
        idempotencyKey: 'k1',
        cnpj: '11222333000181',
        providerId: 'confere-seller',
        offerId: 'dossie-completo',
        url: 'https://seller.test/v1/risk-dossier',
        precoReferenciaCentavos: 1_403,
        network: REDE_CAIP2,
        asset: USDC,
        payTo: VENDEDOR,
        valorAtomico: 10_000n,
        validadeSegundos: 60,
        cobranca: JSON.stringify({ ...termos, maxTimeoutSeconds: 60 }),
      },
    });
    expect(reserve).toHaveBeenCalledOnce();
    expect(reserve).toHaveBeenCalledWith({
      mandateId: 'm1',
      taskId: 't1',
      toolUseId: 'u1',
      providerId: 'confere-seller',
      amountCentavos: 1_403,
    });
  });

  it('aceita valor e validade exatamente no teto', async () => {
    const amount = TETO_USDC_ATOMICO.toString();
    const { guard, pedido } = montar({
      oferta: { pagamento: { ...termos, amount } },
      exigencias: cobranca({ amount, maxTimeoutSeconds: VALIDADE_MAXIMA_SEGUNDOS }),
    });
    expect((await guard.autorizar(pedido)).status).toBe('aprovado');
  });

  it.each([1_000, 1_500])('aceita o preço no limite da faixa: %i centavos', async (preco) => {
    const { guard, pedido } = montar({ oferta: { precoReferenciaCentavos: preco } });
    expect((await guard.autorizar(pedido)).status).toBe('aprovado');
  });

  it('escolhe a cobrança igual à oferta quando o 402 traz várias', async () => {
    const { guard, pedido } = montar({
      exigencias: [
        ...cobranca({ network: 'eip155:8453' }),
        ...cobranca({ payTo: GOLPISTA }),
        ...cobranca({ maxTimeoutSeconds: 90 }),
      ],
    });
    expect(await guard.autorizar(pedido)).toMatchObject({
      status: 'aprovado',
      ordem: { payTo: VENDEDOR, validadeSegundos: 90 },
    });
  });

  it('não deixa alterar a ordem, nem mudando o pedido durante a reserva', async () => {
    const { guard, pedido, reserve } = montar();
    reserve.mockImplementation(async () => {
      pedido.oferta.pagamento = { ...termos, payTo: GOLPISTA, amount: '999999' };
      return { status: 'reserved' };
    });
    const decisao = await guard.autorizar(pedido);
    if (decisao.status !== 'aprovado') throw new Error('deveria aprovar');
    expect(decisao.ordem.payTo).toBe(VENDEDOR);
    expect(decisao.ordem.valorAtomico).toBe(10_000n);
    expect(Object.isFrozen(decisao.ordem)).toBe(true);
  });
});

describe('policy guard: bloqueia sem reservar', () => {
  it.each(['', '11.222.333/0001-81', '1122233300018', '11222333000181 OR 1=1'])(
    'CNPJ inválido: %j',
    async (cnpj) => {
      const { guard, pedido, reserve } = montar();
      expect(await guard.autorizar({ ...pedido, cnpj })).toMatchObject({ motivo: 'CNPJ_INVALIDO' });
      expect(reserve).not.toHaveBeenCalled();
    },
  );

  const pagamento = (mudancas: Partial<TermosDePagamento>) => ({ pagamento: { ...termos, ...mudancas } });

  it.each<[string, Partial<Oferta>, string]>([
    ['fornecedor desconhecido', { providerId: 'outro' }, 'FORNECEDOR_NAO_CADASTRADO'],
    ['outro site', { url: 'https://seller.test.golpe.test/v1' }, 'ORIGEM_NAO_PERMITIDA'],
    ['site disfarçado no usuário da URL', { url: 'https://seller.test@golpe.test/' }, 'ORIGEM_NAO_PERMITIDA'],
    ['http no lugar de https', { url: 'http://seller.test/v1' }, 'ORIGEM_NAO_PERMITIDA'],
    ['URL inválida', { url: 'v1/risk-dossier' }, 'ORIGEM_NAO_PERMITIDA'],
    ['produto inventado', { offerId: 'inventada' }, 'OFERTA_NAO_CADASTRADA'],
    ['outro caminho', { url: 'https://seller.test/outro' }, 'OFERTA_NAO_CADASTRADA'],
    [
      'parâmetro a mais no endereço',
      { url: 'https://seller.test/v1/risk-dossier?x=1' },
      'OFERTA_NAO_CADASTRADA',
    ],
    [
      '1 centavo cobrando 1 USDC',
      { precoReferenciaCentavos: 1, ...pagamento({ amount: '1000000' }) },
      'PRECO_FORA_DO_CADASTRO',
    ],
    ['preço abaixo da faixa', { precoReferenciaCentavos: 999 }, 'PRECO_FORA_DO_CADASTRO'],
    ['preço acima da faixa', { precoReferenciaCentavos: 1_501 }, 'PRECO_FORA_DO_CADASTRO'],
    [
      'básica com preço de completo',
      { offerId: 'consulta-basica', ...pagamento({ amount: '1000' }) },
      'PRECO_FORA_DO_CADASTRO',
    ],
    [
      'básica cobrando USDC demais',
      {
        offerId: 'consulta-basica',
        precoReferenciaCentavos: 36,
        ...pagamento({ amount: '1001' }),
      },
      'PRECO_FORA_DO_CADASTRO',
    ],
    ['preço zero', { precoReferenciaCentavos: 0 }, 'VALOR_INVALIDO'],
    ['preço negativo', { precoReferenciaCentavos: -1 }, 'VALOR_INVALIDO'],
    ['preço quebrado', { precoReferenciaCentavos: 14.03 }, 'VALOR_INVALIDO'],
    ['preço NaN', { precoReferenciaCentavos: Number.NaN }, 'VALOR_INVALIDO'],
  ])('oferta com %s', async (_nome, oferta, motivo) => {
    const { guard, pedido, reserve } = montar({ oferta });
    expect(await guard.autorizar(pedido)).toMatchObject({ status: 'bloqueado', motivo });
    expect(reserve).not.toHaveBeenCalled();
  });

  const termosRuins: [string, Partial<TermosDePagamento>, string][] = [
    ['outro esquema', { scheme: 'upto' }, 'ESQUEMA_NAO_PERMITIDO'],
    ['rede principal', { network: 'eip155:8453' }, 'REDE_NAO_PERMITIDA'],
    ['USDC de verdade', { asset: USDC_MAINNET }, 'ATIVO_NAO_PERMITIDO'],
    ['carteira trocada', { payTo: GOLPISTA }, 'DESTINO_NAO_PERMITIDO'],
    ['carteira inválida', { payTo: '0x123' }, 'DESTINO_NAO_PERMITIDO'],
    ['valor zero', { amount: '0' }, 'VALOR_INVALIDO'],
    ['valor negativo', { amount: '-1' }, 'VALOR_INVALIDO'],
    ['valor decimal', { amount: '0.01' }, 'VALOR_INVALIDO'],
    ['valor hexadecimal', { amount: '0x10' }, 'VALOR_INVALIDO'],
    ['valor numérico em vez de texto', { amount: 10_000 as never }, 'VALOR_INVALIDO'],
    ['valor acima do teto', { amount: (TETO_USDC_ATOMICO + 1n).toString() }, 'ACIMA_DO_TETO_NA_REDE'],
  ];

  it.each(termosRuins)('oferta com %s', async (_nome, mudanca, motivo) => {
    const { guard, pedido, reserve } = montar({ oferta: pagamento(mudanca) });
    expect(await guard.autorizar(pedido)).toMatchObject({ status: 'bloqueado', motivo });
    expect(reserve).not.toHaveBeenCalled();
  });

  it.each(termosRuins)('402 com %s, mesmo com a oferta certa', async (_nome, mudanca, motivo) => {
    const { guard, pedido, reserve } = montar({ exigencias: cobranca(mudanca) });
    expect(await guard.autorizar(pedido)).toMatchObject({ status: 'bloqueado', motivo });
    expect(reserve).not.toHaveBeenCalled();
  });

  it.each<[string, Exigencia[], string]>([
    ['cobrando mais que a oferta', cobranca({ amount: '10001' }), 'COBRANCA_DIFERENTE_DA_OFERTA'],
    ['cobrando menos que a oferta', cobranca({ amount: '9999' }), 'COBRANCA_DIFERENTE_DA_OFERTA'],
    ['sem nenhuma cobrança', [], 'COBRANCA_DIFERENTE_DA_OFERTA'],
    [
      'por permit2',
      cobranca({ extra: { assetTransferMethod: 'permit2' } }),
      'METODO_NAO_PERMITIDO',
    ],
    [
      'cobrando antes da entrega',
      cobranca({ extra: { paymentFlow: 'upfront' } }),
      'METODO_NAO_PERMITIDO',
    ],
    ['validade zero', cobranca({ maxTimeoutSeconds: 0 }), 'VALIDADE_INVALIDA'],
    ['validade ausente', cobranca({ maxTimeoutSeconds: undefined as never }), 'VALIDADE_INVALIDA'],
    [
      'validade longa demais',
      cobranca({ maxTimeoutSeconds: VALIDADE_MAXIMA_SEGUNDOS + 1 }),
      'VALIDADE_INVALIDA',
    ],
  ])('402 %s', async (_nome, exigencias, motivo) => {
    const { guard, pedido, reserve } = montar({ exigencias });
    expect(await guard.autorizar(pedido)).toMatchObject({ status: 'bloqueado', motivo });
    expect(reserve).not.toHaveBeenCalled();
  });
});

describe('policy guard: resposta do ledger', () => {
  it('repassa o bloqueio do mandato sem gerar ordem', async () => {
    const { guard, pedido } = montar(
      {},
      { status: 'blocked', reason: 'MANDATE_REVOKED', message: 'Mandato revogado.' },
    );
    expect(await guard.autorizar(pedido)).toEqual({
      status: 'bloqueado',
      motivo: 'MANDATE_REVOKED',
      mensagem: 'Mandato revogado.',
    });
  });

  it.each(['RESERVED', 'SETTLED'])('não gera segunda ordem se já está %s (RN08)', async (state) => {
    const { guard, pedido } = montar({}, { status: 'idempotent', reservation: { state } });
    expect(await guard.autorizar(pedido)).toEqual({ status: 'ja_reservado', estado: state });
  });

  it('não aprova se o ledger falhar ou responder algo desconhecido', async () => {
    const { guard, pedido, reserve } = montar();
    reserve.mockRejectedValueOnce(new Error('fora do ar'));
    await expect(guard.autorizar(pedido)).rejects.toThrow('fora do ar');
    reserve.mockResolvedValueOnce({ status: 'talvez' });
    await expect(guard.autorizar(pedido)).rejects.toThrow('desconhecida');
  });
});
