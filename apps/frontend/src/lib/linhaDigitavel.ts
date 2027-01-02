import { somarDias } from './datas';

/** Fator de vencimento 1000 = 22/02/2025, depois da virada definida pela Febraban. */
const FATOR_BASE = '2025-02-22';

export type LeituraDaLinha =
  | { situacao: 'ok'; banco: string; valorCentavos: number; vencimento: string }
  | { situacao: 'vazia' | 'incompleta' | 'erro'; mensagem: string };

export const soDigitos = (texto: string): string => texto.replace(/\D/g, '');

const mod10 = (numeros: string): number => {
  let total = 0;
  let peso = 2;
  for (let i = numeros.length - 1; i >= 0; i--) {
    const produto = Number(numeros[i]) * peso;
    total += produto > 9 ? produto - 9 : produto;
    peso = peso === 2 ? 1 : 2;
  }
  return (10 - (total % 10)) % 10;
};

const mod11 = (numeros: string): number => {
  let total = 0;
  let peso = 2;
  for (let i = numeros.length - 1; i >= 0; i--) {
    total += Number(numeros[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const digito = 11 - (total % 11);
  return digito > 9 ? 1 : digito;
};

/**
 * Leitura para dar retorno imediato na tela. Quem vale é a conferência do backend,
 * que lê a linha de novo em POST /v1/boletos/analyze.
 */
export function lerLinhaDigitavel(texto: string): LeituraDaLinha {
  const d = soDigitos(texto);
  if (!d) return { situacao: 'vazia', mensagem: 'O banco, o valor e o vencimento são lidos da própria linha.' };
  if (d.length === 48)
    return { situacao: 'erro', mensagem: 'Contas de consumo e impostos, com 48 números, ainda não são lidos.' };
  if (d.length < 47) return { situacao: 'incompleta', mensagem: `Faltam ${47 - d.length} números.` };
  if (d.length > 47) return { situacao: 'erro', mensagem: 'Tem números a mais. Um boleto tem 47.' };

  const semDigitoGeral = d.slice(0, 4) + d.slice(33) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
  const confere =
    mod10(d.slice(0, 9)) === Number(d[9]) &&
    mod10(d.slice(10, 20)) === Number(d[20]) &&
    mod10(d.slice(21, 31)) === Number(d[31]) &&
    mod11(semDigitoGeral) === Number(d[32]);
  if (!confere) return { situacao: 'erro', mensagem: 'Algum número está errado. Confira a digitação.' };

  return {
    situacao: 'ok',
    banco: d.slice(0, 3),
    valorCentavos: Number(d.slice(37)),
    vencimento: somarDias(FATOR_BASE, Number(d.slice(33, 37)) - 1000),
  };
}

export interface DadosDaLinha {
  banco: string;
  valorCentavos: number;
  vencimento: string;
  /** Campo livre do banco, com até 25 números. */
  campoLivre: string;
}

/** Monta uma linha válida. Usado só pelos dados simulados. */
export function montarLinhaDigitavel({ banco, valorCentavos, vencimento, campoLivre }: DadosDaLinha): string {
  const fator = 1000 + Math.round((Date.parse(vencimento) - Date.parse(FATOR_BASE)) / 86_400_000);
  const final = String(fator) + String(valorCentavos).padStart(10, '0');
  const livre = campoLivre.padEnd(25, '0').slice(0, 25);
  const campo1 = `${banco}9${livre.slice(0, 5)}`;
  const campo2 = livre.slice(5, 15);
  const campo3 = livre.slice(15);
  return (
    campo1 + mod10(campo1) + campo2 + mod10(campo2) + campo3 + mod10(campo3) +
    mod11(`${banco}9${final}${livre}`) + final
  );
}

/** 40390.04819 24821.790508 00160.000006 6 16760000874000 */
export const formatarLinhaDigitavel = (linha: string): string => {
  const d = soDigitos(linha);
  return [
    `${d.slice(0, 5)}.${d.slice(5, 10)}`,
    `${d.slice(10, 15)}.${d.slice(15, 21)}`,
    `${d.slice(21, 26)}.${d.slice(26, 32)}`,
    d[32],
    d.slice(33),
  ].join(' ');
};
