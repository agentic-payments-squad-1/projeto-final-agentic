// Uso: npm exec --prefix apps/buyer-core -- tsx --test kpi/viabilidade.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { classificar, FORMAS } from './calcular';
import { custoCompleto, IMPLANTACAO_CENTAVOS, operacao, taxaDeEquilibrio } from './viabilidade';

const classificados = classificar();

test('operação do Confere bate com a conta feita à mão para 1.000 boletos', async () => {
  const { aws, ia, taxas } = operacao(await classificados, 'Confere', 1000, 0);
  // Fixo: 2 segredos, 5 pessoas e 1 GB de site. Variável: API e Lambda, DynamoDB e logs.
  const dolares = 0.8 + 0.075 + 0.15 + 20_000 * (1.2e-6 + 0.25 * 0.0000133334) + 50_000 * 0.75e-6 + 0.2 * 0.53;
  assert.ok(Math.abs(aws * 1000 - dolares * 569) < 0.01, String(aws));
  // 100 decisões: 14.000 tokens de entrada, 1.800 de saída e 18 partes no Guardrail em cada uma.
  assert.ok(Math.abs(ia * 1000 - 100 * (0.0154 + 0.0099 + 0.0054) * 569) < 0.01, String(ia));
  assert.ok(Math.abs(taxas * 1000 - 100 * 0.001 * 569) < 0.01, String(taxas));
});

test('no ponto de equilíbrio os custos são iguais, e acima dele o Confere ganha', async () => {
  const c = await classificados;
  for (const outra of FORMAS.slice(0, 2)) {
    const taxa = taxaDeEquilibrio(c, outra);
    const diferenca = (t: number) => custoCompleto(c, outra, t).total - custoCompleto(c, 'Confere', t).total;
    assert.ok(Math.abs(diferenca(taxa)) < 1e-6, outra);
    assert.ok(diferenca(taxa * 1.1) > 0 && diferenca(taxa * 0.9) < 0, outra);
  }
});

test('implantação: 80 horas a cerca de R$ 65,78', () => {
  assert.equal(Math.round(IMPLANTACAO_CENTAVOS / 80), 6578);
});
