/** Limite para qualquer resposta de vendedor. */
export const CORPO_MAXIMO_BYTES = 64 * 1024;

export const ehObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor);

export const lerJsonLimitado = async (resposta: Response): Promise<unknown> => {
  const partes: Uint8Array[] = [];
  let total = 0;
  if (resposta.body) {
    for await (const parte of resposta.body as unknown as AsyncIterable<Uint8Array>) {
      total += parte.byteLength;
      if (total > CORPO_MAXIMO_BYTES) throw new Error('Resposta grande demais.');
      partes.push(parte);
    }
  }
  return JSON.parse(Buffer.concat(partes).toString('utf8'));
};
