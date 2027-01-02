import * as amplify from 'aws-amplify/auth';
import type { Usuario } from '../src/api/types';
import { criarAuthCognito, usuarioDoToken } from '../src/auth/authCognito';
import { lerConfigDoSite } from '../src/configDoSite';

vi.mock('aws-amplify/auth');
const cognito = vi.mocked(amplify);

const DADOS = { sub: 'id-1', name: 'Marina Costa', email: 'marina@aurora.exemplo', 'cognito:groups': ['empresa-alpha'] };
const erro = (name: string, message = '') => Object.assign(new Error(message), { name });
const passo = (signInStep: string) => ({ isSignedIn: signInStep === 'DONE', nextStep: { signInStep } }) as amplify.SignInOutput;
const sessao = (payload: object) =>
  ({ tokens: { idToken: { payload }, accessToken: { payload: {}, toString: () => 'token-de-acesso' } } }) as unknown as amplify.AuthSession;

function criar() {
  const mudancas: (Usuario | null)[] = [];
  return { mudancas, auth: criarAuthCognito({ userPoolId: 'us-east-1_teste', clienteId: 'cliente' }, (u) => mudancas.push(u)) };
}

beforeEach(() => {
  vi.resetAllMocks();
  cognito.signOut.mockResolvedValue(undefined);
  cognito.fetchAuthSession.mockResolvedValue(sessao(DADOS));
});

describe('empresa e perfil no token', () => {
  it('lê o nome, a empresa e o perfil', () => {
    expect(usuarioDoToken(DADOS)).toEqual({ id: 'id-1', nome: 'Marina Costa', iniciais: 'MC', email: DADOS.email, administrador: false, empresa: 'Empresa Alpha' });
    expect(usuarioDoToken({ ...DADOS, 'cognito:groups': ['admin', 'empresa-beta'] })).toMatchObject({ administrador: true, empresa: 'Empresa Beta' });
  });

  it.each([undefined, [], ['admin'], ['empresa-'], ['empresa-alpha', 'empresa-beta']])('recusa quem não tem exatamente uma empresa: %j', (grupos) => {
    expect(() => usuarioDoToken({ ...DADOS, 'cognito:groups': grupos })).toThrow('ligado a uma empresa');
  });
});

describe('entrar pelo Cognito', () => {
  it('entra e avisa quem é a pessoa', async () => {
    const { auth, mudancas } = criar();
    cognito.signIn.mockResolvedValue(passo('DONE'));
    expect(await auth.entrar(' Marina@Aurora.exemplo ', 'x')).toMatchObject({ nome: 'Marina Costa' });
    expect(cognito.signIn).toHaveBeenCalledWith({ username: DADOS.email, password: 'x' });
    expect(mudancas.at(-1)?.id).toBe('id-1');
    expect(await auth.token()).toBe('token-de-acesso');
  });

  it('pede uma senha nova no primeiro acesso', async () => {
    const { auth } = criar();
    cognito.signIn.mockResolvedValue(passo('CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED'));
    cognito.confirmSignIn.mockResolvedValue(passo('DONE'));
    expect(await auth.entrar(DADOS.email, 'x')).toBe('senha-nova');
    expect(await auth.criarSenha('y')).toMatchObject({ id: 'id-1' });
  });

  it('fecha a sessão de quem não tem empresa', async () => {
    const { auth, mudancas } = criar();
    cognito.signIn.mockResolvedValue(passo('DONE'));
    cognito.fetchAuthSession.mockResolvedValue(sessao({ ...DADOS, 'cognito:groups': [] }));
    await expect(auth.entrar(DADOS.email, 'x')).rejects.toThrow('ligado a uma empresa');
    expect(cognito.signOut).toHaveBeenCalled();
    expect(mudancas).toEqual([null]);
  });

  it('espera a saída anterior terminar antes de entrar de novo', async () => {
    const { auth } = criar();
    let terminar = () => {};
    cognito.signOut.mockReturnValue(new Promise<void>((ok) => { terminar = ok; }));
    cognito.signIn.mockResolvedValue(passo('DONE'));
    void auth.sair();
    const entrada = auth.entrar(DADOS.email, 'x');
    await Promise.resolve();
    expect(cognito.signIn).not.toHaveBeenCalled();
    terminar();
    await entrada;
    expect(cognito.signIn).toHaveBeenCalledOnce();
  });

  it.each([
    [erro('NotAuthorizedException', 'Incorrect username or password.'), 'E-mail ou senha incorretos.'],
    [erro('UserNotFoundException'), 'E-mail ou senha incorretos.'],
    [erro('NotAuthorizedException', 'Temporary password has expired and must be reset by an administrator.'), 'provisória venceu'],
    [erro('NotAuthorizedException', 'Password attempts exceeded'), 'muitas tentativas'],
    [erro('NetworkError', 'detalhe interno'), 'Não conseguimos falar com o login'],
  ])('troca o erro técnico por uma mensagem clara: %s', async (falha, mensagem) => {
    const { auth } = criar();
    cognito.signIn.mockRejectedValue(falha);
    await expect(auth.entrar(DADOS.email, 'x')).rejects.toThrow(mensagem);
  });

  it('recusa um passo que o site não tem', async () => {
    const { auth } = criar();
    cognito.signIn.mockResolvedValue(passo('CONFIRM_SIGN_IN_WITH_TOTP_CODE'));
    await expect(auth.entrar(DADOS.email, 'x')).rejects.toThrow('ainda não tem');
  });
});

describe('sessão e recuperação de senha', () => {
  it('sem sessão, ou com sessão que não vale mais, ninguém está na conta', async () => {
    const { auth } = criar();
    cognito.fetchAuthSession.mockResolvedValue({});
    expect(await auth.usuarioAtual()).toBeNull();
    cognito.fetchAuthSession.mockRejectedValue(erro('NotAuthorizedException'));
    expect(await auth.usuarioAtual()).toBeNull();
  });

  it('não revela se o e-mail existe', async () => {
    const { auth } = criar();
    cognito.resetPassword.mockRejectedValue(erro('UserNotFoundException'));
    await expect(auth.pedirCodigo('ninguem@aurora.exemplo')).resolves.toBeUndefined();
    cognito.resetPassword.mockRejectedValue(erro('LimitExceededException'));
    await expect(auth.pedirCodigo('ninguem@aurora.exemplo')).rejects.toThrow('muitas tentativas');
    cognito.confirmResetPassword.mockRejectedValue(erro('UserNotFoundException'));
    await expect(auth.trocarSenha('ninguem@aurora.exemplo', '123456', 'y')).rejects.toThrow('Este código está errado');
  });
});

describe('configuração do site', () => {
  it('aceita os dois modos de login', () => {
    expect(lerConfigDoSite({ login: { modo: 'simulado' } }).login.modo).toBe('simulado');
    expect(lerConfigDoSite({ login: { modo: 'cognito', userPoolId: 'us-east-1_abc', clienteId: 'c' } }).login.modo).toBe('cognito');
  });

  it.each([null, {}, { login: {} }, { login: { modo: 'outro' } }, { login: { modo: 'cognito', userPoolId: '', clienteId: 'c' } }, { login: { modo: 'cognito', userPoolId: 'us-east-1_abc' } }])(
    'recusa uma configuração incompleta em vez de abrir o login simulado: %j',
    (json) => expect(() => lerConfigDoSite(json)).toThrow('incompleto'),
  );
});
