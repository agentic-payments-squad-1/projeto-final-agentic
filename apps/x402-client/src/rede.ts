import { createPublicClient, http, type Address } from 'viem';
import { baseSepolia } from 'viem/chains';

/** Só testnet: a rede é fixa no código e não vem de configuração (RNF09). */
export const REDE = baseSepolia;
export const REDE_CAIP2 = `eip155:${REDE.id}` as const;
export const USDC: Address = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
export const USDC_CASAS = 6;

export const RPC_TIMEOUT_MS = 10_000;
export const RPC_TENTATIVAS_EXTRAS = 2;

export const criarClienteRede = (rpcUrl = process.env.BASE_SEPOLIA_RPC_URL) =>
  createPublicClient({
    chain: REDE,
    transport: http(rpcUrl, { timeout: RPC_TIMEOUT_MS, retryCount: RPC_TENTATIVAS_EXTRAS }),
  });

export type ClienteRede = ReturnType<typeof criarClienteRede>;
