import { hashDomain, verifyTypedData } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it, vi } from 'vitest';
import {
  criarAssinador,
  criarRepositorioEmMemoria,
  DOMINIO_USDC,
  FOLGA_RELOGIO_SEGUNDOS,
  TIPOS_EIP3009,
  type AutorizacaoAssinada,
} from '../src/autorizacao';
import { criarPolicyGuard, type Oferta, type OrdemDePagamento } from '../src/policy-guard';
import { REDE_CAIP2, USDC } from '../src/rede';

const VENDEDOR = '0x1111111111111111111111111111111111111111';
const AGORA = new Date('2026-12-31T15:00:00.500Z');
const AGORA_SEGUNDOS = Math.floor(AGORA.getTime() / 1000);

/** Ordem de verdade, saída do Policy Guard. */
const criarOrdem = async (
  taskId = 't1',
  payTo: `0x${string}` = VENDEDOR,
  mudancas: Partial<Oferta> = {},
) => {
  const termos = { scheme: 'exact', network: REDE_CAIP2, asset: USDC, payTo, amount: '10000' };
  const guard = criarPolicyGuard(
    [
      {
        providerId: 'seller',
        origem: 'https://seller.test',
        payTo,
        recursos: {
          consulta_basica: {
            offerId: 'consulta-basica',
            caminho: '/v1/risk-dossier',
            precoCentavos: { min: 30, max: 50 },
            maximoUsdcAtomico: 10_000n,
          },
          dossie_completo: {
            offerId: 'dossie-completo',
            caminho: '/v1/risk-dossier',
            precoCentavos: { min: 1_000, max: 1_500 },
            maximoUsdcAtomico: 10_000n,
          },
        },
      },
    ],
    { reserve: async () => ({ status: 'reserved' }) },
  );
  const decisao = await guard.autorizar({
    mandateId: 'm1',
    taskId,
    toolUseId: 'u1',
    idempotencyKey: 'k1',
    cnpj: '11222333000181',
    oferta: {
      providerId: 'seller',
      offerId: 'dossie-completo',
      url: 'https://seller.test/v1/risk-dossier',
      precoReferenciaCentavos: 1_403,
      pagamento: termos,
      ...mudancas,
    },
    exigencias: [{ ...termos, maxTimeoutSeconds: 60 }],
  });
  if (decisao.status !== 'aprovado') throw new Error('ordem deveria ser aprovada');
  return decisao.ordem;
};

const montar = () => {
  // Chave descartável, criada a cada teste. Nenhum teste lê a carteira da AWS.
  const conta = privateKeyToAccount(generatePrivateKey());
  const signTypedData = vi.fn(conta.signTypedData);
  const repositorio = criarRepositorioEmMemoria();
  const pagadora = { address: conta.address, signTypedData } as unknown as typeof conta;
  return {
    conta: pagadora,
    signTypedData,
    repositorio,
    assinador: criarAssinador(pagadora, repositorio, () => AGORA),
  };
};

const assinaturaConfere = ({ autorizacao: a, assinatura }: AutorizacaoAssinada) =>
  verifyTypedData({
    address: a.from,
    domain: DOMINIO_USDC,
    types: TIPOS_EIP3009,
    primaryType: 'TransferWithAuthorization',
    message: {
      ...a,
      value: BigInt(a.value),
      validAfter: BigInt(a.validAfter),
      validBefore: BigInt(a.validBefore),
    },
    signature: assinatura,
  });

describe('assinatura', () => {
  it('assina exatamente o que o policy guard aprovou', async () => {
    const { assinador, conta } = montar();
    const { registro, nova } = await assinador.assinar(await criarOrdem());
    expect(nova).toBe(true);
    expect(registro).toMatchObject({
      mandateId: 'm1',
      taskId: 't1',
      toolUseId: 'u1',
      providerId: 'seller',
      offerId: 'dossie-completo',
      url: 'https://seller.test/v1/risk-dossier',
      precoReferenciaCentavos: 1_403,
      idempotencyKey: 'k1',
      network: REDE_CAIP2,
      asset: USDC,
      assinadaEm: AGORA.toISOString(),
      autorizacao: {
        from: conta.address,
        to: VENDEDOR,
        value: '10000',
        validAfter: String(AGORA_SEGUNDOS - FOLGA_RELOGIO_SEGUNDOS),
        validBefore: String(AGORA_SEGUNDOS + 60),
      },
    });
    expect(registro.autorizacao.nonce).toMatch(/^0x[0-9a-f]{64}$/);
    expect(await assinaturaConfere(registro)).toBe(true);
  });

  it.each([{ to: '0x2222222222222222222222222222222222222222' as const }, { value: '10001' }])(
    'deixa de valer se alguém mudar %o',
    async (mudanca) => {
      const { assinador } = montar();
      const { registro } = await assinador.assinar(await criarOrdem());
      const alterado = { ...registro, autorizacao: { ...registro.autorizacao, ...mudanca } };
      expect(await assinaturaConfere(alterado)).toBe(false);
    },
  );

  it('usa um nonce diferente em cada tarefa', async () => {
    const { assinador } = montar();
    const a = await assinador.assinar(await criarOrdem('a'));
    const b = await assinador.assinar(await criarOrdem('b'));
    expect(a.registro.autorizacao.nonce).not.toBe(b.registro.autorizacao.nonce);
  });

  it('recusa pagar para a própria carteira', async () => {
    const { assinador, conta, signTypedData } = montar();
    const ordem = await criarOrdem('t1', conta.address);
    await expect(assinador.assinar(ordem)).rejects.toThrow('não podem ser a mesma');
    expect(signTypedData).not.toHaveBeenCalled();
  });
});

describe('gravação antes do envio (RF25)', () => {
  it('o registro gravado basta para recuperar, mesmo passando por JSON', async () => {
    const { assinador, repositorio } = montar();
    const { registro } = await assinador.assinar(await criarOrdem());
    const gravado = await repositorio.buscar('t1', 'u1');
    expect(gravado).toEqual(registro);
    expect(await assinaturaConfere(JSON.parse(JSON.stringify(gravado)))).toBe(true);
  });

  it('não devolve a assinatura se a gravação falhar', async () => {
    const { assinador, repositorio } = montar();
    repositorio.criar = async () => {
      throw new Error('banco fora do ar');
    };
    await expect(assinador.assinar(await criarOrdem())).rejects.toThrow('banco fora do ar');
  });

  it('não assina se não conseguir consultar o que já existe', async () => {
    const { assinador, repositorio, signTypedData } = montar();
    repositorio.buscar = async () => {
      throw new Error('banco fora do ar');
    };
    await expect(assinador.assinar(await criarOrdem())).rejects.toThrow('banco fora do ar');
    expect(signTypedData).not.toHaveBeenCalled();
  });
});

describe('uma autorização por tarefa (RN08)', () => {
  it('repetir devolve a mesma autorização, sem assinar de novo', async () => {
    const { assinador, signTypedData } = montar();
    const ordem = await criarOrdem();
    const primeira = await assinador.assinar(ordem);
    const segunda = await assinador.assinar(ordem);
    expect(segunda).toEqual({ registro: primeira.registro, nova: false });
    expect(signTypedData).toHaveBeenCalledOnce();
  });

  const BASICA = { offerId: 'consulta-basica', precoReferenciaCentavos: 36 };

  it('não devolve a assinatura do dossiê para uma consulta básica', async () => {
    const { assinador, signTypedData } = montar();
    await assinador.assinar(await criarOrdem());
    const outra = await criarOrdem('t1', VENDEDOR, BASICA);
    await expect(assinador.assinar(outra)).rejects.toThrow('outra compra');
    expect(signTypedData).toHaveBeenCalledOnce();
  });

  it('compras diferentes ao mesmo tempo na mesma tarefa: só uma vale', async () => {
    const { assinador } = montar();
    const ordens = [await criarOrdem(), await criarOrdem('t1', VENDEDOR, BASICA)];
    const resultados = await Promise.allSettled(ordens.map((ordem) => assinador.assinar(ordem)));
    expect(resultados.map((item) => item.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('chamadas simultâneas terminam com uma única autorização', async () => {
    const { assinador } = montar();
    const ordem: OrdemDePagamento = await criarOrdem();
    const resultados = await Promise.all([1, 2, 3, 4].map(() => assinador.assinar(ordem)));
    expect(resultados.filter((item) => item.nova)).toHaveLength(1);
    expect(new Set(resultados.map((item) => item.registro.assinatura)).size).toBe(1);
  });
});

it('usa o mesmo domínio do contrato do USDC na Base Sepolia', () => {
  // DOMAIN_SEPARATOR() lido do contrato em 31/12/2026.
  expect(
    hashDomain({
      domain: { ...DOMINIO_USDC, chainId: BigInt(DOMINIO_USDC.chainId) },
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' },
          { name: 'verifyingContract', type: 'address' },
        ],
      },
    }),
  ).toBe('0x71f17a3b2ff373b803d70a5a07c046c1a2bc8e89c09ef722fcb047abe94c9818');
});
