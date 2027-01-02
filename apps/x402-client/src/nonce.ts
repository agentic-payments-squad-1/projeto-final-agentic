import { parseAbi, parseAbiItem, type Address, type Hex } from 'viem';
import { REDE, USDC, type ClienteRede } from './rede';

const ABI = parseAbi([
  'function authorizationState(address authorizer, bytes32 nonce) view returns (bool)',
]);
const EVENTO = parseAbiItem(
  'event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)',
);

/** Folga para o nosso relógio estar adiantado em relação ao da rede. */
const FOLGA_SEGUNDOS = 30n;
/** O RPC público da Base Sepolia recusa buscas de eventos em mais de 200 blocos. */
const BLOCOS_POR_BUSCA = 200n;

export interface SituacaoDoNonce {
  usado: boolean;
  /** Hora do bloco consultado. É ela, e não o nosso relógio, que decide se a autorização venceu. */
  horaDaRede: bigint;
}

export interface LeitorDeNonce {
  consultar(pagador: Address, nonce: Hex): Promise<SituacaoDoNonce>;
  /** Transação que usou o nonce entre a assinatura e o vencimento (horas em segundos). */
  acharTransacao(
    pagador: Address,
    nonce: Hex,
    desde: bigint,
    ate: bigint,
  ): Promise<Hex | undefined>;
}

export const linkDaTransacao = (txHash: Hex): string =>
  `${REDE.blockExplorers.default.url}/tx/${txHash}`;

/** Só leitura: não precisa de chave nem de saldo. */
export const criarLeitorDeNonce = (rede: ClienteRede): LeitorDeNonce => ({
  async consultar(pagador, nonce) {
    const bloco = await rede.getBlock();
    // Mesmo bloco nas duas leituras: "não usado" e "vencido" precisam valer no mesmo instante.
    const usado = await rede.readContract({
      address: USDC,
      abi: ABI,
      functionName: 'authorizationState',
      args: [pagador, nonce],
      blockNumber: bloco.number,
    });
    return { usado, horaDaRede: bloco.timestamp };
  },

  async acharTransacao(pagador, nonce, desde, ate) {
    const atual = await rede.getBlock();
    const horaDoBloco = async (numero: bigint): Promise<bigint> =>
      (await rede.getBlock({ blockNumber: numero })).timestamp;

    /** Cerca a hora pedida pela hora real dos blocos: o intervalo entre eles muda com a rede. */
    const cercar = async (hora: bigint): Promise<{ antes: bigint; depois: bigint }> => {
      let depois = atual.number;
      if (atual.timestamp < hora) return { antes: depois, depois };
      let passo = BLOCOS_POR_BUSCA;
      let antes = depois > passo ? depois - passo : 0n;
      while (antes > 0n && (await horaDoBloco(antes)) >= hora) {
        depois = antes;
        passo *= 2n;
        antes = depois > passo ? depois - passo : 0n;
      }
      while (depois - antes > BLOCOS_POR_BUSCA) {
        const meio = (antes + depois) / 2n;
        if ((await horaDoBloco(meio)) >= hora) depois = meio;
        else antes = meio;
      }
      return { antes, depois };
    };

    const { antes: primeiro } = await cercar(desde - FOLGA_SEGUNDOS);
    const { depois: ultimo } = await cercar(ate);
    for (let inicio = primeiro; inicio <= ultimo; inicio += BLOCOS_POR_BUSCA) {
      const fim = inicio + BLOCOS_POR_BUSCA - 1n;
      const [evento] = await rede.getLogs({
        address: USDC,
        event: EVENTO,
        args: { authorizer: pagador, nonce },
        fromBlock: inicio,
        toBlock: fim < ultimo ? fim : ultimo,
      });
      if (evento) return evento.transactionHash;
    }
    return undefined;
  },
});
