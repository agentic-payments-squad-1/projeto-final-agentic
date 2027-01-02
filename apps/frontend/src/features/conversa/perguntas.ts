import type { Boleto } from '../../api/types';
import { separar } from '../boletos/situacao';
import type { Mensagem } from './ContextoDaConversa';

/** Perguntas que fazem sentido agora. As já feitas vão para o fim. */
export function sugerirPerguntas(boletos: Boleto[], aberto: Boleto | undefined, mensagens: Mensagem[]): string[] {
  const { verificando, comProblema, certos, paraDecidir, decididos } = separar(boletos);
  const todas = [
    aberto && 'O que você viu neste boleto?',
    aberto?.decisao && 'Quem decidiu este boleto?',
    verificando.length && 'O que você está verificando?',
    comProblema.length && 'Quais boletos têm problema?',
    certos.length && 'Libere os que estão certos',
    paraDecidir.length && 'O que vence primeiro?',
    decididos.length && 'Quem decidiu cada boleto?',
    'Quanto o Confere já protegeu?',
    boletos.some((b) => b.comprovanteId) && 'Quanto você já gastou?',
  ].filter((p): p is string => typeof p === 'string');

  const feitas = mensagens.flatMap((m) => (m.de === 'pessoa' ? [m.texto] : []));
  if (!feitas.length) return todas.slice(0, 4);
  return todas
    .filter((p) => p !== feitas.at(-1))
    .sort((a, b) => Number(feitas.includes(a)) - Number(feitas.includes(b)))
    .slice(0, 2);
}
