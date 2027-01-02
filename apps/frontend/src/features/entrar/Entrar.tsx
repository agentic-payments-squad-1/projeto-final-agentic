import { useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useServicos } from '../../app/Servicos';
import type { ResultadoDaEntrada } from '../../auth/AuthService';
import { useSessao } from '../../auth/Sessao';
import { conferirSenhaNova, REGRA_DA_SENHA } from '../../auth/senha';
import { Botao } from '../../components/Botao';
import { Campo, Recado } from '../../components/Campo';
import { useTitulo } from '../../hooks/useTitulo';
import css from './Entrar.module.css';
import { PainelDoOlho } from './PainelDoOlho';

type Foco = 'email' | 'senha' | null;
type Parte = 'entrar' | 'senha-nova' | 'esqueci' | 'codigo';

export function Entrar() {
  const { auth } = useServicos();
  const { usuario, avisoDeSaida, abrir } = useSessao();
  const navegar = useNavigate();

  const [parte, setParte] = useState<Parte>('entrar');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [repetida, setRepetida] = useState('');
  const [codigo, setCodigo] = useState('');
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  const [foco, setFoco] = useState<Foco>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState(avisoDeSaida);
  const [enviando, setEnviando] = useState(false);
  useTitulo('Entrar');

  if (usuario) return <Navigate to="/boletos" replace />;

  const enviar = (acao: () => Promise<void>) => async (e: Pick<FormEvent, 'preventDefault'>) => {
    e.preventDefault();
    setErro('');
    setAviso('');
    setEnviando(true);
    try {
      await acao();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não deu para entrar. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  };

  const irPara = (nova: Parte) => {
    setParte(nova);
    setSenha('');
    setRepetida('');
    setCodigo('');
    setSenhaVisivel(false);
    setErro('');
    setAviso('');
  };
  const seguir = (resultado: ResultadoDaEntrada) => {
    if (resultado === 'senha-nova') return irPara('senha-nova');
    abrir(resultado);
    navegar('/boletos', { replace: true });
  };
  const conferirSenhas = () => {
    conferirSenhaNova(senha);
    if (senha !== repetida) throw new Error('As duas senhas estão diferentes.');
  };

  const entrar = enviar(async () => seguir(await auth.entrar(email, senha)));
  const criar = enviar(async () => {
    conferirSenhas();
    seguir(await auth.criarSenha(senha));
  });
  const pedirCodigo = enviar(async () => {
    if (!/.+@.+/.test(email)) throw new Error('Escreva o seu e-mail corporativo.');
    await auth.pedirCodigo(email);
    irPara('codigo');
    setAviso('Se este e-mail tiver acesso, o código chega em alguns minutos. Se você ainda não usou a senha provisória do convite, entre com ela.');
  });
  const trocar = enviar(async () => {
    if (!codigo.trim()) throw new Error('Escreva o código que chegou no seu e-mail.');
    conferirSenhas();
    await auth.trocarSenha(email, codigo, senha);
    try {
      seguir(await auth.entrar(email, senha));
    } catch {
      // A senha já mudou: repetir o código daria erro.
      irPara('entrar');
      setAviso('A sua senha foi trocada. Entre com ela.');
    }
  });

  const olhar = (campo: Foco) => ({ onFocus: () => setFoco(campo), onBlur: () => setFoco(null) });
  const digitar = (guardar: (v: string) => void) => (e: { target: { value: string } }) => {
    guardar(e.target.value);
    setErro('');
  };
  const recados = (
    <>
      {aviso && <Recado>{aviso}</Recado>}
      {erro && <Recado erro>{erro}</Recado>}
    </>
  );
  const campoEmail = (
    <Campo rotulo="E-mail corporativo" type="email" autoComplete="username" grande value={email} onChange={digitar(setEmail)} {...olhar('email')} />
  );
  const camposDaSenhaNova = (
    <>
      <Campo rotulo="Senha nova" type="password" autoComplete="new-password" grande value={senha} onChange={digitar(setSenha)} {...olhar('senha')} />
      <Campo rotulo="Repita a senha" type="password" autoComplete="new-password" grande value={repetida} onChange={digitar(setRepetida)} {...olhar('senha')} />
    </>
  );
  const voltar = <Botao tipo="link" className={css.centro} onClick={() => irPara('entrar')}>Voltar</Botao>;
  const tipoDaSenha = senhaVisivel ? 'text' : 'password';

  let formulario: ReactNode;
  if (parte === 'senha-nova') {
    formulario = (
      <form className={css.formulario} onSubmit={criar} noValidate>
        <Cabecalho titulo="Crie a sua senha" texto={`Ela troca a senha provisória do convite. Use ${REGRA_DA_SENHA}.`} />
        {recados}
        {camposDaSenhaNova}
        <Botao type="submit" tipo="primario" className={css.enviar} disabled={enviando}>Criar senha e entrar</Botao>
        {voltar}
      </form>
    );
  } else if (parte === 'esqueci') {
    formulario = (
      <form className={css.formulario} onSubmit={pedirCodigo} noValidate>
        <Cabecalho titulo="Crie outra senha" texto="Enviamos um código para o seu e-mail corporativo." />
        {recados}
        {campoEmail}
        <Botao type="submit" tipo="primario" className={css.enviar} disabled={enviando}>Enviar código</Botao>
        {voltar}
      </form>
    );
  } else if (parte === 'codigo') {
    formulario = (
      <form className={css.formulario} onSubmit={trocar} noValidate>
        <Cabecalho titulo="Crie outra senha" texto={`Use o código enviado para ${email.trim()}. A senha precisa ter ${REGRA_DA_SENHA}.`} />
        {recados}
        <Campo rotulo="Código do e-mail" inputMode="numeric" autoComplete="one-time-code" grande value={codigo} onChange={digitar(setCodigo)} {...olhar('email')} />
        {camposDaSenhaNova}
        <Botao type="submit" tipo="primario" className={css.enviar} disabled={enviando}>Trocar senha e entrar</Botao>
        <Botao tipo="link" className={css.centro} disabled={enviando} onClick={pedirCodigo}>Enviar outro código</Botao>
        {voltar}
      </form>
    );
  } else {
    formulario = (
      <form className={css.formulario} onSubmit={entrar} noValidate>
        <Cabecalho titulo="Entre na sua conta" texto="Ela é só sua. O que você autorizar fica no seu nome." />
        {recados}
        {campoEmail}
        <div className={css.senha}>
          <Campo rotulo="Senha" type={tipoDaSenha} autoComplete="current-password" grande className={css.entradaDaSenha} value={senha} onChange={digitar(setSenha)} {...olhar('senha')} />
          <Botao tipo="link" className={css.mostrar} aria-label={senhaVisivel ? 'Esconder senha' : 'Mostrar senha'} onClick={() => setSenhaVisivel(!senhaVisivel)}>
            {senhaVisivel ? 'Esconder' : 'Mostrar'}
          </Botao>
        </div>
        <Botao type="submit" tipo="primario" className={css.enviar} disabled={enviando}>Entrar</Botao>
        <Botao tipo="link" className={css.centro} onClick={() => irPara('esqueci')}>Esqueci a senha</Botao>
      </form>
    );
  }

  return (
    <div className={css.tela}>
      <PainelDoOlho olhando={foco !== null} fechado={foco === 'senha' && !senhaVisivel} />
      <main className={css.lado}>
        <div className={css.caixa}>
          {formulario}
        </div>
      </main>
    </div>
  );
}

const Cabecalho = ({ titulo, texto }: { titulo: string; texto: string }) => (
  <div>
    <h1 className={css.titulo}>{titulo}</h1>
    <p className={css.texto}>{texto}</p>
  </div>
);
