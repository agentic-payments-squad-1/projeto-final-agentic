import type { AuthService } from '../auth/AuthService';
import { criarAuthSimulado } from '../auth/authSimulado';
import { config } from '../config';
import type { ConfigDoSite } from '../configDoSite';
import type { ConfereApi } from './ConfereApi';
import { criarApiSimulada } from './mock';
import { criarServidorPadrao } from './mock/ServidorSimulado';

export interface Servicos {
  api: ConfereApi;
  auth: AuthService;
}

/** Único lugar que escolhe de onde vêm os dados e o login. */
export async function criarServicos({ login }: ConfigDoSite): Promise<Servicos> {
  if (config.apiMode !== 'mock') throw new Error(`VITE_API_MODE="${config.apiMode}" ainda não existe. Use "mock".`);
  const servidor = criarServidorPadrao();
  const api = criarApiSimulada(servidor);
  if (login.modo === 'simulado') return { api, auth: criarAuthSimulado(servidor) };
  // Carregado à parte: o protótipo não baixa a biblioteca do Cognito.
  const { criarAuthCognito } = await import('../auth/authCognito');
  return { api, auth: criarAuthCognito(login, (usuario) => servidor.receber(usuario)) };
}
