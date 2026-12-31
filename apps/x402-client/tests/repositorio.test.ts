import { GetCommand, PutCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';
import {
  criarAssinador,
  criarRepositorioEmMemoria,
  type AutorizacaoAssinada,
} from '../src/autorizacao';
import { criarPagamento } from '../src/pagamento';
import type { OrdemDePagamento } from '../src/policy-guard';
import { REDE_CAIP2, USDC } from '../src/rede';
import { criarRepositorioDynamo } from '../src/repositorio-dynamo';

/** Banco falso: guarda itens e aplica as duas condições usadas pelo repositório. */
const criarBancoFalso = () => {
  const itens = new Map<string, Record<string, unknown>>();
  const id = (item: Record<string, unknown>) => `${item.pk}|${item.sk}`;
  const comandos: (GetCommand | PutCommand)[] = [];
  const cliente = {
    async send(comando: GetCommand | PutCommand) {
      comandos.push(comando);
      if (comando instanceof GetCommand) {
        return { Item: structuredClone(itens.get(id(comando.input.Key!))) };
      }
      const { Item, ConditionExpression, ExpressionAttributeValues } = comando.input;
      const atual = itens.get(id(Item!));
      const passou =
        ConditionExpression === 'attribute_not_exists(pk)'
          ? !atual
          : ConditionExpression === 'versao = :esperada' &&
            atual?.versao === ExpressionAttributeValues?.[':esperada'];
      if (!passou) {
        throw Object.assign(new Error('falhou'), { name: 'ConditionalCheckFailedException' });
      }
      itens.set(id(Item!), structuredClone(Item!));
      return {};
    },
  } as unknown as DynamoDBDocumentClient;
  return { cliente, itens, comandos };
};

const registro = (mudancas: Partial<AutorizacaoAssinada> = {}): AutorizacaoAssinada => ({
  mandateId: 'm1',
  taskId: 't1',
  toolUseId: 'u1',
  idempotencyKey: 'k1',
  cnpj: '11222333000181',
  providerId: 'seller',
  offerId: 'dossie-completo',
  url: 'https://seller.test/v1/risk-dossier',
  precoReferenciaCentavos: 1_403,
  network: REDE_CAIP2,
  asset: USDC,
  autorizacao: {
    from: '0x1111111111111111111111111111111111111111',
    to: '0x2222222222222222222222222222222222222222',
    value: '10000',
    validAfter: '1',
    validBefore: '2',
    nonce: `0x${'ab'.repeat(32)}`,
  },
  cobranca: '{}',
  assinatura: '0x1234',
  assinadaEm: '2026-12-31T15:00:00.000Z',
  estado: 'AWAITING_PAYMENT',
  versao: 1,
  pago: false,
  ...mudancas,
});

describe.each([
  ['memória', () => criarRepositorioEmMemoria()],
  ['DynamoDB', () => criarRepositorioDynamo(criarBancoFalso().cliente, 'tabela', 'alpha')],
])('repositório em %s', (_nome, criar) => {
  it('devolve o que gravou e nada quando não existe', async () => {
    const repositorio = criar();
    expect(await repositorio.buscar('t1', 'u1')).toBeUndefined();
    expect(await repositorio.criar(registro())).toBe(true);
    expect(await repositorio.buscar('t1', 'u1')).toEqual(registro());
  });

  it('não sobrescreve uma autorização existente', async () => {
    const repositorio = criar();
    await repositorio.criar(registro());
    expect(await repositorio.criar(registro({ assinatura: '0x9999' }))).toBe(false);
    expect((await repositorio.buscar('t1', 'u1'))?.assinatura).toBe('0x1234');
  });

  it('atualiza só a partir da versão esperada', async () => {
    const repositorio = criar();
    expect(await repositorio.atualizar(registro({ versao: 2 }), 1)).toBe(false);
    await repositorio.criar(registro());
    const completo = registro({
      versao: 2,
      estado: 'COMPLETED',
      relatorio: { cnpj: '11222333000181', socios: [{ nome: 'Ana', '': null }], nota: 0.1 },
    });
    expect(await repositorio.atualizar(completo, 1)).toBe(true);
    expect(await repositorio.atualizar(registro({ versao: 2 }), 1)).toBe(false);
    expect(await repositorio.buscar('t1', 'u1')).toEqual(completo);
  });

  it('não confunde tarefas com separadores no nome', async () => {
    const repositorio = criar();
    expect(await repositorio.criar(registro({ taskId: 'a#b', toolUseId: 'c' }))).toBe(true);
    expect(await repositorio.criar(registro({ taskId: 'a', toolUseId: 'b#c' }))).toBe(true);
  });
});

describe('DynamoDB', () => {
  it('uma empresa não enxerga nem altera a autorização da outra (RNF02)', async () => {
    const { cliente } = criarBancoFalso();
    const alpha = criarRepositorioDynamo(cliente, 'tabela', 'alpha');
    const beta = criarRepositorioDynamo(cliente, 'tabela', 'beta');
    await alpha.criar(registro());
    expect(await beta.buscar('t1', 'u1')).toBeUndefined();
    expect(await beta.atualizar(registro({ versao: 2 }), 1)).toBe(false);
    expect(await beta.criar(registro())).toBe(true);
  });

  it('exige a empresa', () => {
    expect(() => criarRepositorioDynamo(criarBancoFalso().cliente, 'tabela', ' ')).toThrow('Empresa');
  });

  it('lê sempre a versão mais recente e usa as chaves da tabela do Buyer', async () => {
    const { cliente, comandos } = criarBancoFalso();
    await criarRepositorioDynamo(cliente, 'tabela', 'alpha').buscar('t 1', 'u1');
    expect(comandos[0]!.input).toEqual({
      TableName: 'tabela',
      Key: { pk: 'COMPANY#alpha', sk: 'PAYMENT#t%201#u1' },
      ConsistentRead: true,
    });
  });

  it('repassa outros erros do banco', async () => {
    const cliente = {
      send: async () => {
        throw new Error('sem acesso');
      },
    } as unknown as DynamoDBDocumentClient;
    const repositorio = criarRepositorioDynamo(cliente, 'tabela', 'alpha');
    await expect(repositorio.criar(registro())).rejects.toThrow('sem acesso');
    await expect(repositorio.atualizar(registro(), 1)).rejects.toThrow('sem acesso');
    await expect(repositorio.buscar('t1', 'u1')).rejects.toThrow('sem acesso');
  });

  it('o serviço cai depois de pagar: outro processo recupera sem nova cobrança (RF13)', async () => {
    const { cliente } = criarBancoFalso();
    const mundo = { cobrancas: 0, noAr: false };
    // Cada chamada monta tudo do zero, como uma Lambda nova. Só o banco e a rede continuam.
    const iniciar = () => {
      const repositorio = criarRepositorioDynamo(cliente, 'tabela', 'alpha');
      return criarPagamento({
        repositorio,
        assinador: criarAssinador(privateKeyToAccount(generatePrivateKey()), repositorio),
        vendedor: {
          enviar: async () => {
            mundo.cobrancas += 1;
            throw new Error('caiu');
          },
          consultar: async ({ cnpj }) => {
            if (!mundo.noAr) throw new Error('fora do ar');
            return { status: 'entregue', relatorio: { cnpj } };
          },
        },
        rede: {
          consultar: async () => ({
            usado: mundo.cobrancas > 0,
            horaDaRede: BigInt(Math.floor(Date.now() / 1000)),
          }),
          acharTransacao: async () => `0x${'cd'.repeat(32)}`,
        },
        ledger: {
          settle: async () => ({ status: 'settled' }),
          release: async () => ({ status: 'released' }),
        },
      });
    };
    const ordem = {
      ...registro(),
      payTo: '0x2222222222222222222222222222222222222222',
      valorAtomico: 10_000n,
      validadeSegundos: 60,
    } as unknown as OrdemDePagamento;

    expect((await iniciar().pagar(ordem)).status).toBe('aguardando');
    expect((await iniciar().pagar(ordem)).status).toBe('pago_sem_relatorio');
    mundo.noAr = true;
    expect(await iniciar().recuperar({ taskId: 't1', toolUseId: 'u1' })).toMatchObject({
      status: 'concluido',
      registro: { txHash: `0x${'cd'.repeat(32)}` },
    });
    expect(mundo.cobrancas).toBe(1);
  });
});
