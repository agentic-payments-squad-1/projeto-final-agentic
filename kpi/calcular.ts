// Compara as quatro formas de trabalho nos mesmos 200 boletos (docs/REQUISITOS.md, seção 9).
// Uso: npm exec --prefix apps/buyer-core -- tsx kpi/calcular.ts
// Números de entrada: docs/kpi-hipoteses.md. Ainda sem AWS, modelo de linguagem e taxas.
import { InMemoryBuyerRepository } from '../apps/buyer-core/src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../apps/buyer-core/src/repositories/in-memory-recipient-lookup';
import { createAnalyzeBoletoService } from '../apps/buyer-core/src/services/analyze-boleto';
import { BUSINESS_RULES, type PaidVerificationPort } from '../apps/buyer-core/src/triage';
import amostra from './boletos.json';
import base from './base-simulada.json';
import gabarito from './gabarito.json';

export const HIPOTESES = {
  golpesPorBoleto: 1 / 1000,
  precoCentavos: { basic: 36, full: 1403 },
  // R$ 5.598 por mês, 70% de encargos, 220 horas, 10 minutos por conferência.
  conferenciaCentavos: (559_800 * 1.7) / 220 / 6,
  golpesQueAPessoaDescobre: 0.5,
};

export const FORMAS = ['Sem verificação', 'Só a conferência grátis', 'Verificar todos', 'Confere'] as const;
export type Forma = (typeof FORMAS)[number];

const TENANT = 'empresa-kpi';
const consultas = new Map(base.consultas.map((c) => [c.cnpj, c]));

const consultar: PaidVerificationPort = {
  verify: async ({ cnpj, queryType }) => {
    const consulta = consultas.get(cnpj);
    if (!consulta) throw new Error(`CNPJ sem consulta: ${cnpj}`);
    const { riskLevel } = queryType === 'full' ? consulta.completa : consulta.basica;
    return {
      dossier: { cnpj, riskLevel: riskLevel as 'low' | 'high' },
      costCentavos: HIPOTESES.precoCentavos[queryType],
    };
  },
};

const triar = (boleto: (typeof amostra)[number], paidVerification?: PaidVerificationPort) =>
  // Um serviço por boleto: sem cache, cada boleto pesa sozinho e a ordem não muda o resultado.
  createAnalyzeBoletoService({
    repository: new InMemoryBuyerRepository(base),
    recipientLookup: new InMemoryRecipientLookup(base.recipients),
    clock: () => new Date('2026-12-30T12:00:00Z'),
    paidVerification,
  })(TENANT, boleto);

const precoPeloValor = (valorCentavos: number) =>
  HIPOTESES.precoCentavos[valorCentavos >= BUSINESS_RULES.highValueThresholdCentavos ? 'full' : 'basic'];

/** Passa cada boleto pela triagem do Buyer: resultado e gasto com consulta em cada forma. */
export async function classificar() {
  return Promise.all(
    amostra.map(async (boleto, i) => {
      const gratis = await triar(boleto);
      const confere = await triar(boleto, consultar);
      return {
        ...gabarito[i],
        valorCentavos: boleto.valorCentavos,
        formas: {
          'Sem verificação': { resultado: 'Pode pagar', consulta: 0 },
          'Só a conferência grátis': { resultado: gratis.decisao, consulta: 0 },
          // Consultar quem já passou de graça não muda o resultado nesta amostra, só o gasto.
          'Verificar todos': { resultado: confere.decisao, consulta: precoPeloValor(boleto.valorCentavos) },
          Confere: { resultado: confere.decisao, consulta: confere.verificacaoPaga.custoCentavos },
        } satisfies Record<Forma, { resultado: string; consulta: number }>,
      };
    }),
  );
}

export type Classificado = Awaited<ReturnType<typeof classificar>>[number];

/** Custo médio por boleto, em centavos, com os golpes da amostra ajustados para a taxa informada. */
export function custoPorBoleto(classificados: Classificado[], forma: Forma, taxa = HIPOTESES.golpesPorBoleto) {
  const golpes = classificados.filter((b) => b.golpe).length;
  const total = { perdas: 0, consultas: 0, pessoa: 0, legitimosRetidos: 0 };
  for (const b of classificados) {
    const { resultado, consulta } = b.formas[forma];
    const peso = b.golpe ? taxa / golpes : (1 - taxa) / (classificados.length - golpes);
    const retido = resultado !== 'Pode pagar';
    const chanceDePagar =
      resultado === 'Não pagar' ? 0 : retido ? 1 - HIPOTESES.golpesQueAPessoaDescobre : 1;
    if (b.golpe) total.perdas += peso * b.valorCentavos * chanceDePagar;
    if (!b.golpe && retido) total.legitimosRetidos += peso;
    if (retido) total.pessoa += peso * HIPOTESES.conferenciaCentavos;
    total.consultas += peso * consulta;
  }
  return { ...total, total: total.perdas + total.consultas + total.pessoa };
}

async function principal() {
  const classificados = await classificar();
  const reais = (centavos: number) => (centavos / 100).toFixed(2);
  const contagem: Record<string, Record<string, number>> = {};
  for (const b of classificados) {
    for (const forma of FORMAS.slice(1)) {
      const linha = (contagem[`${b.grupo} | ${forma}`] ??= { 'Pode pagar': 0, 'Confirmar antes': 0, 'Não pagar': 0 });
      linha[b.formas[forma].resultado] += 1;
    }
  }
  console.log('Resultado dos 200 boletos');
  console.table(contagem);
  for (const [nome, taxa] of [['1 em 5.000', 1 / 5000], ['1 em 1.000', 1 / 1000], ['1 em 100', 1 / 100]] as const) {
    console.log(`\nCusto por boleto em R$, com ${nome} golpe`);
    console.table(
      Object.fromEntries(
        FORMAS.map((forma) => {
          const c = custoPorBoleto(classificados, forma, taxa);
          return [forma, {
            perdas: reais(c.perdas),
            consultas: reais(c.consultas),
            pessoa: reais(c.pessoa),
            total: reais(c.total),
            'legítimos retidos por 1.000': (c.legitimosRetidos * 1000).toFixed(0),
          }];
        }),
      ),
    );
  }
}

if (process.argv[1]?.endsWith('calcular.ts')) void principal();
