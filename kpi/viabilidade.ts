// Soma AWS, modelo de linguagem, taxas e implantação às quatro formas e acha o ponto de equilíbrio.
// Uso: npm exec --prefix apps/buyer-core -- tsx kpi/viabilidade.ts
import { classificar, custoPorBoleto, FORMAS, HIPOTESES, type Classificado, type Forma } from './calcular';

/** Dólar médio de dezembro de 2026, cotação de venda (Banco Central, PTAX). */
const DOLAR = 5.69;

/** Em dólares, us-east-1, sem descontar faixas gratuitas. Tabelas públicas da AWS, lidas em 2027-01-02. */
const PRECOS = {
  apiGatewayPedido: 1 / 1e6,
  lambdaPedido: 0.2 / 1e6,
  lambdaGbSegundo: 0.0000133334,
  dynamoEscrita: 0.625 / 1e6,
  dynamoLeitura: 0.125 / 1e6,
  logsGb: 0.5 + 0.03,
  segredoMes: 0.4,
  cognitoPessoaMes: 0.015,
  amplifyGb: 0.15,
  haikuEntrada: 1.1 / 1e6,
  haikuSaida: 5.5 / 1e6,
  guardrailUnidade: 0.0003,
  /** Facilitador x402 da Coinbase, por liquidação, já fora da faixa gratuita. */
  liquidacao: 0.001,
};

/** Suposições de uso, sem fonte. Foram escritas antes desta conta, com folga. */
export const USO = {
  boletosPorMes: 1000,
  pessoas: 5,
  siteGbMes: 1,
  porBoleto: { pedidos: 20, segundosPorPedido: 1, escritas: 50, leituras: 50, logsKb: 200 },
  /** Uma decisão do agente por boleto suspeito e duas perguntas no chat para cada uma. */
  decisao: { entrada: 6000, saida: 800 },
  pergunta: { entrada: 4000, saida: 500 },
  perguntasPorDecisao: 2,
  /** Partes de 1.000 caracteres que passam pelo Guardrail em cada decisão ou pergunta. */
  guardrailUnidades: 6,
  implantacaoHoras: 80,
};

/** R$ 8.512,52 por mês (Portal Salário, lido em 2027-01-02), 70% de encargos e 220 horas. */
const HORA_DESENVOLVEDOR_CENTAVOS = (851_252 * 1.7) / 220;
export const IMPLANTACAO_CENTAVOS = USO.implantacaoHoras * HORA_DESENVOLVEDOR_CENTAVOS;

const centavos = (dolares: number) => dolares * DOLAR * 100;

const awsPorBoleto = () => {
  const { pedidos, segundosPorPedido, escritas, leituras, logsKb } = USO.porBoleto;
  const lambda = PRECOS.lambdaPedido + segundosPorPedido * 0.25 * PRECOS.lambdaGbSegundo;
  return centavos(
    pedidos * (PRECOS.apiGatewayPedido + lambda) +
      escritas * PRECOS.dynamoEscrita +
      leituras * PRECOS.dynamoLeitura +
      (logsKb / 1e6) * PRECOS.logsGb,
  );
};

const iaPorDecisao = () => {
  const { decisao, pergunta, perguntasPorDecisao: n, guardrailUnidades } = USO;
  return centavos(
    (decisao.entrada + n * pergunta.entrada) * PRECOS.haikuEntrada +
      (decisao.saida + n * pergunta.saida) * PRECOS.haikuSaida +
      (1 + n) * guardrailUnidades * PRECOS.guardrailUnidade,
  );
};

/** Operação por boleto, em centavos. Só o Buyer: a AWS do vendedor já está no preço da consulta. */
export function operacao(classificados: Classificado[], forma: Forma, boletosPorMes: number, taxa: number) {
  if (forma === 'Sem verificação') return { aws: 0, ia: 0, taxas: 0 };
  const golpes = classificados.filter((b) => b.golpe).length;
  const comprados = classificados.reduce((total, b) => {
    const peso = b.golpe ? taxa / golpes : (1 - taxa) / (classificados.length - golpes);
    return b.formas[forma].consulta > 0 ? total + peso : total;
  }, 0);
  // Os dois segredos (mandato e carteira) só existem para quem compra consulta.
  const segredos = forma === 'Só a conferência grátis' ? 0 : 2 * PRECOS.segredoMes;
  const fixo = centavos(segredos + USO.pessoas * PRECOS.cognitoPessoaMes + USO.siteGbMes * PRECOS.amplifyGb);
  return {
    aws: fixo / boletosPorMes + awsPorBoleto(),
    ia: forma === 'Confere' ? comprados * iaPorDecisao() : 0,
    taxas: comprados * centavos(PRECOS.liquidacao),
  };
}

export function custoCompleto(
  classificados: Classificado[],
  forma: Forma,
  taxa = HIPOTESES.golpesPorBoleto,
  boletosPorMes = USO.boletosPorMes,
) {
  const custo = custoPorBoleto(classificados, forma, taxa);
  const { aws, ia, taxas } = operacao(classificados, forma, boletosPorMes, taxa);
  return { ...custo, aws, ia, taxas, total: custo.total + aws + ia + taxas };
}

/** Taxa de golpes em que o Confere empata com a outra forma. O custo cresce em linha reta com a taxa. */
export function taxaDeEquilibrio(classificados: Classificado[], outra: Forma, boletosPorMes = USO.boletosPorMes) {
  const ganho = (taxa: number) =>
    custoCompleto(classificados, outra, taxa, boletosPorMes).total -
    custoCompleto(classificados, 'Confere', taxa, boletosPorMes).total;
  return -ganho(0) / (ganho(1) - ganho(0));
}

async function principal() {
  const c = await classificar();
  const reais = (v: number, casas = 2) => (v / 100).toFixed(casas);
  for (const um of [5000, 1000, 500, 100]) {
    console.log(`\nCusto por boleto em R$, com 1 golpe em ${um} e ${USO.boletosPorMes} boletos por mês`);
    console.table(
      Object.fromEntries(
        FORMAS.map((forma) => {
          const { perdas, consultas, pessoa, aws, ia, taxas, total } = custoCompleto(c, forma, 1 / um);
          return [forma, {
            perdas: reais(perdas), consultas: reais(consultas), pessoa: reais(pessoa),
            aws: reais(aws, 4), ia: reais(ia, 4), taxas: reais(taxas, 4), total: reais(total),
          }];
        }),
      ),
    );
  }
  const op = operacao(c, 'Confere', USO.boletosPorMes, HIPOTESES.golpesPorBoleto);
  console.log(`\nOperação do Confere por mês: AWS R$ ${reais(op.aws * USO.boletosPorMes)}, IA R$ ${reais(op.ia * USO.boletosPorMes)}, taxas R$ ${reais(op.taxas * USO.boletosPorMes)}`);
  for (const volume of [100, 1000, 10_000]) {
    for (const outra of FORMAS.slice(0, 2)) {
      const umEm = Math.round(1 / taxaDeEquilibrio(c, outra, volume));
      console.log(`${volume} boletos por mês: o Confere ganha de "${outra}" a partir de 1 golpe em ${umEm}`);
    }
  }
  const ganho = custoCompleto(c, 'Sem verificação').total - custoCompleto(c, 'Confere').total;
  console.log(`Implantação: R$ ${reais(IMPLANTACAO_CENTAVOS)}. Contra não verificar, volta em ${(IMPLANTACAO_CENTAVOS / (ganho * USO.boletosPorMes)).toFixed(1)} meses`);
}

if (process.argv[1]?.endsWith('viabilidade.ts')) void principal();
