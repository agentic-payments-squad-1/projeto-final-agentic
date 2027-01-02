import { erc20Abi, formatEther, formatUnits, type Address } from 'viem';
import { USDC, USDC_CASAS, type ClienteRede } from './rede';

export interface Saldo {
  endereco: Address;
  usdc: string;
  eth: string;
  latenciaMs: number;
}

export const consultarSaldo = async (endereco: Address, rede: ClienteRede): Promise<Saldo> => {
  const inicio = performance.now();
  const [usdc, eth] = await Promise.all([
    rede.readContract({
      address: USDC,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [endereco],
    }),
    rede.getBalance({ address: endereco }),
  ]);
  return {
    endereco,
    usdc: formatUnits(usdc, USDC_CASAS),
    eth: formatEther(eth),
    latenciaMs: Math.round(performance.now() - inicio),
  };
};
