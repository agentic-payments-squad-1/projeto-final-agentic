// Uso: node --test kpi/gerar-amostra.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseLinhaDigitavel } from '../apps/buyer-core/src/parser/febraban.ts';
import { gerarAmostra, HOJE, VALOR_MEDIO_CENTAVOS } from './gerar-amostra.ts';

const { boletos, gabarito, baseSimulada } = gerarAmostra();
const ler = (nome: string) => JSON.parse(readFileSync(new URL(nome, import.meta.url), 'utf8'));
const doGrupo = (grupo: string) => boletos.filter((_, i) => gabarito[i].grupo === grupo);
const consulta = (cnpj: unknown) => baseSimulada.consultas.find((c) => c.cnpj === cnpj);

test('os arquivos salvos são os que o script gera', () => {
  assert.deepEqual(ler('boletos.json'), boletos);
  assert.deepEqual(ler('gabarito.json'), gabarito);
  assert.deepEqual(ler('base-simulada.json'), baseSimulada);
});

test('tem 200 boletos únicos, na composição combinada', () => {
  assert.equal(new Set(boletos.map((b) => b.linhaDigitavel)).size, 200);
  const esperado = {
    'legitimo-normal': 144,
    'legitimo-suspeito': 16,
    'beneficiario-trocado': 20,
    'empresa-laranja': 12,
    'cobranca-indevida': 8,
  };
  for (const [grupo, quantidade] of Object.entries(esperado)) assert.equal(doGrupo(grupo).length, quantidade, grupo);
});

test('legítimos e cada tipo de golpe têm valor médio perto de R$ 1.759', () => {
  const grupos = [
    boletos.filter((_, i) => !gabarito[i].golpe),
    ...['beneficiario-trocado', 'empresa-laranja', 'cobranca-indevida'].map(doGrupo),
  ];
  for (const grupo of grupos) {
    const media = grupo.reduce((total, b) => total + Number(b.valorCentavos), 0) / grupo.length;
    assert.ok(Math.abs(media / VALOR_MEDIO_CENTAVOS - 1) < 0.05, `média ${media}`);
  }
});

test('consultas respeitam a divisão 7/4/1 das laranjas e os 2 alarmes falsos', () => {
  const riscos = doGrupo('empresa-laranja').map((b) => consulta(b.beneficiarioCnpj));
  assert.equal(riscos.filter((r) => r?.basica.riskLevel === 'high').length, 7);
  assert.equal(riscos.filter((r) => r?.completa.riskLevel === 'high').length, 11);
  const suspeitos = doGrupo('legitimo-suspeito').map((b) => consulta(b.beneficiarioCnpj));
  assert.equal(suspeitos.filter((r) => r?.basica.riskLevel === 'high').length, 2);
  assert.equal(suspeitos.filter((r) => r?.completa.riskLevel === 'high').length, 2);
});

test('o parser do buyer aceita os 200 boletos, com os mesmos dados', () => {
  for (const b of boletos) {
    const lido = parseLinhaDigitavel(String(b.linhaDigitavel), { referenceDate: HOJE });
    assert.deepEqual(lido.errors, []);
    const { bancoCodigo, valorCentavos, vencimento } = lido;
    assert.deepEqual(
      { bancoCodigo, valorCentavos, vencimento },
      { bancoCodigo: b.bancoCodigo, valorCentavos: b.valorCentavos, vencimento: b.vencimento },
    );
  }
});

test('nenhum CNPJ tem dígito verificador válido', () => {
  const digito = (texto: string) => {
    const pesos = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2].slice(-texto.length);
    const resto = pesos.reduce((total, peso, i) => total + peso * Number(texto[i]), 0) % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const valido = (cnpj: string) => {
    const primeiro = digito(cnpj.slice(0, 12));
    return cnpj.endsWith(`${primeiro}${digito(cnpj.slice(0, 12) + primeiro)}`);
  };
  assert.ok(valido('11222333000181'), 'a conta reconhece um CNPJ válido');
  for (const { cnpj } of baseSimulada.consultas) assert.ok(!valido(cnpj), cnpj);
});

test('o dossiê completo traz os campos do RF10', () => {
  for (const { basica, completa } of baseSimulada.consultas) {
    assert.deepEqual(Object.keys(completa), ['abertura', 'situacao', 'ramo', 'trocaRecenteDeSocios', 'denuncias', 'riskLevel']);
    assert.ok(completa.ramo);
    assert.equal(completa.abertura, basica.abertura);
  }
});

test('o que o agente vê não revela o gabarito', () => {
  const campos = ['source', 'linhaDigitavel', 'beneficiarioNome', 'beneficiarioCnpj', 'bancoCodigo', 'valorCentavos', 'vencimento', 'categoriaServico'];
  for (const b of boletos) assert.deepEqual(Object.keys(b), campos);
  assert.doesNotMatch(JSON.stringify({ boletos, baseSimulada }), /golpe|laranja|legitimo|trocado|indevida/i);
});
