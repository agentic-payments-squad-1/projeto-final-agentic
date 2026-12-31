import type { Usuario } from '../api/types';

/** Hoje é simulado. O Cognito entra implementando esta mesma interface. */
export interface AuthService {
  usuarioAtual(): Usuario | null;
  entrar(email: string, senha: string): Promise<Usuario>;
  pedirNovaSenha(email: string): Promise<void>;
  /** Primeira entrada de quem recebeu um convite. */
  criarSenha(convite: string, senha: string): Promise<Usuario>;
  nomeDoConvite(convite: string): string | null;
  sair(): void;
}
