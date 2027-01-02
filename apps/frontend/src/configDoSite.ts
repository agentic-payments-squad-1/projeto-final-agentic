/** Lida ao abrir o site, para o mesmo build servir ao protótipo e à AWS. Tudo aqui é público. */
export type ConfigDeLogin = { modo: 'simulado' } | { modo: 'cognito'; userPoolId: string; clienteId: string };

export interface ConfigDoSite {
  login: ConfigDeLogin;
}

const objeto = (valor: unknown): Record<string, unknown> =>
  typeof valor === 'object' && valor !== null ? (valor as Record<string, unknown>) : {};

/** Na dúvida, recusa: um erro de configuração nunca pode virar login simulado. */
export function lerConfigDoSite(json: unknown): ConfigDoSite {
  const { modo, userPoolId, clienteId } = objeto(objeto(json).login);
  if (modo === 'simulado') return { login: { modo } };
  if (modo === 'cognito' && typeof userPoolId === 'string' && /^[\w-]+_\w+$/.test(userPoolId) && typeof clienteId === 'string' && clienteId)
    return { login: { modo, userPoolId, clienteId } };
  throw new Error('O arquivo de configuração do site está incompleto.');
}

export async function carregarConfigDoSite(): Promise<ConfigDoSite> {
  const resposta = await fetch(import.meta.env.VITE_CONFIG ?? '/config.json', { cache: 'no-store' });
  if (!resposta.ok) throw new Error('O arquivo de configuração do site não foi encontrado.');
  return lerConfigDoSite(await resposta.json());
}
