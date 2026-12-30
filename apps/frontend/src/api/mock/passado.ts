import { somarDias } from '../../lib/datas';
import type { Resultado, TipoDeProblema, Verificacao } from '../types';
import { PRECO_DA_PESQUISA, idDoBoleto, type BoletoBase } from './semente';

/**
 * Seis meses de histórico fictício, sorteado com semente fixa: é sempre igual.
 * Indicadores, gastos e histórico saem destes mesmos registros, então os números batem entre as telas.
 */

export interface ItemAntigo { fornecedor: string; valorCentavos: number }

export interface DecisaoAntiga {
  tipo: 'decisao'; id: string; dia: string; hora: string; porId: string;
  acao: 'RELEASE' | 'HOLD'; itens: ItemAntigo[]; resultado: Resultado; problemas: string[]; motivo: string | null;
}
export interface CompraAntiga {
  tipo: 'compra'; id: string; dia: string; hora: string; donoId: string;
  fornecedor: string; valorBoletoCentavos: number; porque: string; descoberta: string; codigo: string;
}
export type EventoAntigo = DecisaoAntiga | CompraAntiga;

export interface MesAntigo {
  mes: string; boletos: number; certos: number; gastoCentavos: number;
  problemas: { tipo: TipoDeProblema; valorCentavos: number }[];
}

const EVENTUAIS: [string, number][] = [
  ['Correias Minas', 980], ['Limpeza Clara', 640], ['Gráfica Dois Rios', 1340], ['Parafusos Ideal', 415],
  ['Vidraçaria Luz', 2750], ['Uniformes Vega', 1120], ['Ferramentas Brito', 1980], ['Colas Norte', 730],
  ['Couros Vale', 5230], ['Manutenção Reis', 1500], ['Segurança Alfa', 2100], ['Café da Serra', 310],
];
const NOVAS = [
  'Marcenaria Tavares', 'Etiquetas Lume', 'Feira do Móvel Sul', 'Pinturas Aroeira', 'Guinchos Avante', 'Tapeçaria Nobre',
  'Laminados Capão', 'Fotos Estúdio Nove', 'Rodízios Betel', 'Elevadores Prisma', 'Treinamentos Foco', 'Espelhos Iguaçu',
  'Dobradiças Faro', 'Jardins do Lago', 'Paletes Cunha', 'Som e Luz Eventos', 'Persianas Bela Vista', 'Extintores Guarda',
  'Puxadores Zênite', 'Móveis de Aço Tito', 'Calhas Primavera', 'Bordados Lírio', 'Carretos Andrade', 'Pisos Monte Alto',
];
const FERIADOS = ['2026-09-07', '2026-10-12', '2026-11-02', '2026-11-20', '2026-12-25'];
/** Fechamento de novembro, montado à parte. */
const FECHAMENTO = '2026-11-30';

interface Problema {
  tipo: TipoDeProblema; protegido: number; fornecedor: string; valor: number; porId: string;
  resultado: Resultado; problemas: string[]; motivo: string;
}
const PROBLEMAS: Record<number, Problema[]> = {
  7: [{ tipo: 'valor-a-mais', protegido: 640, fornecedor: 'Transportes Pinhal', valor: 3840, porId: 'mar', resultado: 'Confirmar antes', problemas: ['Valor: R$ 640,00 acima do normal'], motivo: 'O valor combinado era menor' }],
  8: [{ tipo: 'ja-pago', protegido: 2315, fornecedor: 'Couros Vale', valor: 2315, porId: 'jul', resultado: 'Não pagar', problemas: ['Cobrança repetida: este boleto já tinha sido pago'], motivo: 'Já pagamos na semana passada' }],
  9: [{ tipo: 'golpe', protegido: 5480, fornecedor: 'Vidraçaria Luz', valor: 5480, porId: 'raf', resultado: 'Não pagar', problemas: ['Quem recebe: não é a Vidraçaria Luz', 'Banco: não é o banco de sempre', 'Reputação da empresa: aberta há 40 dias e com 9 denúncias'], motivo: 'Liguei, e a Vidraçaria não emitiu este boleto' }],
  10: [
    { tipo: 'nao-pedido', protegido: 890, fornecedor: 'Portal do Lojista', valor: 890, porId: 'mar', resultado: 'Confirmar antes', problemas: ['Cobrança esperada: a compra não está no ERP', 'Quem recebe: vocês nunca pagaram esta empresa'], motivo: 'Ninguém da equipe contratou' },
    { tipo: 'valor-a-mais', protegido: 1120, fornecedor: 'Ferramentas Brito', valor: 3100, porId: 'jul', resultado: 'Confirmar antes', problemas: ['Valor: R$ 1.120,00 acima do normal'], motivo: 'Cobraram uma peça que não veio' },
  ],
};

const centavos = (reais: number) => Math.round(reais * 100);
const doisDigitos = (n: number) => String(n).padStart(2, '0');

export function gerarPassado(boletosDeHoje: BoletoBase[]): { eventos: EventoAntigo[]; meses: MesAntigo[] } {
  let semente = 77;
  const sortear = () => (semente = (semente * 16807) % 2147483647) / 2147483647;
  const escolher = <T,>(lista: T[]): T => lista[Math.floor(sortear() * lista.length)];
  const hora = () => `${doisDigitos(8 + Math.floor(sortear() * 4))}:${doisDigitos(Math.floor(sortear() * 60))}`;
  const pedacoDeCodigo = () => Math.floor(4096 + sortear() * 61000).toString(16);

  const eventos: EventoAntigo[] = [];
  const meses: MesAntigo[] = [];
  let ultimoId = 0;

  const comprar = (dia: string, fornecedor: string, valor: number, porque: string, descoberta: string) => {
    const equipe = dia < '2026-12' ? ['mar', 'jul', 'raf'] : ['mar', 'raf'];
    eventos.push({
      tipo: 'compra', id: `h${++ultimoId}`, dia, donoId: equipe[eventos.length % equipe.length],
      hora: `08:${doisDigitos(Math.floor(sortear() * 9))}`,
      fornecedor, valorBoletoCentavos: centavos(valor), porque, descoberta,
      codigo: `0x${pedacoDeCodigo()}…${pedacoDeCodigo()}`,
    });
  };
  const decidir = (
    dia: string, quando: string, porId: string, acao: 'RELEASE' | 'HOLD', itens: [string, number][],
    extra: { resultado?: Resultado; problemas?: string[]; motivo?: string } = {},
  ) => {
    eventos.push({
      tipo: 'decisao', id: `h${++ultimoId}`, dia, hora: quando, porId, acao,
      itens: itens.map(([fornecedor, valor]) => ({ fornecedor, valorCentavos: centavos(valor) })),
      resultado: extra.resultado ?? 'Pode pagar', problemas: extra.problemas ?? [], motivo: extra.motivo ?? null,
    });
  };

  const recorrentes = boletosDeHoje.filter((b) => b.pagamentosAnteriores.length > 0);

  for (let mes = 7; mes <= 12; mes++) {
    const anoMes = `2026-${doisDigitos(mes)}`;
    const dezembro = mes === 12;
    const ultimoDia = dezembro ? 28 : new Date(Date.UTC(2026, mes, 0)).getUTCDate();
    const equipe = dezembro ? ['mar', 'raf'] : ['mar', 'raf', 'jul'];
    const primeiroEvento = eventos.length;
    const uteis: string[] = [];
    for (let d = 1; d <= ultimoDia; d++) {
      const dia = `${anoMes}-${doisDigitos(d)}`;
      const semana = new Date(Date.parse(dia)).getUTCDay();
      if (semana > 0 && semana < 6 && !FERIADOS.includes(dia) && dia !== FECHAMENTO) uteis.push(dia);
    }

    const porDia: Record<string, [string, number][]> = {};
    const juntar = (dia: string, fornecedor: string, valor: number) => (porDia[dia] ??= []).push([fornecedor, valor]);
    const problemas: MesAntigo['problemas'] = [];
    let boletos = 0;
    let certos = 0;

    const fixos = dezembro
      ? []
      : recorrentes.map((b): [string, number] => [b.fornecedor, b.pagamentosAnteriores[mes - 7].valorCentavos / 100]);
    const valorFixo = (nome: string) => fixos.find(([f]) => f === nome)?.[1] ?? 0;

    if (mes === 11) {
      decidir(FECHAMENTO, '10:35', 'raf', 'RELEASE', fixos);
      comprar(FECHAMENTO, 'Madeireira Paraná', valorFixo('Madeireira Paraná'), 'Fazia um ano da última pesquisa', 'Existe há 18 anos, sem denúncias');
      comprar(FECHAMENTO, 'Aço Forte Perfis', valorFixo('Aço Forte Perfis'), 'O boleto passa de R$ 10.000,00', 'Empresa confiável, sem denúncias');
      decidir(FECHAMENTO, '10:42', 'jul', 'HOLD', [['Ferragens União', 1862.4]], {
        resultado: 'Não pagar', problemas: ['Cobrança repetida: este boleto já tinha sido pago'], motivo: 'Já estava pago, é a segunda via',
      });
      problemas.push({ tipo: 'ja-pago', valorCentavos: 186_240 });
      boletos += 12;
      certos += 11;
    } else {
      for (const [fornecedor, valor] of fixos) {
        const dia = escolher(uteis);
        juntar(dia, fornecedor, valor);
        boletos++;
        certos++;
        if (fornecedor === 'Aço Forte Perfis')
          comprar(dia, fornecedor, valor, 'O boleto passa de R$ 10.000,00', 'Empresa confiável, sem denúncias');
      }
    }

    for (let i = 0; i < (dezembro ? 24 : 27); i++) {
      const [fornecedor, base] = escolher(EVENTUAIS);
      const valor = Math.round(base * (0.9 + sortear() * 0.2) * 100) / 100;
      juntar(escolher(uteis), fornecedor, valor);
      boletos++;
      certos++;
    }

    for (let i = 0; i < 4; i++) {
      const fornecedor = NOVAS[(mes - 7) * 4 + i];
      const valor = Math.round((300 + sortear() * 2600) * 100) / 100;
      const dia = escolher(uteis);
      const comAviso = i === 0 && mes % 2 === 0;
      const descoberta = comAviso ? 'Existe há 8 meses, com 1 denúncia' : `Existe há ${3 + Math.floor(sortear() * 20)} anos, sem denúncias`;
      comprar(dia, fornecedor, valor, 'Vocês nunca pagaram esta empresa', descoberta);
      boletos++;
      if (comAviso) {
        decidir(dia, hora(), escolher(equipe), 'RELEASE', [[fornecedor, valor]], {
          resultado: 'Confirmar antes',
          problemas: ['Quem recebe: vocês nunca pagaram esta empresa', 'Reputação da empresa: aberta há 8 meses e com 1 denúncia'],
          motivo: escolher(['Confirmei por telefone com o fornecedor', 'O gerente confirmou a compra']),
        });
      } else {
        certos++;
        juntar(dia, fornecedor, valor);
      }
    }

    for (const p of PROBLEMAS[mes] ?? []) {
      const dia = escolher(uteis);
      boletos++;
      problemas.push({ tipo: p.tipo, valorCentavos: centavos(p.protegido) });
      if (p.tipo === 'golpe')
        comprar(dia, p.fornecedor, p.valor, 'O CNPJ era diferente do de sempre', 'Empresa aberta há 40 dias, com 9 denúncias');
      decidir(dia, hora(), p.porId, 'HOLD', [[p.fornecedor, p.valor]], p);
    }

    for (const [dia, itens] of Object.entries(porDia)) {
      const corte = itens.length > 2 && sortear() < 0.4 ? 1 : 0;
      if (corte) decidir(dia, hora(), escolher(equipe), 'RELEASE', itens.slice(0, corte));
      decidir(dia, hora(), escolher(equipe), 'RELEASE', itens.slice(corte));
    }

    const compras = eventos.slice(primeiroEvento).filter((e) => e.tipo === 'compra').length;
    meses.push({ mes: anoMes, boletos, certos, problemas, gastoCentavos: compras * PRECO_DA_PESQUISA });
  }
  return { eventos, meses };
}

// ---------- Remontar um boleto antigo a partir da decisão ----------

const embaralhar = (texto: string): number => {
  let h = 7;
  for (const c of texto) h = (h * 31 + c.charCodeAt(0)) % 99_999_989;
  return h;
};

const TIPO_PELO_ROTULO: Record<string, Verificacao['tipo']> = {
  'Quem recebe': 'recebedor', Banco: 'banco', 'Reputação da empresa': 'reputacao',
  Valor: 'valor', 'Cobrança esperada': 'cobranca', 'Cobrança repetida': 'repetido',
};

export function remontarBoleto(
  decisao: DecisaoAntiga, posicao: number, compra: CompraAntiga | undefined, boletosDeHoje: BoletoBase[],
): BoletoBase {
  const { fornecedor, valorCentavos } = decisao.itens[posicao];
  const conhecido = boletosDeHoje.find((b) => b.fornecedor === fornecedor);
  const sorte = embaralhar(`${decisao.id}:${posicao}${fornecedor}`);
  const tem = (inicio: string) => decisao.problemas.some((p) => p.startsWith(inicio));
  const golpe = tem('Quem recebe: não é');
  const empresaNova = tem('Quem recebe: vocês nunca') || !!compra?.porque.includes('nunca pagaram');

  const cnpjInventado = (nome: string) => {
    const n = String(embaralhar(nome)).padStart(8, '1');
    return `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5)}/0001-00`;
  };
  const recebedorDeHoje = conhecido?.verificacoes.find((v) => v.tipo === 'recebedor')?.comparacao?.esperado.valor;
  const bancoDeHoje = conhecido?.verificacoes.find((v) => v.tipo === 'banco')?.comparacao?.esperado.valor;
  const cnpjCerto = recebedorDeHoje ?? conhecido?.cnpj ?? cnpjInventado(fornecedor);
  const bancoCerto = bancoDeHoje ?? conhecido?.banco ?? ['001', '033', '104', '237', '341', '756'][embaralhar(fornecedor) % 6];
  const cnpj = golpe ? cnpjInventado(`${fornecedor} falso`) : cnpjCerto;
  const banco = tem('Banco: não') ? '403' : bancoCerto;

  const ruins = decisao.problemas.map((p): Verificacao => {
    const corte = p.indexOf(': ');
    const tipo = TIPO_PELO_ROTULO[p.slice(0, corte)];
    const resumo = p[corte + 2].toUpperCase() + p.slice(corte + 3);
    const base: Verificacao = { tipo, resumo, situacao: decisao.resultado === 'Não pagar' ? 'problema' : 'atencao' };
    if (tipo === 'recebedor')
      return golpe
        ? { ...base, comparacao: { noBoleto: { rotulo: 'CNPJ neste boleto', valor: cnpj }, esperado: { rotulo: `CNPJ da ${fornecedor}`, valor: cnpjCerto } } }
        : { ...base, nota: `O CNPJ ${cnpj} não estava no cadastro de fornecedores.` };
    if (tipo === 'banco')
      return { ...base, comparacao: { noBoleto: { rotulo: 'Banco neste boleto', valor: banco }, esperado: { rotulo: 'Banco que vocês sempre pagaram', valor: bancoCerto } } };
    return base;
  });

  const ok = (tipo: Verificacao['tipo'], resumo: string): Verificacao => ({ tipo, resumo, situacao: 'ok' });
  const bons: Verificacao[] = [
    empresaNova
      ? ok('recebedor', 'Empresa nova, sem problema na pesquisa')
      : { ...ok('recebedor', 'É o fornecedor de sempre'), comparacao: { noBoleto: { rotulo: 'CNPJ neste boleto', valor: cnpj }, esperado: { rotulo: 'CNPJ que vocês sempre pagaram', valor: cnpjCerto } } },
    ok('banco', empresaNova ? `Primeiro pagamento, banco ${banco}` : `É o banco de sempre, ${banco}`),
    ...(compra ? [ok('reputacao', compra.descoberta)] : []),
    ok('valor', empresaNova ? 'Sem pagamentos antigos para comparar' : 'Parecido com os outros meses'),
    ok('cobranca', 'Vocês já esperavam esta cobrança'),
    ok('repetido', 'Este boleto ainda não tinha sido pago'),
  ];
  const repetido = ruins.some((r) => r.tipo === 'repetido');
  const semConflito = bons.filter((b) => !ruins.some((r) => r.tipo === b.tipo) && !(repetido && b.tipo === 'cobranca'));

  const aMais = decisao.problemas.find((p) => p.startsWith('Valor: '))?.match(/R\$\s?([\d.,]+)/)?.[1];
  const excesso = aMais ? centavos(Number(aMais.replace(/\./g, '').replace(',', '.'))) : 0;
  let titulo = 'Primeira cobrança desta empresa';
  if (decisao.resultado === 'Pode pagar') titulo = 'Estava tudo certo com este boleto';
  else if (golpe) titulo = 'Este boleto parece golpe';
  else if (repetido) titulo = 'Este boleto já tinha sido pago';
  else if (excesso) titulo = 'O valor veio mais alto que o normal';
  else if (tem('Cobrança esperada')) titulo = 'A compra não estava no ERP';

  const vencimento = somarDias(decisao.dia, 1 + (sorte % 6));
  const documento = doisDigitos(40 + (sorte % 8)) + String(sorte % 10_000).padStart(4, '0');
  return {
    id: idDoBoleto(banco, valorCentavos, vencimento, documento, cnpj),
    fornecedor, cnpj, banco, valorCentavos, vencimento, numeroDocumento: documento,
    resultado: decisao.resultado, resumo: titulo, titulo, explicacao: `${titulo}.`,
    verificacoes: [...ruins, ...semConflito],
    pagamentosAnteriores: [],
    mediaCentavos: excesso ? valorCentavos - excesso : null,
    incluidoPor: null,
    compra: null,
  };
}
