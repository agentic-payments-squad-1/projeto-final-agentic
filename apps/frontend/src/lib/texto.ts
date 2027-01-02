export const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

/** Minúsculas e sem acento, para busca. */
export const normalizar = (texto: string): string =>
  texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Primeira letra do primeiro e do último nome. */
export function iniciaisDe(nome: string): string {
  const nomes = nome.trim().split(/\s+/);
  return (nomes[0].charAt(0) + (nomes.length > 1 ? nomes.at(-1)!.charAt(0) : '')).toUpperCase();
}
