import { criarAuthSimulado } from '../auth/authSimulado';
import type { AuthService } from '../auth/AuthService';
import { config } from '../config';
import type { ConfereApi } from './ConfereApi';
import { criarApiSimulada } from './mock';
import { criarServidorPadrao } from './mock/ServidorSimulado';

export interface Servicos {
  api: ConfereApi;
  auth: AuthService;
}

/** Único lugar que escolhe de onde vêm os dados. */
export function criarServicos(): Servicos {
  if (config.apiMode !== 'mock') throw new Error(`VITE_API_MODE="${config.apiMode}" ainda não existe. Use "mock".`);
  const servidor = criarServidorPadrao();
  return { api: criarApiSimulada(servidor), auth: criarAuthSimulado(servidor) };
}
