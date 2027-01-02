import type { Usuario } from '../api/types';

/** Quem usa a senha provisória do convite precisa criar outra antes de entrar. */
export type ResultadoDaEntrada = Usuario | 'senha-nova';

/** Há duas versões: a simulada e a do Cognito. As telas não sabem qual está em uso. */
export interface AuthService {
  /** Se a tela Organização muda de verdade quem pode entrar. */
  readonly gerenciaEquipe: boolean;
  usuarioAtual(): Promise<Usuario | null>;
  entrar(email: string, senha: string): Promise<ResultadoDaEntrada>;
  /** Primeiro acesso, logo depois de `entrar` responder "senha-nova". */
  criarSenha(senha: string): Promise<Usuario>;
  /** Não conta se o e-mail existe, para ninguém descobrir quem usa o Confere. */
  pedirCodigo(email: string): Promise<void>;
  trocarSenha(email: string, codigo: string, senha: string): Promise<void>;
  /** O token de acesso, para enviar à API em cada pedido. O login simulado não tem. */
  token(): Promise<string | undefined>;
  sair(): Promise<void>;
}
