import { describe, expect, it } from 'vitest';
import {
  buildLinhaDigitavel,
  decodeDueDateFactor,
  parseLinhaDigitavel,
} from '../src/parser/febraban';

const KNOWN_VALID_LINE = '00190500954014481606906809350314337370000000100';
const FORMATTED_KNOWN_LINE = '00190.50095 40144.816069 06809.350314 3 37370000000100';

describe('parseLinhaDigitavel - linha bancária de 47 dígitos', () => {
  it('extrai banco, valor, vencimento e valida os DVs de uma linha conhecida', () => {
    const parsed = parseLinhaDigitavel(KNOWN_VALID_LINE, { referenceDate: '2010-01-01' });

    expect(parsed.valid).toBe(true);
    expect(parsed.errors).toEqual([]);
    expect(parsed.bancoCodigo).toBe('001');
    expect(parsed.moeda).toBe('9');
    expect(parsed.valorCentavos).toBe(100);
    expect(parsed.fatorVencimento).toBe(3737);
    expect(parsed.vencimento).toBe('2007-12-31');
    expect(parsed.campoLivre).toBe('0500940144816060680935031');
    expect(parsed.dvGeral).toBe('3');
    expect(parsed.dvGeralCalculado).toBe('3');
  });

  it('aceita a linha formatada com pontos e espaços', () => {
    const parsed = parseLinhaDigitavel(FORMATTED_KNOWN_LINE, { referenceDate: '2010-01-01' });

    expect(parsed.valid).toBe(true);
    expect(parsed.linhaDigitavel).toBe(KNOWN_VALID_LINE);
    expect(parsed.bancoCodigo).toBe('001');
    expect(parsed.valorCentavos).toBe(100);
  });

  it('aplica o rollover de 2025: fator 1000 vira 22/02/2025 no ciclo novo', () => {
    const linha = buildLinhaDigitavel({
      bancoCodigo: '001',
      campoLivre: '0000000000000000000000001',
      fatorVencimento: 1000,
      valorCentavos: 12345,
    });

    const parsed = parseLinhaDigitavel(linha, { referenceDate: '2026-12-30' });

    expect(parsed.valid).toBe(true);
    expect(parsed.fatorVencimento).toBe(1000);
    expect(parsed.vencimento).toBe('2025-02-22');
    expect(parsed.valorCentavos).toBe(12345);
  });

  it('mantém fator 9999 como 21/02/2025 (último dia do ciclo antigo)', () => {
    const linha = buildLinhaDigitavel({
      bancoCodigo: '237',
      campoLivre: '0000000000000000000000002',
      fatorVencimento: 9999,
      valorCentavos: 50000,
    });

    const parsed = parseLinhaDigitavel(linha, { referenceDate: '2026-12-30' });

    expect(parsed.valid).toBe(true);
    expect(parsed.vencimento).toBe('2025-02-21');
  });

  it('decodifica fator 1583 no ciclo atual como 28/09/2026', () => {
    expect(decodeDueDateFactor(1583, '2026-12-30')).toBe('2026-09-28');
  });

  it('trata fator 0000 como boleto sem vencimento definido', () => {
    const linha = buildLinhaDigitavel({
      bancoCodigo: '001',
      campoLivre: '0000000000000000000000003',
      fatorVencimento: 0,
      valorCentavos: 1000,
    });

    const parsed = parseLinhaDigitavel(linha, { referenceDate: '2026-12-30' });

    expect(parsed.valid).toBe(true);
    expect(parsed.fatorVencimento).toBe(0);
    expect(parsed.vencimento).toBeNull();
  });

  it('rejeita DV inválido em cada um dos campos', () => {
    const flip = (line: string, index: number): string => {
      const digit = Number(line[index]);
      const replacement = String((digit + 1) % 10);
      return `${line.slice(0, index)}${replacement}${line.slice(index + 1)}`;
    };

    const cases: Array<[number, string]> = [
      [9, 'DV_CAMPO_1_INVALIDO'],
      [20, 'DV_CAMPO_2_INVALIDO'],
      [31, 'DV_CAMPO_3_INVALIDO'],
      [32, 'DV_GERAL_INVALIDO'],
    ];

    for (const [index, expectedError] of cases) {
      const parsed = parseLinhaDigitavel(flip(KNOWN_VALID_LINE, index), {
        referenceDate: '2010-01-01',
      });

      expect(parsed.valid).toBe(false);
      expect(parsed.errors).toContain(expectedError);
    }
  });

  it('rejeita linha com tamanho inválido', () => {
    const parsed = parseLinhaDigitavel('1234567890');

    expect(parsed.valid).toBe(false);
    expect(parsed.errors).toContain('TAMANHO_INVALIDO');
    expect(parsed.bancoCodigo).toBeNull();
    expect(parsed.valorCentavos).toBeNull();
  });

  it('rejeita linha com caracteres inválidos', () => {
    const parsed = parseLinhaDigitavel('00190A500954014481606906809350314337370000000100');

    expect(parsed.valid).toBe(false);
    expect(parsed.errors).toContain('LINHA_COM_CARACTERES_INVALIDOS');
  });

  it('rejeita linha de arrecadação de 48 dígitos como não suportada (RF06)', () => {
    const parsed = parseLinhaDigitavel('8'.repeat(48));

    expect(parsed.valid).toBe(false);
    expect(parsed.errors).toContain('LINHA_ARRECADACAO_NAO_SUPORTADA');
  });

  it('rejeita moeda diferente de 9', () => {
    const linha = buildLinhaDigitavel({
      bancoCodigo: '001',
      campoLivre: '0000000000000000000000004',
      fatorVencimento: 1583,
      valorCentavos: 1000,
      moeda: '8',
    });

    const parsed = parseLinhaDigitavel(linha, { referenceDate: '2026-12-30' });

    expect(parsed.valid).toBe(false);
    expect(parsed.errors).toContain('MOEDA_NAO_SUPORTADA');
  });

  it('rejeita banco 000', () => {
    const linha = buildLinhaDigitavel({
      bancoCodigo: '000',
      campoLivre: '0000000000000000000000005',
      fatorVencimento: 1583,
      valorCentavos: 1000,
    });

    const parsed = parseLinhaDigitavel(linha, { referenceDate: '2026-12-30' });

    expect(parsed.valid).toBe(false);
    expect(parsed.errors).toContain('BANCO_INVALIDO');
  });
});
