import { describe, expect, it, vi } from 'vitest';
import { criarLeitorDeNonce, linkDaTransacao } from '../src/nonce';
import type { ClienteRede } from '../src/rede';

const PAGADOR = '0x1111111111111111111111111111111111111111';
const NONCE = `0x${'ab'.repeat(32)}` as const;
const HASH = `0x${'cd'.repeat(32)}` as const;
const ATUAL = { number: 100_000n, timestamp: 2_000_000n };

type Busca = { fromBlock: bigint; toBlock: bigint };

/** Rede de mentira: `porSegundo` blocos a cada segundo, todos com a hora em segundos inteiros. */
const montar = (horaDoEvento?: bigint, porSegundo = 5n) => {
  const horaDe = (numero: bigint) => ATUAL.timestamp - (ATUAL.number - numero) / porSegundo;
  const blocoDoEvento =
    horaDoEvento && ATUAL.number - (ATUAL.timestamp - horaDoEvento) * porSegundo;
  const getBlock = vi.fn(async (opcoes?: { blockNumber: bigint }) => {
    const number = opcoes?.blockNumber ?? ATUAL.number;
    return { number, timestamp: horaDe(number) };
  });
  const getLogs = vi.fn(async ({ fromBlock, toBlock }: Busca) => {
    // Mesma regra do RPC público.
    if (toBlock - fromBlock + 1n > 200n) throw new Error('eth_getLogs is limited to a 200 range');
    const achou = blocoDoEvento && blocoDoEvento >= fromBlock && blocoDoEvento <= toBlock;
    return achou ? [{ transactionHash: HASH }] : [];
  });
  const readContract = vi.fn(async (_leitura: { blockNumber: bigint }) => true);
  const rede = { getBlock, getLogs, readContract } as unknown as ClienteRede;
  return { leitor: criarLeitorDeNonce(rede), getBlock, getLogs, readContract };
};

describe('leitor de nonce', () => {
  it('lê o nonce no mesmo bloco de onde tira a hora', async () => {
    const { leitor, readContract } = montar();
    expect(await leitor.consultar(PAGADOR, NONCE)).toEqual({
      usado: true,
      horaDaRede: ATUAL.timestamp,
    });
    expect(readContract.mock.calls[0]![0].blockNumber).toBe(ATUAL.number);
  });

  const desde = ATUAL.timestamp - 7_200n;
  const ate = desde + 600n;

  it.each([
    [0n, 5n],
    [300n, 5n],
    [599n, 5n],
    // Relógio nosso adiantado: a rede registrou "antes" da assinatura.
    [-20n, 5n],
    // Outra velocidade de rede.
    [0n, 1n],
    [599n, 1n],
  ])('acha a transação %i s depois de assinar, com %i bloco(s) por segundo', async (s, ritmo) => {
    const { leitor } = montar(desde + s, ritmo);
    expect(await leitor.acharTransacao(PAGADOR, NONCE, desde, ate)).toBe(HASH);
  });

  it('sem evento, devolve vazio e não varre a rede inteira', async () => {
    const { leitor, getBlock, getLogs } = montar();
    expect(await leitor.acharTransacao(PAGADOR, NONCE, desde, ate)).toBeUndefined();
    expect(getLogs.mock.calls.length).toBeLessThanOrEqual(18);
    expect(getBlock.mock.calls.length).toBeLessThanOrEqual(40);
  });

  it('autorização recém-assinada: não busca além do bloco atual', async () => {
    const { leitor, getLogs } = montar(ATUAL.timestamp);
    const agora = ATUAL.timestamp;
    expect(await leitor.acharTransacao(PAGADOR, NONCE, agora, agora + 600n)).toBe(HASH);
    expect(getLogs.mock.calls.at(-1)![0].toBlock).toBe(ATUAL.number);
  });

  it('monta o link do explorer da rede de teste', () => {
    expect(linkDaTransacao(HASH)).toBe(`https://sepolia.basescan.org/tx/${HASH}`);
  });
});
