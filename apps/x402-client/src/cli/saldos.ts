import { isAddress } from 'viem';
import { criarClienteRede } from '../rede';
import { consultarSaldo } from '../saldos';

const main = async (): Promise<void> => {
  const enderecos = process.argv.slice(2);
  if (enderecos.length === 0) throw new Error('informe ao menos um endereço público.');
  const rede = criarClienteRede();
  for (const endereco of enderecos) {
    // Não repete o argumento: alguém pode colar uma chave por engano.
    if (!isAddress(endereco)) throw new Error('um dos argumentos não é um endereço válido.');
    const saldo = await consultarSaldo(endereco, rede);
    console.log(`${endereco}: ${saldo.usdc} USDC, ${saldo.eth} ETH (RPC em ${saldo.latenciaMs} ms)`);
  }
};

main().catch((erro: unknown) => {
  console.error('Não foi possível consultar:', erro instanceof Error ? erro.message : erro);
  process.exitCode = 1;
});
