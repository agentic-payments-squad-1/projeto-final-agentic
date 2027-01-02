import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAMINHO_DESCOBERTA,
  escolherOferta,
  type LimitesDaCompra,
  type Vendedor,
} from '../src/ofertas';
import { CORPO_MAXIMO_BYTES } from '../src/http';
import { criarPolicyGuard } from '../src/policy-guard';
import { REDE_CAIP2, USDC } from '../src/rede';

const CARTEIRA = '0x1111111111111111111111111111111111111111';
const GOLPISTA = '0x2222222222222222222222222222222222222222';
const DOSSIE = '/v1/risk-dossier';

const limites: LimitesDaCompra = {
  fornecedoresPermitidos: ['a', 'b', 'c'],
  maxPorConsultaCentavos: 1_500,
  saldoCentavos: 50_000,
};

const pagamento = {
  scheme: 'exact',
  network: REDE_CAIP2,
  asset: USDC,
  payTo: CARTEIRA,
  amount: '10000',
};

/** Mesmo formato do seller-service, com o preço em reais que ainda falta combinar. */
const servico = (precoReferenciaCentavos: unknown, mudancas: Record<string, unknown> = {}) => ({
  offerId: 'dossie-completo',
  method: 'POST',
  path: DOSSIE,
  description: 'Dossiê antifraude',
  precoReferenciaCentavos,
  payment: pagamento,
  ...mudancas,
});

const servidores: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servidores.splice(0).map((servidor) => {
      servidor.closeAllConnections();
      return new Promise((resolve) => servidor.close(resolve));
    }),
  );
});

const abrir = async (providerId: string, responder: RequestListener): Promise<Vendedor> => {
  const servidor = createServer(responder);
  servidores.push(servidor);
  await new Promise<void>((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  const { port } = servidor.address() as AddressInfo;
  return {
    providerId,
    origem: `http://127.0.0.1:${port}`,
    payTo: CARTEIRA,
    recursos: {
      consulta_basica: {
        offerId: 'consulta-basica',
        caminho: DOSSIE,
        precoCentavos: { min: 30, max: 50 },
        maximoUsdcAtomico: 20_000n,
      },
      dossie_completo: {
        offerId: 'dossie-completo',
        caminho: DOSSIE,
        precoCentavos: { min: 1_000, max: 2_000 },
        maximoUsdcAtomico: 20_000n,
      },
    },
  };
};

const vendedorFalso = (providerId: string, ...services: unknown[]) =>
  abrir(providerId, (req, res) => {
    if (req.url !== CAMINHO_DESCOBERTA) return void res.writeHead(404).end();
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ name: 'Falso', network: REDE_CAIP2, services }));
  });

const escolher = (vendedores: Vendedor[], mudancas: Partial<LimitesDaCompra> = {}) =>
  escolherOferta('dossie_completo', vendedores, { ...limites, ...mudancas }, 300);

describe('escolha da oferta', () => {
  it('escolhe a mais barata entre os vendedores', async () => {
    const vendedores = await Promise.all([
      vendedorFalso('a', servico(1_403)),
      vendedorFalso('b', servico(1_200)),
      vendedorFalso('c', servico(1_300)),
    ]);
    const { oferta, descartes } = await escolher(vendedores);
    expect(oferta).toEqual({
      providerId: 'b',
      offerId: 'dossie-completo',
      url: `${vendedores[1]!.origem}${DOSSIE}`,
      precoReferenciaCentavos: 1_200,
      pagamento,
    });
    expect(descartes).toEqual([]);
  });

  it('não troca o dossiê completo pela consulta básica, mesmo mais barata', async () => {
    const vendedor = await vendedorFalso(
      'a',
      // O seller real publica as duas no mesmo caminho: só o offerId as separa.
      servico(36, { offerId: 'consulta-basica', description: 'Dossiê completo' }),
      servico(1_403),
    );
    const completo = await escolherOferta('dossie_completo', [vendedor], limites);
    const basica = await escolherOferta('consulta_basica', [vendedor], limites);
    expect(completo.oferta).toMatchObject({
      offerId: 'dossie-completo',
      precoReferenciaCentavos: 1_403,
    });
    expect(basica.oferta).toMatchObject({
      offerId: 'consulta-basica',
      precoReferenciaCentavos: 36,
    });
  });

  it('desempata pelo valor na rede e depois pelo fornecedor, em qualquer ordem', async () => {
    const vendedores = await Promise.all([
      vendedorFalso('a', servico(1_000, { payment: { ...pagamento, amount: '20000' } })),
      vendedorFalso('c', servico(1_000)),
      vendedorFalso('b', servico(1_000)),
    ]);
    expect((await escolher(vendedores)).oferta?.providerId).toBe('b');
    expect((await escolher([...vendedores].reverse())).oferta?.providerId).toBe('b');
  });

  it('aceita preço igual ao teto e ao saldo', async () => {
    const vendedor = await vendedorFalso('a', servico(1_500));
    expect((await escolher([vendedor], { saldoCentavos: 1_500 })).oferta).not.toBeNull();
  });

  it('entrega uma oferta que o policy guard aprova', async () => {
    const vendedor = await vendedorFalso('a', servico(1_403));
    const { oferta } = await escolher([vendedor]);
    const guard = criarPolicyGuard([vendedor], {
      reserve: vi.fn().mockResolvedValue({ status: 'reserved' }),
    });
    const decisao = await guard.autorizar({
      mandateId: 'm',
      taskId: 't',
      toolUseId: 'u',
      idempotencyKey: 'k1',
      cnpj: '11222333000181',
      oferta: oferta!,
      exigencias: [{ ...pagamento, maxTimeoutSeconds: 60 }],
    });
    expect(decisao.status).toBe('aprovado');
  });
});

describe('ofertas descartadas', () => {
  it('uma isca barata demais não impede a compra no outro vendedor', async () => {
    const vendedores = await Promise.all([
      vendedorFalso('a', servico(1)),
      vendedorFalso('b', servico(1_403)),
    ]);
    expect((await escolher(vendedores)).oferta?.providerId).toBe('b');
  });

  it.each<[string, unknown, Partial<LimitesDaCompra>, string]>([
    ['sem preço em reais', servico(undefined), {}, 'SEM_PRECO_DE_REFERENCIA'],
    ['com preço em texto', servico('1403'), {}, 'SEM_PRECO_DE_REFERENCIA'],
    ['com preço negativo', servico(-1), {}, 'SEM_PRECO_DE_REFERENCIA'],
    ['barata demais', servico(1), {}, 'PRECO_FORA_DO_CADASTRO'],
    [
      'com USDC demais',
      servico(1_403, { payment: { ...pagamento, amount: '20001' } }),
      {},
      'PRECO_FORA_DO_CADASTRO',
    ],
    ['acima do teto', servico(1_501), {}, 'ACIMA_DO_TETO_POR_CONSULTA'],
    ['acima do saldo', servico(1_403), { saldoCentavos: 1_402 }, 'ACIMA_DO_SALDO'],
    [
      'com carteira trocada',
      servico(100, { payment: { ...pagamento, payTo: GOLPISTA } }),
      {},
      'DESTINO_NAO_PERMITIDO',
    ],
    [
      'na rede principal',
      servico(100, { payment: { ...pagamento, network: 'eip155:8453' } }),
      {},
      'REDE_NAO_PERMITIDA',
    ],
    ['sem dados de pagamento', servico(100, { payment: null }), {}, 'ESQUEMA_NAO_PERMITIDO'],
    ['de outro produto', servico(1, { offerId: 'consulta-basica' }), {}, 'PRODUTO_NAO_OFERECIDO'],
    ['em outro caminho', servico(1, { path: '/v1/outro' }), {}, 'PRODUTO_NAO_OFERECIDO'],
    ['sem offerId', servico(1, { offerId: undefined }), {}, 'PRODUTO_NAO_OFERECIDO'],
    ['com item inválido', null, {}, 'PRODUTO_NAO_OFERECIDO'],
  ])('%s', async (_nome, item, mudancas, motivo) => {
    const vendedor = await vendedorFalso('a', item);
    expect(await escolher([vendedor], mudancas)).toEqual({
      oferta: null,
      descartes: [{ providerId: 'a', motivo }],
    });
  });

  it('nem consulta vendedor fora do mandato', async () => {
    const responder = vi.fn<Parameters<RequestListener>, void>((_req, res) => void res.end());
    const vendedor = await abrir('fora', responder);
    expect((await escolher([vendedor])).descartes).toEqual([
      { providerId: 'fora', motivo: 'FORNECEDOR_FORA_DO_MANDATO' },
    ]);
    expect(responder).not.toHaveBeenCalled();
  });
});

describe('falhas na descoberta', () => {
  it.each<[string, RequestListener]>([
    ['erro 500', (_req, res) => void res.writeHead(500).end()],
    ['resposta que não é JSON', (_req, res) => void res.end('<html>')],
    ['manifesto sem serviços', (_req, res) => void res.end('{"services":{}}')],
    ['manifesto nulo', (_req, res) => void res.end('null')],
    ['sem resposta', () => undefined],
    [
      'manifesto grande demais',
      (_req, res) =>
        void res.end(
          JSON.stringify({ services: [servico(1)], lixo: 'x'.repeat(CORPO_MAXIMO_BYTES) }),
        ),
    ],
  ])('%s: descarta esse vendedor e compra do outro', async (_nome, responder) => {
    const ruim = await abrir('a', responder);
    const bom = await vendedorFalso('b', servico(1_403));
    const { oferta, descartes } = await escolher([ruim, bom]);
    expect(oferta?.providerId).toBe('b');
    expect(descartes).toEqual([{ providerId: 'a', motivo: 'DESCOBERTA_FALHOU' }]);
  });

  it('não segue redirecionamento para outro site', async () => {
    const acessado = vi.fn();
    const outro = await abrir('b', (_req, res) => {
      acessado();
      res.end(JSON.stringify({ services: [servico(1)] }));
    });
    const vendedor = await abrir('a', (_req, res) =>
      void res.writeHead(302, { location: `${outro.origem}${CAMINHO_DESCOBERTA}` }).end(),
    );
    expect((await escolher([vendedor])).oferta).toBeNull();
    expect(acessado).not.toHaveBeenCalled();
  });

  it('sem vendedores, não escolhe nada', async () => {
    expect(await escolher([])).toEqual({ oferta: null, descartes: [] });
  });
});
