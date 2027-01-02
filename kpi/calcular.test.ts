// Uso: npm exec --prefix apps/buyer-core -- tsx --test kpi/calcular.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import base from './base-simulada.json';
import amostra from './boletos.json';
import { classificar, custoPorBoleto, FORMAS, HIPOTESES } from './calcular';

const perto = (obtido: number, esperado: number, nome: string) =>
  assert.ok(Math.abs(obtido - esperado) < 0.01, `${nome}: ${obtido}, esperado ${esperado}`);

test('a conferência manual custa R$ 7,21, como em docs/kpi-hipoteses.md', () => {
  assert.equal(Math.round(HIPOTESES.conferenciaCentavos), 721);
});

test('custo de um caso pequeno, feito à mão', () => {
  const caso = (golpe: boolean, valorCentavos: number, resultado: string, consulta: number) => ({
    linhaDigitavel: '', grupo: '', golpe, valorCentavos,
    formas: Object.fromEntries(FORMAS.map((f) => [f, { resultado, consulta }])),
  }) as Awaited<ReturnType<typeof classificar>>[number];
  const c = custoPorBoleto(
    [caso(false, 5000, 'Pode pagar', 0), caso(false, 5000, 'Confirmar antes', 36), caso(true, 100_000, 'Confirmar antes', 36), caso(true, 100_000, 'Não pagar', 0)],
    'Confere',
    0.1,
  );
  perto(c.perdas, 2500, 'perdas'); // 10% de golpes x metade em "Confirmar antes" x metade que passa x R$ 1.000
  perto(c.consultas, 18, 'consultas'); // metade dos boletos x R$ 0,36
  perto(c.pessoa, 0.55 * HIPOTESES.conferenciaCentavos, 'pessoa');
  perto(c.legitimosRetidos, 0.45, 'retidos');
});

test('sem verificação, a perda é a taxa de golpes vezes o valor médio', async () => {
  const c = custoPorBoleto(await classificar(), 'Sem verificação');
  assert.ok(Math.abs(c.total - 175.9) < 0.1, String(c.total));
});

test('consultar quem a conferência grátis já resolveu não muda nenhum resultado', async () => {
  const risco = new Map(base.consultas.map((c) => [c.cnpj, c]));
  const recebe = new Map(base.recipients.map((r) => [r.linhaDigitavel, r.cnpjQueRecebe]));
  (await classificar()).forEach((b, i) => {
    const consulta = risco.get(recebe.get(amostra[i].linhaDigitavel) ?? '');
    if (b.formas['Só a conferência grátis'].resultado === 'Pode pagar') {
      assert.deepEqual([consulta?.basica.riskLevel, consulta?.completa.riskLevel], ['low', 'low']);
    }
  });
});
