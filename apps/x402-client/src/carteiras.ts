import { getAddress, isHex, type Address, type PrivateKeyAccount } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { Cofre } from './cofre';

export type Papel = 'buyer' | 'seller';
export const PAPEIS: readonly Papel[] = ['buyer', 'seller'];

export const nomeDoSegredo = (papel: Papel): string => `confere/${papel}/carteira-testnet`;

export interface CarteiraCriada {
  papel: Papel;
  endereco: Address;
  nova: boolean;
}

const PREFIXO = 'Carteira de teste do Confere (Base Sepolia): ';

/** Gera a chave em memória e grava direto no cofre. Só o endereço público sai daqui. */
export const criarCarteira = async (papel: Papel, cofre: Cofre): Promise<CarteiraCriada> => {
  const nome = nomeDoSegredo(papel);
  const chave = generatePrivateKey();
  const { address } = privateKeyToAccount(chave);

  if (await cofre.criar(nome, chave, `${PREFIXO}${address}`)) {
    return { papel, endereco: address, nova: true };
  }

  const descricao = await cofre.descricao(nome);
  if (!descricao?.startsWith(PREFIXO)) {
    throw new Error(`O segredo ${nome} já existe, mas não foi criado por este script.`);
  }
  return { papel, endereco: getAddress(descricao.slice(PREFIXO.length)), nova: false };
};

/** Conta usada para assinar, com a chave lida do cofre em tempo de execução. */
export const lerConta = async (papel: Papel, cofre: Cofre): Promise<PrivateKeyAccount> => {
  const chave = await cofre.ler(nomeDoSegredo(papel));
  // Não inclui o valor na mensagem: erros podem ir para o log.
  if (!isHex(chave) || chave.length !== 66) {
    throw new Error(`O segredo ${nomeDoSegredo(papel)} não contém uma chave válida.`);
  }
  return privateKeyToAccount(chave);
};
