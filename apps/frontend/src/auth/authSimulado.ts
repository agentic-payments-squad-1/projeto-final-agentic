import type { ServidorSimulado } from '../api/mock/ServidorSimulado';
import type { Usuario } from '../api/types';
import type { AuthService } from './AuthService';

const CHAVE = 'confere.usuario';
const TENTATIVAS = 5;
const ESPERA_MS = 15 * 60_000;

/**
 * Login de faz de conta: aceita os e-mails de exemplo com QUALQUER senha.
 * Não há senha no código porque o repositório é público. Não protege nada; quem protege é o Cognito.
 */
export function criarAuthSimulado(servidor: ServidorSimulado, guarda: Storage = sessionStorage): AuthService {
  const erros = new Map<string, { quantos: number; livreEm: number }>();
  /** Quem usou a senha provisória e ainda não criou a sua. */
  let convidadoId: string | null = null;

  const abrir = (id: string): Usuario => {
    servidor.usuarioId = id;
    guarda.setItem(CHAVE, id);
    return servidor.usuario();
  };
  const travado = new Error('Foram 5 tentativas erradas. Espere 15 minutos para tentar de novo.');

  return {
    gerenciaEquipe: true,
    async usuarioAtual() {
      servidor.usuarioId ??= guarda.getItem(CHAVE);
      try {
        return servidor.usuario();
      } catch {
        return null;
      }
    },
    async entrar(emailDigitado, senha) {
      const email = emailDigitado.trim().toLowerCase();
      if (!email || !senha) throw new Error('Preencha o e-mail e a senha.');
      const erro = erros.get(email) ?? { quantos: 0, livreEm: 0 };
      if (erro.livreEm > Date.now()) throw travado;
      const pessoa = servidor.pessoas.find((p) => p.email === email && !p.removida);
      if (!pessoa) {
        const quantos = erro.quantos + 1;
        const travar = quantos >= TENTATIVAS;
        erros.set(email, travar ? { quantos: 0, livreEm: Date.now() + ESPERA_MS } : { quantos, livreEm: 0 });
        throw travar ? travado : new Error('E-mail ou senha incorretos.');
      }
      erros.delete(email);
      if (!pessoa.convitePendente) return abrir(pessoa.id);
      convidadoId = pessoa.id;
      return 'senha-nova';
    },
    async criarSenha() {
      const pessoa = servidor.pessoas.find((p) => p.id === convidadoId && !p.removida);
      if (!pessoa) throw new Error('Este convite não vale mais.');
      pessoa.convitePendente = false;
      convidadoId = null;
      return abrir(pessoa.id);
    },
    async pedirCodigo() {},
    async trocarSenha(_email, codigo) {
      if (!/^\d{6}$/.test(codigo.trim())) throw new Error('O código tem 6 números.');
    },
    async token() {
      return undefined;
    },
    async sair() {
      const pessoa = servidor.pessoas.find((p) => p.id === servidor.usuarioId);
      if (pessoa) pessoa.ultimoAcesso = `hoje às ${servidor.hora()}`;
      servidor.usuarioId = null;
      guarda.removeItem(CHAVE);
    },
  };
}
