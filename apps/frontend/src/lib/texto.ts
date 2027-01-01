export const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

/** Minúsculas e sem acento, para busca. */
export const normalizar = (texto: string): string =>
  texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
