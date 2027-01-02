import { keccak256, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it, vi } from 'vitest';
import {
  criarAssinador,
  criarRepositorioEmMemoria,
  type AutorizacaoAssinada,
} from '../src/autorizacao';
import type { LeitorDeNonce } from '../src/nonce';
import {
  criarPagamento,
  ESPERA_APOS_VENCER_SEGUNDOS,
  type ClienteDoVendedor,
  type RespostaDoVendedor,
} from '../src/pagamento';
import type { OrdemDePagamento } from '../src/policy-guard';
import { REDE_CAIP2, USDC } from '../src/rede';

const CNPJ = '11222333000181';
const chave = { taskId: 't1', toolUseId: 'u1' };
const INICIO = Date.parse('2026-12-31T15:00:00Z') / 1000;
const VALIDADE = 60;

const ordem = {
  ...chave,
  mandateId: 'm1',
  idempotencyKey: 'k1',
  cobranca: '{}',
  cnpj: CNPJ,
  providerId: 'seller',
  offerId: 'dossie-completo',
  url: 'https://seller.test/v1/risk-dossier',
  precoReferenciaCentavos: 1_403,
  network: REDE_CAIP2,
  asset: USDC,
  payTo: '0x1111111111111111111111111111111111111111',
  valorAtomico: 10_000n,
  validadeSegundos: VALIDADE,
} as unknown as OrdemDePagamento;

/** Vendedor, rede e ledger de mentira, mas com as mesmas regras: um nonce só é cobrado uma vez. */
const montarMundo = () => {
  const mundo = { hora: INICIO, vendedorNoAr: true, redeNoAr: true, cobrancas: 0 };
  const usados = new Map<Hex, Hex>();
  const relatorios = new Map<string, { cnpj: string; risco: string }>();
  let reserva = 'RESERVED';

  const cobrar = ({ autorizacao: a }: AutorizacaoAssinada): boolean => {
    if (usados.has(a.nonce) || mundo.hora >= Number(a.validBefore)) return false;
    usados.set(a.nonce, keccak256(a.nonce));
    mundo.cobrancas += 1;
    return true;
  };
  const entregar = (registro: AutorizacaoAssinada): RespostaDoVendedor => {
    const relatorio = relatorios.get(registro.idempotencyKey);
    return relatorio
      ? { status: 'entregue', relatorio, txHash: usados.get(registro.autorizacao.nonce) }
      : { status: 'nao_pago' };
  };
  const exigirNoAr = () => {
    if (!mundo.vendedorNoAr) throw new Error('fora do ar');
  };

  const vendedor = {
    consultar: vi.fn<[AutorizacaoAssinada], Promise<RespostaDoVendedor>>(async (registro) => {
      exigirNoAr();
      return entregar(registro);
    }),
    enviar: vi.fn<[AutorizacaoAssinada], Promise<RespostaDoVendedor>>(async (registro) => {
      exigirNoAr();
      if (cobrar(registro)) {
        relatorios.set(registro.idempotencyKey, { cnpj: registro.cnpj, risco: 'baixo' });
      }
      return entregar(registro);
    }),
  } satisfies ClienteDoVendedor;

  const rede = {
    consultar: vi.fn(async (_pagador: Hex, nonce: Hex) => {
      if (!mundo.redeNoAr) throw new Error('rede fora do ar');
      return { usado: usados.has(nonce), horaDaRede: BigInt(mundo.hora) };
    }),
    acharTransacao: vi.fn(async (_pagador: Hex, nonce: Hex) => {
      if (!mundo.redeNoAr) throw new Error('rede fora do ar');
      return usados.get(nonce);
    }),
  } satisfies LeitorDeNonce;

  const ledger = {
    settle: vi.fn(async () => {
      if (reserva === 'RELEASED') {
        return { status: 'blocked' as const, reason: 'RESERVATION_RELEASED', message: '' };
      }
      reserva = 'SETTLED';
      return { status: 'settled' as const };
    }),
    release: vi.fn(async () => {
      if (reserva === 'SETTLED') {
        return { status: 'blocked' as const, reason: 'RESERVATION_ALREADY_SETTLED', message: '' };
      }
      reserva = 'RELEASED';
      return { status: 'released' as const };
    }),
  };

  const conta = privateKeyToAccount(generatePrivateKey());
  const signTypedData = vi.fn(conta.signTypedData);
  const repositorio = criarRepositorioEmMemoria();
  const assinador = criarAssinador(
    { address: conta.address, signTypedData } as unknown as typeof conta,
    repositorio,
    () => new Date(mundo.hora * 1000),
  );
  return {
    mundo,
    vendedor,
    rede,
    ledger,
    repositorio,
    assinador,
    signTypedData,
    cobrar,
    relatorios,
    reserva: () => reserva,
    gravado: () => repositorio.buscar(chave.taskId, chave.toolUseId),
    pagamento: criarPagamento({ assinador, repositorio, vendedor, rede, ledger }),
  };
};

/** O vendedor cobra e gera o relatório, mas a resposta se perde no caminho. */
const perderResposta = (m: ReturnType<typeof montarMundo>) =>
  m.vendedor.enviar.mockImplementationOnce(async (registro) => {
    m.cobrar(registro);
    m.relatorios.set(registro.idempotencyKey, { cnpj: registro.cnpj, risco: 'baixo' });
    throw new Error('conexão caiu');
  });

describe('pagamento sem falhas', () => {
  it('paga uma vez, confirma o gasto e guarda relatório e txHash', async () => {
    const m = montarMundo();
    const resultado = await m.pagamento.pagar(ordem);
    expect(resultado).toMatchObject({
      status: 'concluido',
      relatorio: { cnpj: CNPJ, risco: 'baixo' },
      registro: { estado: 'COMPLETED' },
    });
    const gravado = await m.gravado();
    expect(gravado?.txHash).toBe(keccak256(gravado!.autorizacao.nonce));
    expect(m.mundo.cobrancas).toBe(1);
    expect(m.reserva()).toBe('SETTLED');
  });

  it('grava PAYMENT_SENT antes de mandar', async () => {
    const m = montarMundo();
    m.vendedor.enviar.mockImplementationOnce(async () => {
      expect((await m.gravado())?.estado).toBe('PAYMENT_SENT');
      return { status: 'pendente' };
    });
    await m.pagamento.pagar(ordem);
    expect(m.vendedor.enviar).toHaveBeenCalledOnce();
  });

  it('não manda nada se não conseguir gravar', async () => {
    const m = montarMundo();
    m.repositorio.atualizar = async () => {
      throw new Error('banco fora do ar');
    };
    await expect(m.pagamento.pagar(ordem)).rejects.toThrow('banco fora do ar');
    expect(m.vendedor.enviar).not.toHaveBeenCalled();
  });

  it('pedir de novo depois de concluído devolve o mesmo relatório sem chamar ninguém', async () => {
    const m = montarMundo();
    const primeiro = await m.pagamento.pagar(ordem);
    m.mundo.vendedorNoAr = false;
    m.mundo.redeNoAr = false;
    expect(await m.pagamento.pagar(ordem)).toEqual(primeiro);
    expect(await m.pagamento.recuperar(chave)).toEqual(primeiro);
    expect(m.mundo.cobrancas).toBe(1);
  });
});

describe('recuperação (RF13, RN08)', () => {
  it('resposta perdida: recupera pelo vendedor sem segunda cobrança', async () => {
    const m = montarMundo();
    perderResposta(m);
    expect((await m.pagamento.pagar(ordem)).status).toBe('aguardando');
    expect((await m.gravado())?.estado).toBe('FAILED_RECOVERABLE');

    expect(await m.pagamento.recuperar(chave)).toMatchObject({
      status: 'concluido',
      relatorio: { cnpj: CNPJ },
    });
    expect(m.mundo.cobrancas).toBe(1);
    expect(m.vendedor.enviar).toHaveBeenCalledOnce();
    expect(m.signTypedData).toHaveBeenCalledOnce();
  });

  it('nonce usado e vendedor fora do ar: registra o gasto e entrega o relatório depois', async () => {
    const m = montarMundo();
    perderResposta(m);
    await m.pagamento.pagar(ordem);
    m.mundo.vendedorNoAr = false;
    m.mundo.hora += 3_600;

    const pago = await m.pagamento.recuperar(chave);
    expect(pago).toMatchObject({
      status: 'pago_sem_relatorio',
      registro: { pago: true, estado: 'FAILED_RECOVERABLE', txHash: expect.any(String) },
    });
    expect(m.reserva()).toBe('SETTLED');
    expect((await m.pagamento.recuperar(chave)).status).toBe('pago_sem_relatorio');

    m.mundo.vendedorNoAr = true;
    expect((await m.pagamento.recuperar(chave)).status).toBe('concluido');
    expect(m.mundo.cobrancas).toBe(1);
    expect(m.ledger.release).not.toHaveBeenCalled();
  });

  it('nonce livre e válido: reenvia a mesma autorização, sem assinar outra', async () => {
    const m = montarMundo();
    m.mundo.vendedorNoAr = false;
    expect((await m.pagamento.pagar(ordem)).status).toBe('aguardando');
    const antes = await m.gravado();

    m.mundo.vendedorNoAr = true;
    expect((await m.pagamento.recuperar(chave)).status).toBe('concluido');
    const [primeiro, segundo] = m.vendedor.enviar.mock.calls;
    expect(segundo![0].assinatura).toBe(primeiro![0].assinatura);
    expect(segundo![0].idempotencyKey).toBe(antes?.idempotencyKey);
    expect(m.signTypedData).toHaveBeenCalledOnce();
    expect(m.mundo.cobrancas).toBe(1);
  });

  it('queda entre assinar e enviar: a recuperação envia a autorização gravada', async () => {
    const m = montarMundo();
    await m.assinador.assinar(ordem);
    expect((await m.pagamento.recuperar(chave)).status).toBe('concluido');
    expect(m.signTypedData).toHaveBeenCalledOnce();
  });

  it('nonce livre e vencido: libera a reserva e encerra', async () => {
    const m = montarMundo();
    m.mundo.vendedorNoAr = false;
    await m.pagamento.pagar(ordem);
    m.mundo.hora = INICIO + VALIDADE + Number(ESPERA_APOS_VENCER_SEGUNDOS);

    expect(await m.pagamento.recuperar(chave)).toMatchObject({
      status: 'vencido',
      registro: { estado: 'BLOCKED', motivo: 'AUTORIZACAO_VENCIDA' },
    });
    expect(m.reserva()).toBe('RELEASED');
    expect(m.vendedor.enviar).toHaveBeenCalledOnce();

    // Repetir a mesma chave não paga. Uma nova tentativa usa outro toolUseId.
    m.mundo.vendedorNoAr = true;
    expect((await m.pagamento.pagar(ordem)).status).toBe('vencido');
    expect(m.ledger.release).toHaveBeenCalledOnce();
    expect(m.mundo.cobrancas).toBe(0);
  });

  it.each([0, Number(ESPERA_APOS_VENCER_SEGUNDOS) - 1])(
    'venceu há %i s: nem reenvia nem libera ainda',
    async (segundos) => {
      const m = montarMundo();
      m.mundo.vendedorNoAr = false;
      await m.pagamento.pagar(ordem);
      m.mundo.hora = INICIO + VALIDADE + segundos;
      expect(await m.pagamento.recuperar(chave)).toMatchObject({
        status: 'aguardando',
        registro: { motivo: 'AGUARDANDO_VENCIMENTO' },
      });
      expect(m.vendedor.enviar).toHaveBeenCalledOnce();
      expect(m.ledger.release).not.toHaveBeenCalled();
    },
  );

  it('sem vendedor e sem rede: não conclui nada e mantém a reserva', async () => {
    const m = montarMundo();
    m.mundo.vendedorNoAr = false;
    await m.pagamento.pagar(ordem);
    m.mundo.redeNoAr = false;
    m.mundo.hora += 3_600;
    expect(await m.pagamento.recuperar(chave)).toMatchObject({
      status: 'aguardando',
      registro: { motivo: 'REDE_INDISPONIVEL' },
    });
    expect(m.reserva()).toBe('RESERVED');
  });

  it('pedido que não existe', async () => {
    expect(await montarMundo().pagamento.recuperar(chave)).toEqual({ status: 'nao_encontrado' });
  });
});

describe('respostas ruins do vendedor', () => {
  it('recusa não libera a reserva, porque a assinatura ainda vale', async () => {
    const m = montarMundo();
    m.vendedor.enviar.mockResolvedValueOnce({ status: 'recusado', motivo: 'sem saldo' });
    expect(await m.pagamento.pagar(ordem)).toMatchObject({
      status: 'aguardando',
      registro: { motivo: 'RECUSADO_PELO_VENDEDOR: sem saldo' },
    });
    expect(m.reserva()).toBe('RESERVED');
  });

  it('diz que não recebeu, mas cobrou: vale o que está na rede', async () => {
    const m = montarMundo();
    m.vendedor.enviar.mockImplementationOnce(async (registro) => {
      m.cobrar(registro);
      return { status: 'nao_pago' };
    });
    await m.pagamento.pagar(ordem);
    expect((await m.pagamento.recuperar(chave)).status).toBe('pago_sem_relatorio');
    expect(m.reserva()).toBe('SETTLED');
    expect(m.vendedor.enviar).toHaveBeenCalledOnce();
  });

  it('confirmação pendente: espera sem reenviar', async () => {
    const m = montarMundo();
    m.vendedor.enviar.mockResolvedValueOnce({ status: 'pendente' });
    m.vendedor.consultar.mockResolvedValueOnce({ status: 'pendente' });
    await m.pagamento.pagar(ordem);
    expect((await m.pagamento.recuperar(chave)).status).toBe('aguardando');
    expect(m.vendedor.enviar).toHaveBeenCalledOnce();
  });

  it('não aceita relatório de outro CNPJ', async () => {
    const m = montarMundo();
    const errado: RespostaDoVendedor = {
      status: 'entregue',
      relatorio: { cnpj: '99888777000166' },
    };
    m.vendedor.enviar.mockImplementationOnce(async (registro) => {
      m.cobrar(registro);
      return errado;
    });
    m.vendedor.consultar.mockResolvedValueOnce(errado);
    expect(await m.pagamento.pagar(ordem)).toMatchObject({
      status: 'aguardando',
      registro: { motivo: 'RELATORIO_DE_OUTRO_CNPJ' },
    });
    expect((await m.pagamento.recuperar(chave)).status).toBe('pago_sem_relatorio');
  });

  it('ignora txHash inválido informado por ele', async () => {
    const m = montarMundo();
    m.rede.acharTransacao.mockResolvedValueOnce(undefined);
    m.vendedor.enviar.mockResolvedValueOnce({
      status: 'entregue',
      relatorio: { cnpj: CNPJ },
      txHash: 'javascript:alert(1)',
    });
    const resultado = await m.pagamento.pagar(ordem);
    expect(resultado.status).toBe('concluido');
    expect((await m.gravado())?.txHash).toBeUndefined();
  });
});

describe('ledger e concorrência', () => {
  it('se o ledger falhar, não conclui; a recuperação termina depois', async () => {
    const m = montarMundo();
    m.ledger.settle.mockRejectedValueOnce(new Error('ledger fora do ar'));
    await expect(m.pagamento.pagar(ordem)).rejects.toThrow('ledger fora do ar');
    expect((await m.gravado())?.estado).toBe('PAYMENT_SENT');
    expect((await m.pagamento.recuperar(chave)).status).toBe('concluido');
    expect(m.mundo.cobrancas).toBe(1);
  });

  it('vários pedidos ao mesmo tempo cobram uma vez só', async () => {
    const m = montarMundo();
    await Promise.all([1, 2, 3, 4, 5].map(() => m.pagamento.pagar(ordem)));
    expect((await m.pagamento.recuperar(chave)).status).toBe('concluido');
    expect(m.mundo.cobrancas).toBe(1);
    expect(m.reserva()).toBe('SETTLED');
  });

  it('uma recuperação atrasada não desfaz um pedido concluído', async () => {
    const m = montarMundo();
    perderResposta(m);
    await m.pagamento.pagar(ordem);
    m.vendedor.consultar.mockImplementationOnce(async () => {
      // Enquanto esta espera, outra execução conclui.
      expect((await m.pagamento.recuperar(chave)).status).toBe('concluido');
      throw new Error('tempo esgotado');
    });
    expect((await m.pagamento.recuperar(chave)).status).toBe('concluido');
    expect((await m.gravado())?.estado).toBe('COMPLETED');
  });
});
