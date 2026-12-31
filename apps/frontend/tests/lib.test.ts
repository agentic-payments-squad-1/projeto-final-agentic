import { dataRelativa, diaDeLista, diaEMes, somarDias } from '../src/lib/datas';
import { formatarReais, formatarReaisCurto } from '../src/lib/dinheiro';
import { formatarLinhaDigitavel, lerLinhaDigitavel, montarLinhaDigitavel } from '../src/lib/linhaDigitavel';
import { numerosDaPaginacao } from '../src/features/registros/Lista';

describe('dinheiro', () => {
  it.each([[0, 'R$ 0,00'], [5, 'R$ 0,05'], [186240, 'R$ 1.862,40'], [123456789, 'R$ 1.234.567,89'], [-400, '-R$ 4,00']])('%i centavos', (centavos, texto) => {
    expect(formatarReais(centavos).replace(/\u00a0/g, ' ')).toBe(texto);
  });
  it('arredonda para reais inteiros nos gráficos', () => {
    expect(formatarReaisCurto(637440).replace(/\u00a0/g, ' ')).toBe('R$ 6.374');
  });
});

describe('datas', () => {
  it.each([['2026-12-29', 'Hoje'], ['2026-12-30', 'Amanhã'], ['2027-01-05', 'Em 7 dias'], ['2026-12-28', 'Ontem'], ['2026-12-26', 'Há 3 dias']])('%s é %s', (dia, texto) => {
    expect(dataRelativa(dia)).toBe(texto);
  });
  it('vira mês e ano sem errar o dia', () => {
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(diaEMes('2027-01-05')).toBe('5 de janeiro');
    expect(diaDeLista('2025-07-02')).toBe('2 jul 2025');
  });
});

describe('linha digitável', () => {
  const dados = { banco: '237', valorCentavos: 186240, vencimento: '2026-12-30', campoLivre: '0048111922041700010' };
  const linha = montarLinhaDigitavel(dados);

  it('lê banco, valor e vencimento, com ou sem pontos', () => {
    const esperado = { situacao: 'ok', banco: '237', valorCentavos: 186240, vencimento: '2026-12-30' };
    expect(lerLinhaDigitavel(linha)).toEqual(esperado);
    expect(lerLinhaDigitavel(formatarLinhaDigitavel(linha))).toEqual(esperado);
  });
  it('percebe qualquer número trocado', () => {
    for (let i = 0; i < 47; i++) {
      const trocada = linha.slice(0, i) + ((Number(linha[i]) + 1) % 10) + linha.slice(i + 1);
      expect(lerLinhaDigitavel(trocada).situacao, `posição ${i}`).toBe('erro');
    }
  });
  it('explica o que falta', () => {
    expect(lerLinhaDigitavel('').situacao).toBe('vazia');
    expect(lerLinhaDigitavel(linha.slice(0, 40))).toEqual({ situacao: 'incompleta', mensagem: 'Faltam 7 números.' });
    expect(lerLinhaDigitavel(linha + '0').situacao).toBe('erro');
  });
});

it('resume a paginação longa', () => {
  expect(numerosDaPaginacao(3, 1)).toEqual([1, 2, 3]);
  expect(numerosDaPaginacao(12, 6)).toEqual([1, null, 5, 6, 7, null, 12]);
});
