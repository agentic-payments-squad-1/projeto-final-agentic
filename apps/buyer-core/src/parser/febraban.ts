import type { ParsedLinhaDigitavel } from '../domain/boleto';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Data-base original da FEBRABAN para o fator de vencimento (07/10/1997).
 * O fator 9999 cai em 21/02/2025; em 22/02/2025 a contagem reinicia em 1000.
 */
const FEBRABAN_BASE_EPOCH = Date.UTC(1997, 9, 7);
const FACTOR_CYCLE_DAYS = 9000;

const ALLOWED_SEPARATORS = /[\s.-]/g;

export interface ParseLinhaDigitavelOptions {
  /**
   * Data de referência usada para desempatar os dois ciclos do fator de
   * vencimento (escolhe a data candidata mais próxima). Padrão: agora.
   */
  referenceDate?: Date | string;
}

export interface BuildLinhaDigitavelInput {
  bancoCodigo: string;
  campoLivre: string;
  fatorVencimento: number;
  valorCentavos: number;
  moeda?: string;
}

export function normalizeLinhaDigitavel(raw: string): string {
  return raw.replace(ALLOWED_SEPARATORS, '');
}

/**
 * Dígito verificador módulo 10 usado nos três campos da linha digitável.
 * Pesos alternados 2,1 da direita para a esquerda; produtos >= 10 somam os
 * dígitos (equivalente a subtrair 9).
 */
export function computeMod10(digits: string): number {
  let sum = 0;
  let weight = 2;

  for (let i = digits.length - 1; i >= 0; i -= 1) {
    const product = Number(digits[i]) * weight;
    sum += product >= 10 ? product - 9 : product;
    weight = weight === 2 ? 1 : 2;
  }

  return (10 - (sum % 10)) % 10;
}

/**
 * Dígito verificador geral (módulo 11) sobre os 43 dígitos do código de barras
 * (banco + moeda + fator + valor + campo livre), com pesos 2..9 da direita
 * para a esquerda. Resto 0 ou 1 (e o resultado 10/11) vira dígito 1.
 */
export function computeMod11(digits: string): number {
  let sum = 0;
  let weight = 2;

  for (let i = digits.length - 1; i >= 0; i -= 1) {
    sum += Number(digits[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }

  const remainder = sum % 11;
  const dv = 11 - remainder;

  return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
}

function toReferenceEpoch(referenceDate?: Date | string): number {
  const reference = referenceDate ? new Date(referenceDate) : new Date();
  if (Number.isNaN(reference.getTime())) {
    throw new Error('Data de referência inválida');
  }
  return Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth(), reference.getUTCDate());
}

function formatIsoDate(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

/**
 * Decodifica o fator de vencimento considerando o rollover de 2025.
 *
 * - 0000: boleto sem vencimento definido -> null.
 * - 1..999: somente ciclo original (anterior a 03/07/2000).
 * - 1000..9999: pode pertencer ao ciclo original (1997-10-07 + fator) ou ao
 *   ciclo atual (1997-10-07 + fator + 9000 dias). Escolhe a data mais próxima
 *   da referência, prática recomendada após a virada de 22/02/2025.
 */
export function decodeDueDateFactor(factor: number, referenceDate?: Date | string): string | null {
  if (!Number.isInteger(factor) || factor < 0 || factor > 9999) {
    throw new Error('Fator de vencimento inválido');
  }
  if (factor === 0) {
    return null;
  }

  const oldCycleEpoch = FEBRABAN_BASE_EPOCH + factor * DAY_MS;
  if (factor < 1000) {
    return formatIsoDate(oldCycleEpoch);
  }

  const currentCycleEpoch = oldCycleEpoch + FACTOR_CYCLE_DAYS * DAY_MS;
  const referenceEpoch = toReferenceEpoch(referenceDate);
  const oldDistance = Math.abs(oldCycleEpoch - referenceEpoch);
  const currentDistance = Math.abs(currentCycleEpoch - referenceEpoch);

  return formatIsoDate(currentDistance < oldDistance ? currentCycleEpoch : oldCycleEpoch);
}

/**
 * Monta uma linha digitável de 47 dígitos válida (banco/convênio).
 * Usado pelo seed fictício e pelos testes; o parser é a fonte de verdade na
 * entrada da API.
 */
export function buildLinhaDigitavel(input: BuildLinhaDigitavelInput): string {
  const bancoCodigo = input.bancoCodigo.padStart(3, '0');
  const moeda = input.moeda ?? '9';
  const campoLivre = input.campoLivre.padStart(25, '0');
  const fator = String(input.fatorVencimento).padStart(4, '0');
  const valor = String(input.valorCentavos).padStart(10, '0');

  if (!/^\d{3}$/.test(bancoCodigo)) throw new Error('Código de banco inválido');
  if (!/^\d$/.test(moeda)) throw new Error('Moeda inválida');
  if (!/^\d{25}$/.test(campoLivre)) throw new Error('Campo livre inválido');
  if (!/^\d{4}$/.test(fator)) throw new Error('Fator de vencimento inválido');
  if (!/^\d{10}$/.test(valor)) throw new Error('Valor inválido');

  const campo1Base = `${bancoCodigo}${moeda}${campoLivre.slice(0, 5)}`;
  const campo1 = `${campo1Base}${computeMod10(campo1Base)}`;
  const campo2Base = campoLivre.slice(5, 15);
  const campo2 = `${campo2Base}${computeMod10(campo2Base)}`;
  const campo3Base = campoLivre.slice(15, 25);
  const campo3 = `${campo3Base}${computeMod10(campo3Base)}`;
  const campo5 = `${fator}${valor}`;
  const baseDvGeral = `${bancoCodigo}${moeda}${campo5}${campoLivre}`;
  const dvGeral = computeMod11(baseDvGeral);

  return `${campo1}${campo2}${campo3}${dvGeral}${campo5}`;
}

/**
 * Parser/validador de linha digitável bancária de 47 dígitos (FEBRABAN).
 * Linhas de arrecadação/contas/tributos (48 dígitos, RF06) são rejeitadas
 * explicitamente como não suportadas.
 *
 * Retorna `valid: false` com códigos determinísticos em `errors`; o serviço
 * converte isso em classificação "Não pagar" (REQUISITOS §6).
 */
export function parseLinhaDigitavel(
  raw: string,
  options: ParseLinhaDigitavelOptions = {},
): ParsedLinhaDigitavel {
  const linhaDigitavel = normalizeLinhaDigitavel(raw);
  const errors: string[] = [];

  const emptyResult = (): ParsedLinhaDigitavel => ({
    valid: false,
    linhaDigitavel,
    bancoCodigo: null,
    moeda: null,
    valorCentavos: null,
    vencimento: null,
    fatorVencimento: null,
    campoLivre: null,
    dvGeral: null,
    dvGeralCalculado: null,
    errors,
  });

  if (!/^\d+$/.test(linhaDigitavel)) {
    errors.push('LINHA_COM_CARACTERES_INVALIDOS');
    return emptyResult();
  }

  if (linhaDigitavel.length === 48) {
    errors.push('LINHA_ARRECADACAO_NAO_SUPORTADA');
    return emptyResult();
  }

  if (linhaDigitavel.length !== 47) {
    errors.push('TAMANHO_INVALIDO');
    return emptyResult();
  }

  const bancoCodigo = linhaDigitavel.slice(0, 3);
  const moeda = linhaDigitavel.slice(3, 4);
  const campoLivre =
    linhaDigitavel.slice(4, 9) + linhaDigitavel.slice(10, 20) + linhaDigitavel.slice(21, 31);
  const dvGeral = linhaDigitavel.slice(32, 33);
  const fatorVencimento = Number(linhaDigitavel.slice(33, 37));
  const valorCentavos = Number(linhaDigitavel.slice(37, 47));

  const dvCampo1Esperado = computeMod10(linhaDigitavel.slice(0, 9));
  const dvCampo2Esperado = computeMod10(linhaDigitavel.slice(10, 20));
  const dvCampo3Esperado = computeMod10(linhaDigitavel.slice(21, 31));
  const baseDvGeral = `${bancoCodigo}${moeda}${linhaDigitavel.slice(33, 47)}${campoLivre}`;
  const dvGeralCalculado = computeMod11(baseDvGeral);

  if (bancoCodigo === '000') {
    errors.push('BANCO_INVALIDO');
  }
  if (moeda !== '9') {
    errors.push('MOEDA_NAO_SUPORTADA');
  }
  if (Number(linhaDigitavel[9]) !== dvCampo1Esperado) {
    errors.push('DV_CAMPO_1_INVALIDO');
  }
  if (Number(linhaDigitavel[20]) !== dvCampo2Esperado) {
    errors.push('DV_CAMPO_2_INVALIDO');
  }
  if (Number(linhaDigitavel[31]) !== dvCampo3Esperado) {
    errors.push('DV_CAMPO_3_INVALIDO');
  }
  if (Number(dvGeral) !== dvGeralCalculado) {
    errors.push('DV_GERAL_INVALIDO');
  }

  let vencimento: string | null = null;
  try {
    vencimento = decodeDueDateFactor(fatorVencimento, options.referenceDate);
  } catch {
    errors.push('DATA_REFERENCIA_INVALIDA');
  }

  return {
    valid: errors.length === 0,
    linhaDigitavel,
    bancoCodigo,
    moeda,
    valorCentavos,
    vencimento,
    fatorVencimento,
    campoLivre,
    dvGeral,
    dvGeralCalculado: String(dvGeralCalculado),
    errors,
  };
}
