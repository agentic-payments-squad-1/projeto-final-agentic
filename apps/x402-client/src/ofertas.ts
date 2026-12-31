import {
  conferirTermos,
  type FornecedorConfiavel,
  type MotivoLocal,
  type Oferta,
} from './policy-guard';

export const CAMINHO_DESCOBERTA = '/.well-known/x402';
export const DESCOBERTA_TIMEOUT_MS = 5_000;
export const MANIFESTO_MAXIMO_BYTES = 64 * 1024;

export type Produto = 'consulta_basica' | 'dossie_completo';

export interface Recurso {
  offerId: string;
  caminho: string;
}

/**
 * O que cada produto é no vendedor vem do nosso cadastro, nunca da descrição escrita por ele.
 * O caminho sozinho não basta: o seller publica a básica e a completa no mesmo endereço.
 */
export interface Vendedor extends FornecedorConfiavel {
  recursos: Partial<Record<Produto, Recurso>>;
}

/** Limites do mandato, lidos do Buyer Core. O ledger confere tudo de novo ao reservar. */
export interface LimitesDaCompra {
  fornecedoresPermitidos: readonly string[];
  maxPorConsultaCentavos: number;
  saldoCentavos: number;
}

export type MotivoDescarte =
  | MotivoLocal
  | 'FORNECEDOR_FORA_DO_MANDATO'
  | 'DESCOBERTA_FALHOU'
  | 'PRODUTO_NAO_OFERECIDO'
  | 'SEM_PRECO_DE_REFERENCIA'
  | 'ACIMA_DO_TETO_POR_CONSULTA'
  | 'ACIMA_DO_SALDO';

export interface Descarte {
  providerId: string;
  motivo: MotivoDescarte;
}

export interface Escolha {
  oferta: Oferta | null;
  /** Para a auditoria: por que cada alternativa ficou de fora. */
  descartes: Descarte[];
}

const ehObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor);

const textoOuVazio = (valor: unknown): string => (typeof valor === 'string' ? valor : '');

const lerCorpoLimitado = async (resposta: Response): Promise<string> => {
  if (!resposta.body) return '';
  const partes: Uint8Array[] = [];
  let total = 0;
  for await (const parte of resposta.body as unknown as AsyncIterable<Uint8Array>) {
    total += parte.byteLength;
    if (total > MANIFESTO_MAXIMO_BYTES) throw new Error('Manifesto grande demais.');
    partes.push(parte);
  }
  return Buffer.concat(partes).toString('utf8');
};

const buscarServicos = async (origem: string, timeoutMs: number): Promise<unknown[]> => {
  const resposta = await fetch(new URL(CAMINHO_DESCOBERTA, origem), {
    headers: { accept: 'application/json' },
    // Um redirecionamento levaria a um site fora do cadastro.
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!resposta.ok) {
    await resposta.body?.cancel();
    throw new Error(`Descoberta respondeu ${resposta.status}.`);
  }
  const manifesto: unknown = JSON.parse(await lerCorpoLimitado(resposta));
  if (!ehObjeto(manifesto) || !Array.isArray(manifesto.services)) {
    throw new Error('Manifesto sem a lista de serviços.');
  }
  return manifesto.services;
};

const avaliar = (
  servico: Record<string, unknown>,
  recurso: Recurso,
  vendedor: Vendedor,
  limites: LimitesDaCompra,
): Oferta | MotivoDescarte => {
  const preco = servico.precoReferenciaCentavos;
  if (typeof preco !== 'number' || !Number.isSafeInteger(preco) || preco <= 0) {
    return 'SEM_PRECO_DE_REFERENCIA';
  }
  const bruto = ehObjeto(servico.payment) ? servico.payment : {};
  const pagamento = {
    scheme: textoOuVazio(bruto.scheme),
    network: textoOuVazio(bruto.network),
    asset: textoOuVazio(bruto.asset),
    payTo: textoOuVazio(bruto.payTo),
    amount: textoOuVazio(bruto.amount),
  };
  const problema = conferirTermos(pagamento, vendedor);
  if (problema) return problema;
  if (preco > limites.maxPorConsultaCentavos) return 'ACIMA_DO_TETO_POR_CONSULTA';
  if (preco > limites.saldoCentavos) return 'ACIMA_DO_SALDO';
  return {
    providerId: vendedor.providerId,
    offerId: recurso.offerId,
    url: new URL(recurso.caminho, vendedor.origem).href,
    precoReferenciaCentavos: preco,
    pagamento,
  };
};

/** Menor preço em reais; no empate, menor valor na rede e depois ordem fixa por fornecedor. */
const compararOfertas = (a: Oferta, b: Oferta): number => {
  if (a.precoReferenciaCentavos !== b.precoReferenciaCentavos) {
    return a.precoReferenciaCentavos - b.precoReferenciaCentavos;
  }
  const [valorA, valorB] = [BigInt(a.pagamento.amount), BigInt(b.pagamento.amount)];
  if (valorA !== valorB) return valorA < valorB ? -1 : 1;
  if (a.providerId === b.providerId) return 0;
  return a.providerId < b.providerId ? -1 : 1;
};

/**
 * Consulta os vendedores do cadastro e escolhe a oferta mais barata do produto pedido que caiba
 * no mandato (RF08). A falha de um vendedor não impede a compra em outro.
 */
export const escolherOferta = async (
  produto: Produto,
  vendedores: readonly Vendedor[],
  limites: LimitesDaCompra,
  timeoutMs = DESCOBERTA_TIMEOUT_MS,
): Promise<Escolha> => {
  const resultados = await Promise.all(
    vendedores.map(async (vendedor): Promise<(Oferta | Descarte)[]> => {
      const { providerId } = vendedor;
      const descartar = (motivo: MotivoDescarte): Descarte => ({ providerId, motivo });

      if (!limites.fornecedoresPermitidos.includes(providerId)) {
        return [descartar('FORNECEDOR_FORA_DO_MANDATO')];
      }
      const recurso = vendedor.recursos[produto];
      if (!recurso) return [descartar('PRODUTO_NAO_OFERECIDO')];

      let servicos: unknown[];
      try {
        servicos = await buscarServicos(vendedor.origem, timeoutMs);
      } catch {
        return [descartar('DESCOBERTA_FALHOU')];
      }

      const doProduto = servicos
        .filter(ehObjeto)
        .filter(
          (servico) =>
            servico.offerId === recurso.offerId &&
            servico.path === recurso.caminho &&
            servico.method === 'POST',
        );
      if (doProduto.length === 0) return [descartar('PRODUTO_NAO_OFERECIDO')];

      return doProduto.map((servico) => {
        const avaliada = avaliar(servico, recurso, vendedor, limites);
        return typeof avaliada === 'string' ? descartar(avaliada) : avaliada;
      });
    }),
  );

  const itens = resultados.flat();
  const ofertas = itens.filter((item): item is Oferta => 'url' in item);
  const descartes = itens.filter((item): item is Descarte => 'motivo' in item);
  return { oferta: ofertas.sort(compararOfertas)[0] ?? null, descartes };
};
