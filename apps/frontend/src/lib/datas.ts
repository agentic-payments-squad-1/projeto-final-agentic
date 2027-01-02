import { hoje } from '../config';

const DIA_MS = 86_400_000;
const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const partes = (iso: string): [number, number, number] => {
  const [ano, mes, dia] = iso.split('-').map(Number);
  return [ano, mes, dia];
};

/** Datas são sempre ISO (AAAA-MM-DD), tratadas em UTC para não mudar de dia com o fuso. */
export const somarDias = (iso: string, dias: number): string =>
  new Date(Date.parse(iso) + dias * DIA_MS).toISOString().slice(0, 10);

export const diasAte = (iso: string, base = hoje()): number =>
  Math.round((Date.parse(iso) - Date.parse(base)) / DIA_MS);

/** Hoje, Amanhã, Em 7 dias, Há 2 dias */
export function dataRelativa(iso: string, base = hoje()): string {
  const n = diasAte(iso, base);
  if (n === 0) return 'Hoje';
  if (n === 1) return 'Amanhã';
  if (n === -1) return 'Ontem';
  return n < 0 ? `Há ${-n} dias` : `Em ${n} dias`;
}

/** 30 de dezembro */
export const diaEMes = (iso: string): string => {
  const [, mes, dia] = partes(iso);
  return `${dia} de ${MESES[mes - 1]}`;
};

/** 29 de dezembro de 2026 */
export const dataPorExtenso = (iso: string): string => `${diaEMes(iso)} de ${partes(iso)[0]}`;

/** 30/12/2026 */
export const dataNumerica = (iso: string): string => iso.split('-').reverse().join('/');

/** qua, 30/12 */
export const diaDaSemana = (iso: string): string =>
  `${SEMANA[new Date(Date.parse(iso)).getUTCDay()]}, ${dataNumerica(iso).slice(0, 5)}`;

/** Hoje, Ontem, 10 dez */
export function diaDeLista(iso: string, base = hoje()): string {
  const n = diasAte(iso, base);
  if (n === 0) return 'Hoje';
  if (n === -1) return 'Ontem';
  const [ano, mes, dia] = partes(iso);
  return `${dia} ${MESES[mes - 1].slice(0, 3)}${ano === partes(base)[0] ? '' : ` ${ano}`}`;
}

/** Dezembro de 2026, a partir de AAAA-MM */
export const nomeDoMes = (anoMes: string): string => {
  const [ano, mes] = anoMes.split('-').map(Number);
  const nome = MESES[mes - 1];
  return `${nome[0].toUpperCase()}${nome.slice(1)} de ${ano}`;
};

export const mesCurto = (anoMes: string): string => {
  const nome = MESES[Number(anoMes.slice(5, 7)) - 1];
  return nome[0].toUpperCase() + nome.slice(1, 3);
};

export const mesDeHoje = (): string => MESES[partes(hoje())[1] - 1];
