import { Amplify } from 'aws-amplify';
import {
  confirmResetPassword, confirmSignIn, fetchAuthSession, resetPassword, signIn, signOut, type SignInOutput,
} from 'aws-amplify/auth';
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito';
import { sessionStorage as guardaDaAba } from 'aws-amplify/utils';
import type { Usuario } from '../api/types';
import { iniciaisDe } from '../lib/texto';
import type { AuthService, ResultadoDaEntrada } from './AuthService';
import { REGRA_DA_SENHA } from './senha';

const GRUPO_ADMIN = 'admin';
const PREFIXO_DA_EMPRESA = 'empresa-';

const INDISPONIVEL = 'Não conseguimos falar com o login agora. Tente de novo em alguns minutos.';
const CREDENCIAIS = 'E-mail ou senha incorretos.';
const MUITAS_TENTATIVAS = 'Foram muitas tentativas. Espere alguns minutos para tentar de novo.';
const CODIGO_ERRADO = 'Este código está errado ou venceu. Confira o e-mail ou peça outro.';
const SENHA_RECUSADA = `Esta senha não foi aceita. Use ${REGRA_DA_SENHA}.`;

const MENSAGENS: Record<string, string> = {
  NotAuthorizedException: CREDENCIAIS,
  UserNotFoundException: CREDENCIAIS,
  InvalidPasswordException: SENHA_RECUSADA,
  PasswordHistoryPolicyViolationException: SENHA_RECUSADA,
  CodeMismatchException: CODIGO_ERRADO,
  ExpiredCodeException: CODIGO_ERRADO,
  LimitExceededException: MUITAS_TENTATIVAS,
  TooManyRequestsException: MUITAS_TENTATIVAS,
  TooManyFailedAttemptsException: MUITAS_TENTATIVAS,
  EmptySignInUsername: 'Preencha o e-mail e a senha.',
  EmptySignInPassword: 'Preencha o e-mail e a senha.',
};

/** Erros que já têm a mensagem certa para a tela. */
class ErroDeLogin extends Error {}

const nomeDo = (erro: unknown) => (erro instanceof Error ? erro.name : '');

function traduzir(erro: unknown): ErroDeLogin {
  if (erro instanceof ErroDeLogin) return erro;
  const detalhe = erro instanceof Error ? erro.message : '';
  // O Cognito usa o mesmo erro para senha errada, convite vencido e excesso de tentativas.
  if (nomeDo(erro) === 'NotAuthorizedException') {
    if (/temporary password has expired/i.test(detalhe)) return new ErroDeLogin('A senha provisória venceu. Peça um convite novo a quem administra o Confere.');
    if (/attempts exceeded/i.test(detalhe)) return new ErroDeLogin(MUITAS_TENTATIVAS);
  }
  return new ErroDeLogin(MENSAGENS[nomeDo(erro)] ?? INDISPONIVEL);
}

async function tentar<T>(acao: () => Promise<T>): Promise<T> {
  try {
    return await acao();
  } catch (erro) {
    throw traduzir(erro);
  }
}

/** `empresa-alpha` vira "Empresa Alpha". */
const nomeDaEmpresa = (grupo: string) => grupo.split('-').map((p) => p[0].toUpperCase() + p.slice(1)).join(' ');

/** A empresa e o perfil vêm dos grupos. Isto só ajusta as telas: quem protege os dados é a API. */
export function usuarioDoToken(dados: Record<string, unknown>): Usuario {
  const texto = (chave: string) => (typeof dados[chave] === 'string' ? dados[chave] : '');
  const grupos = Array.isArray(dados['cognito:groups']) ? dados['cognito:groups'].map(String) : [];
  const empresas = grupos.filter((g) => g.startsWith(PREFIXO_DA_EMPRESA) && g.length > PREFIXO_DA_EMPRESA.length);
  if (empresas.length !== 1) throw new ErroDeLogin('O seu acesso ainda não está ligado a uma empresa. Fale com quem administra o Confere.');
  const email = texto('email');
  const nome = texto('name').trim() || email;
  return { id: texto('sub'), nome, iniciais: iniciaisDe(nome), email, administrador: grupos.includes(GRUPO_ADMIN), empresa: nomeDaEmpresa(empresas[0]) };
}

/** Login no Amazon Cognito. Ao entrar, a senha não sai do navegador: ele só prova que a conhece (SRP). */
export function criarAuthCognito(
  { userPoolId, clienteId }: { userPoolId: string; clienteId: string },
  aoMudar: (usuario: Usuario | null) => void = () => {},
): AuthService {
  Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId: clienteId } } });
  // A sessão vale só nesta aba e acaba quando ela fecha.
  cognitoUserPoolsTokenProvider.setKeyValueStorage(guardaDaAba);

  let saindo: Promise<void> = Promise.resolve();
  const sair = () => {
    aoMudar(null);
    saindo = signOut().catch(() => {});
    return saindo;
  };

  const lerUsuario = async (): Promise<Usuario | null> => {
    const { tokens } = await fetchAuthSession();
    return tokens?.idToken ? usuarioDoToken(tokens.idToken.payload) : null;
  };
  const abrir = async (): Promise<Usuario> => {
    try {
      const usuario = await lerUsuario();
      if (!usuario) throw new ErroDeLogin(INDISPONIVEL);
      aoMudar(usuario);
      return usuario;
    } catch (erro) {
      await sair();
      throw erro;
    }
  };
  const seguir = async ({ nextStep }: SignInOutput): Promise<ResultadoDaEntrada> => {
    switch (nextStep.signInStep) {
      case 'DONE': return abrir();
      case 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED': return 'senha-nova';
      case 'RESET_PASSWORD': throw new ErroDeLogin('Você precisa criar outra senha. Use "Esqueci a senha".');
      default: throw new ErroDeLogin('A sua conta pede um passo que este site ainda não tem. Fale com quem administra o Confere.');
    }
  };

  return {
    gerenciaEquipe: false,
    async usuarioAtual() {
      try {
        const usuario = await lerUsuario();
        aoMudar(usuario);
        return usuario;
      } catch {
        await sair();
        return null;
      }
    },
    entrar: (email, senha) => tentar(async () => {
      // Uma saída pela metade apagaria a sessão que está começando.
      await saindo;
      const dados = { username: email.trim().toLowerCase(), password: senha };
      try {
        return await seguir(await signIn(dados));
      } catch (erro) {
        if (nomeDo(erro) !== 'UserAlreadyAuthenticatedException') throw erro;
        await sair();
        return seguir(await signIn(dados));
      }
    }),
    criarSenha: (senha) => tentar(async () => {
      try {
        const resultado = await seguir(await confirmSignIn({ challengeResponse: senha }));
        if (resultado === 'senha-nova') throw new ErroDeLogin(SENHA_RECUSADA);
        return resultado;
      } catch (erro) {
        // Aqui a senha provisória já foi aceita: o que venceu foi o tempo para trocá-la.
        if (nomeDo(erro) === 'NotAuthorizedException' || nomeDo(erro) === 'SignInException')
          throw new ErroDeLogin('O tempo para criar a senha acabou. Volte e entre de novo com a senha provisória.');
        throw erro;
      }
    }),
    pedirCodigo: (email) => tentar(async () => {
      try {
        await resetPassword({ username: email.trim().toLowerCase() });
      } catch (erro) {
        const revelaria = ['UserNotFoundException', 'NotAuthorizedException', 'InvalidParameterException'];
        if (!revelaria.includes(nomeDo(erro))) throw erro;
      }
    }),
    trocarSenha: (email, codigo, senha) => tentar(async () => {
      try {
        await confirmResetPassword({ username: email.trim().toLowerCase(), confirmationCode: codigo.trim(), newPassword: senha });
      } catch (erro) {
        if (['UserNotFoundException', 'NotAuthorizedException'].includes(nomeDo(erro))) throw new ErroDeLogin(CODIGO_ERRADO);
        throw erro;
      }
    }),
    token: async () => (await fetchAuthSession()).tokens?.accessToken.toString(),
    sair,
  };
}
