import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { criarRepositorioEmMemoria, type RepositorioDeAutorizacoes } from '../src/autorizacao';
import {
  criarVerificacaoPaga,
  VALIDADE_DO_RELATORIO_MS,
  type BuyerCore,
  type Ocorrencia,
  type PedidoDaTriagem,
} from '../src/verificacao-paga';
import { abrirSellerFalso, CNPJ, deB64, fecharSellers } from './seller-falso';

afterEach(fecharSellers);

const DEPOIS_DE_VENCER = 300 + 61;

/** Ledger falso com a regra que importa aqui: uma reserva por tarefa, que pode ser liberada. */
const montar = async () => {
  const falso = await abrirSellerFalso();
  const reservas = new Map<string, string>();
  const mandatos = [
    { id: 'velho', status: 'REVOKED', allowedProviders: ['seller'], maxPerQueryCentavos: 1_500 },
    { id: 'm1', status: 'ACTIVE', allowedProviders: ['seller'], maxPerQueryCentavos: 1_500 },
  ];
  const id = (ctx: { companyId: string }, chave: { taskId: string; toolUseId: string }) =>
    `${ctx.companyId}|${chave.taskId}|${chave.toolUseId}`;
  const ledgerService = {
    getUsage: vi.fn<Parameters<BuyerCore['ledgerService']['getUsage']>, Promise<{ remainingCentavos: number }>>(
      async () => ({ remainingCentavos: 50_000 }),
    ),
    reserve: vi.fn<
      Parameters<BuyerCore['ledgerService']['reserve']>,
      ReturnType<BuyerCore['ledgerService']['reserve']>
    >(async (ctx, pedido) => {
      const state = reservas.get(id(ctx, pedido));
      if (state) return { status: 'idempotent', reservation: { state } };
      reservas.set(id(ctx, pedido), 'RESERVED');
      return { status: 'reserved' };
    }),
    settle: vi.fn<
      Parameters<BuyerCore['ledgerService']['settle']>,
      ReturnType<BuyerCore['ledgerService']['settle']>
    >(async (ctx, chave) => {
      reservas.set(id(ctx, chave), 'SETTLED');
      return { status: 'settled' };
    }),
    release: vi.fn<
      Parameters<BuyerCore['ledgerService']['release']>,
      ReturnType<BuyerCore['ledgerService']['release']>
    >(async (ctx, chave) => {
      reservas.set(id(ctx, chave), 'RELEASED');
      return { status: 'released' };
    }),
  };
  const buyer: BuyerCore = { mandateService: { list: async () => mandatos }, ledgerService };

  const repositorios = new Map<string, RepositorioDeAutorizacoes>();
  const ocorrencias: Ocorrencia[] = [];
  const relogio = { adiantarMs: 0 };
  const conta = privateKeyToAccount(generatePrivateKey());
  const { verify } = criarVerificacaoPaga({
    buyer,
    vendedores: falso.vendedores,
    conta,
    seller: falso.seller,
    rede: falso.rede,
    repositorioDa: (companyId) => {
      const repositorio = repositorios.get(companyId) ?? criarRepositorioEmMemoria();
      repositorios.set(companyId, repositorio);
      return repositorio;
    },
    registrar: (ocorrencia) => ocorrencias.push(ocorrencia),
    agora: () => new Date(Date.now() + relogio.adiantarMs),
  });
  const pedido: PedidoDaTriagem = { tenantId: 'empresa-a', cnpj: CNPJ, queryType: 'full' };
  return { ...falso, verify, pedido, mandatos, ledgerService, reservas, ocorrencias, relogio };
};

describe('verificação paga para a triagem', () => {
  it.each([
    ['full', 1_403, '10000'],
    ['basic', 36, '1000'],
  ] as const)('%s compra o produto certo e informa o custo', async (queryType, custo, valor) => {
    const m = await montar();
    expect(await m.verify({ ...m.pedido, queryType })).toEqual({
      dossier: {
        cnpj: CNPJ,
        riskLevel: 'low',
        summary: 'Nada consta',
        checkedAt: expect.stringMatching(/^\d{4}-.*Z$/),
      },
      costCentavos: custo,
    });
    expect(m.usados.size).toBe(1);
    expect(m.ledgerService.reserve).toHaveBeenCalledWith(
      { companyId: 'empresa-a', actorId: 'x402-client' },
      expect.objectContaining({ mandateId: 'm1', amountCentavos: custo }),
    );
    expect(m.ledgerService.settle).toHaveBeenCalledOnce();
    expect(m.ocorrencias).toEqual([]);
    const { accepted } = deB64(m.pagos()[0]!.cabecalhos['payment-signature'] as string);
    expect(accepted.amount).toBe(valor);
  });

  it('sem o cache da triagem, reaproveita o relatório pago, com custo zero', async () => {
    const m = await montar();
    const primeiro = await m.verify(m.pedido);
    expect(await m.verify(m.pedido)).toEqual({ ...primeiro, costCentavos: 0 });
    expect(m.usados.size).toBe(1);
  });

  it('depois de 30 dias, compra de novo', async () => {
    const m = await montar();
    await m.verify(m.pedido);
    m.relogio.adiantarMs = VALIDADE_DO_RELATORIO_MS - 60_000;
    expect((await m.verify(m.pedido))?.costCentavos).toBe(0);
    m.relogio.adiantarMs = VALIDADE_DO_RELATORIO_MS;
    expect((await m.verify(m.pedido))?.costCentavos).toBe(1_403);
    expect(m.usados.size).toBe(2);
  });

  it('o dossiê completo recente também serve para a consulta básica, com custo zero', async () => {
    const m = await montar();
    const completo = await m.verify(m.pedido);
    const basica = { ...m.pedido, queryType: 'basic' } as const;
    expect(await m.verify(basica)).toEqual({ ...completo, costCentavos: 0 });
    expect(m.usados.size).toBe(1);
    expect(m.ledgerService.reserve).toHaveBeenCalledOnce();

    expect((await m.verify({ ...basica, tenantId: 'empresa-b' }))?.costCentavos).toBe(36);
    m.relogio.adiantarMs = VALIDADE_DO_RELATORIO_MS;
    expect((await m.verify(basica))?.costCentavos).toBe(36);
  });

  it('a consulta básica não serve para o dossiê completo, que passa a valer no lugar dela', async () => {
    const m = await montar();
    const basica = { ...m.pedido, queryType: 'basic' } as const;
    await m.verify(basica);
    m.estado.substituir = (pago) =>
      pago ? { status: 200, corpo: { cnpj: CNPJ, riskLevel: 'high' } } : undefined;
    const completo = await m.verify(m.pedido);
    expect(completo).toMatchObject({ dossier: { riskLevel: 'high' }, costCentavos: 1_403 });
    expect(await m.verify(basica)).toEqual({ ...completo, costCentavos: 0 });
  });

  it('termina a consulta básica já começada antes de usar o dossiê completo', async () => {
    const m = await montar();
    const basica = { ...m.pedido, queryType: 'basic' } as const;
    m.estado.falha = 'perder-resposta';
    await m.verify(basica);
    m.estado.falha = undefined;
    await m.verify(m.pedido);
    expect((await m.verify(basica))?.costCentavos).toBe(36);
    expect([...m.reservas.values()]).toEqual(['SETTLED', 'SETTLED']);
    expect(m.usados.size).toBe(2);
  });

  it('análises ao mesmo tempo, em processos diferentes, pagam uma vez só', async () => {
    const m = await montar();
    await Promise.allSettled([1, 2, 3, 4, 5].map(() => m.verify(m.pedido)));
    expect(m.usados.size).toBe(1);
    expect((await m.verify(m.pedido))?.dossier.riskLevel).toBe('low');
    expect(m.usados.size).toBe(1);
  });

  it('cada empresa paga a própria consulta', async () => {
    const m = await montar();
    await m.verify(m.pedido);
    await m.verify({ ...m.pedido, tenantId: 'empresa-b' });
    expect(m.usados.size).toBe(2);
  });
});

describe('pagamento sem resposta', () => {
  it('a análise seguinte traz o relatório, com o custo, sem pagar de novo', async () => {
    const m = await montar();
    m.estado.falha = 'perder-resposta';
    expect(await m.verify(m.pedido)).toBeNull();
    expect(m.ocorrencias).toMatchObject([
      { tenantId: 'empresa-a', situacao: 'aguardando', detalhe: 'VENDEDOR_INDISPONIVEL' },
    ]);
    m.estado.falha = undefined;
    expect((await m.verify(m.pedido))?.costCentavos).toBe(1_403);
    expect(m.usados.size).toBe(1);
  });

  it('avisa que foi pago quando a rede confirma e o vendedor some', async () => {
    const m = await montar();
    m.estado.falha = 'perder-resposta';
    await m.verify(m.pedido);
    m.estado.falha = 'fora-do-ar';
    expect(await m.verify(m.pedido)).toBeNull();
    expect(m.ocorrencias.at(-1)).toMatchObject({
      situacao: 'pago_sem_relatorio',
      detalhe: 'PAGO_SEM_RELATORIO',
    });
    expect(m.ledgerService.settle).toHaveBeenCalledOnce();
  });

  it('recupera mesmo que o mandato tenha sido revogado', async () => {
    const m = await montar();
    m.estado.falha = 'perder-resposta';
    await m.verify(m.pedido);
    m.estado.falha = undefined;
    m.mandatos.splice(0);
    expect((await m.verify(m.pedido))?.dossier.cnpj).toBe(CNPJ);
  });

  it('se venceu sem cobrança, libera a reserva e faz outra compra', async () => {
    const m = await montar();
    m.estado.substituir = (pago) => (pago ? { status: 503 } : undefined);
    expect(await m.verify(m.pedido)).toBeNull();
    m.estado.substituir = undefined;
    m.estado.adiantarSegundos = DEPOIS_DE_VENCER;
    expect((await m.verify(m.pedido))?.costCentavos).toBe(1_403);
    expect(m.usados.size).toBe(1);
    expect([...m.reservas.values()]).toEqual(['RELEASED', 'SETTLED']);
  });
});

describe('sem compra, o motivo fica registrado', () => {
  it('sem mandato ativo, nem consulta o vendedor', async () => {
    const m = await montar();
    m.mandatos.pop();
    expect(await m.verify(m.pedido)).toBeNull();
    expect(m.ocorrencias).toMatchObject([{ situacao: 'sem_mandato' }]);
    expect(m.recebidos).toEqual([]);
  });

  it('sem saldo no mês', async () => {
    const m = await montar();
    m.ledgerService.getUsage.mockResolvedValue({ remainingCentavos: 1_402 });
    expect(await m.verify(m.pedido)).toBeNull();
    expect(m.ocorrencias).toMatchObject([
      { situacao: 'sem_oferta', detalhe: 'seller: ACIMA_DO_SALDO' },
    ]);
  });

  it('bloqueio do ledger', async () => {
    const m = await montar();
    m.ledgerService.reserve.mockResolvedValue({
      status: 'blocked',
      reason: 'MANDATE_EXPIRED',
      message: 'Mandato vencido.',
    });
    expect(await m.verify(m.pedido)).toBeNull();
    expect(m.ocorrencias).toMatchObject([{ situacao: 'bloqueado', detalhe: 'MANDATE_EXPIRED' }]);
    expect(m.usados.size).toBe(0);
  });

  it('reserva sem autorização: só volta a comprar depois de liberada no ledger', async () => {
    const m = await montar();
    const chave = `empresa-a|verificacao-${CNPJ}|dossie_completo-1`;
    m.reservas.set(chave, 'RESERVED');
    expect(await m.verify(m.pedido)).toBeNull();
    expect(m.ocorrencias).toMatchObject([{ situacao: 'em_andamento' }]);
    m.reservas.delete(chave);
    expect((await m.verify(m.pedido))?.costCentavos).toBe(1_403);
  });

  it('erro do ledger sobe, para nada ser pago sem controle', async () => {
    const m = await montar();
    m.ledgerService.reserve.mockRejectedValue(new Error('banco fora do ar'));
    await expect(m.verify(m.pedido)).rejects.toThrow('banco fora do ar');
    expect(m.ocorrencias).toMatchObject([{ situacao: 'erro', detalhe: 'banco fora do ar' }]);
    expect(m.usados.size).toBe(0);
  });
});
