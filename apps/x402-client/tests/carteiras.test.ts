import { ResourceExistsException } from '@aws-sdk/client-secrets-manager';
import { describe, expect, it, vi } from 'vitest';
import { criarCarteira, lerConta, nomeDoSegredo } from '../src/carteiras';
import { criarCofreAws, type Cofre } from '../src/cofre';
import { REDE_CAIP2 } from '../src/rede';

const criarCofreFalso = () => {
  const dados = new Map<string, { valor: string; descricao: string }>();
  const cofre: Cofre = {
    async criar(nome, valor, descricao) {
      if (dados.has(nome)) return false;
      dados.set(nome, { valor, descricao });
      return true;
    },
    async ler(nome) {
      return dados.get(nome)?.valor ?? '';
    },
    async descricao(nome) {
      return dados.get(nome)?.descricao;
    },
  };
  return { cofre, dados };
};

describe('carteiras', () => {
  it('cria carteiras diferentes para buyer e seller', async () => {
    const { cofre } = criarCofreFalso();
    const buyer = await criarCarteira('buyer', cofre);
    const seller = await criarCarteira('seller', cofre);
    expect(buyer.endereco).not.toBe(seller.endereco);
    expect((await lerConta('buyer', cofre)).address).toBe(buyer.endereco);
    expect((await lerConta('seller', cofre)).address).toBe(seller.endereco);
  });

  it('não troca a chave ao rodar de novo', async () => {
    const { cofre, dados } = criarCofreFalso();
    const primeira = await criarCarteira('buyer', cofre);
    const chave = dados.get(nomeDoSegredo('buyer'))?.valor;
    const segunda = await criarCarteira('buyer', cofre);
    expect(segunda).toEqual({ ...primeira, nova: false });
    expect(dados.get(nomeDoSegredo('buyer'))?.valor).toBe(chave);
  });

  it('não expõe a chave no retorno nem na descrição', async () => {
    const { cofre, dados } = criarCofreFalso();
    const criada = await criarCarteira('buyer', cofre);
    const { valor, descricao } = dados.get(nomeDoSegredo('buyer'))!;
    expect(JSON.stringify(criada)).not.toContain(valor);
    expect(descricao).not.toContain(valor);
  });

  it('não mostra o conteúdo de um segredo inválido no erro', async () => {
    const { cofre } = criarCofreFalso();
    await cofre.criar(nomeDoSegredo('buyer'), 'conteudo-sigiloso', '');
    const erro = await lerConta('buyer', cofre).catch((e: Error) => e);
    expect(erro).toBeInstanceOf(Error);
    expect((erro as Error).message).not.toContain('conteudo-sigiloso');
  });
});

describe('cofre na AWS', () => {
  it('trata segredo existente sem sobrescrever e repassa outros erros', async () => {
    const send = vi.fn();
    const cofre = criarCofreAws({ send } as never);
    send.mockRejectedValueOnce(new ResourceExistsException({ message: 'existe', $metadata: {} }));
    expect(await cofre.criar('n', 'v', 'd')).toBe(false);
    send.mockRejectedValueOnce(new Error('sem acesso'));
    await expect(cofre.criar('n', 'v', 'd')).rejects.toThrow('sem acesso');
    expect(send).toHaveBeenCalledTimes(2);
  });
});

it('usa somente a Base Sepolia', () => {
  expect(REDE_CAIP2).toBe('eip155:84532');
});
