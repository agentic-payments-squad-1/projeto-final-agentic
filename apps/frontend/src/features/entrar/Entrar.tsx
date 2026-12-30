import { useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useServicos } from '../../app/Servicos';
import { useSessao } from '../../auth/Sessao';
import { Botao } from '../../components/Botao';
import { Campo, Recado } from '../../components/Campo';
import { useTitulo } from '../../hooks/useTitulo';
import css from './Entrar.module.css';
import { PainelDoOlho } from './PainelDoOlho';

type Foco = 'email' | 'senha' | null;

export function Entrar() {
  const { auth } = useServicos();
  const { usuario, avisoDeSaida, abrir } = useSessao();
  const navegar = useNavigate();
  const [parametros] = useSearchParams();
  const convite = parametros.get('convite') ?? '';
  const nomeDoConvite = convite ? auth.nomeDoConvite(convite) : null;

  const [esqueci, setEsqueci] = useState(false);
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [repetida, setRepetida] = useState('');
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  const [foco, setFoco] = useState<Foco>(null);
  const [erro, setErro] = useState(convite && !nomeDoConvite ? 'Este convite não vale mais.' : '');
  const [aviso, setAviso] = useState(avisoDeSaida);
  const [enviando, setEnviando] = useState(false);
  useTitulo('Entrar');

  if (usuario && !convite) return <Navigate to="/boletos" replace />;

  const enviar = (acao: () => Promise<void>) => async (e: FormEvent) => {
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

  const entrar = enviar(async () => {
    abrir(await auth.entrar(email, senha));
    navegar('/boletos', { replace: true });
  });
  const criar = enviar(async () => {
    if (senha !== repetida) throw new Error('As duas senhas estão diferentes.');
    abrir(await auth.criarSenha(convite, senha));
    navegar('/boletos', { replace: true });
  });
  const pedirLink = enviar(async () => {
    await auth.pedirNovaSenha(email);
    setEsqueci(false);
    setAviso('Se este e-mail tiver acesso, o link para criar outra senha chega em alguns minutos.');
  });
  const trocarParte = (vaiEsquecer: boolean) => {
    setEsqueci(vaiEsquecer);
    setSenha('');
    setErro('');
    setAviso('');
  };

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
  const tipoDaSenha = senhaVisivel ? 'text' : 'password';

  let formulario: ReactNode;
  if (nomeDoConvite) {
    formulario = (
      <form className={css.formulario} onSubmit={criar} noValidate>
        <Cabecalho titulo={`Olá, ${nomeDoConvite.split(' ')[0]}! Crie a sua senha`} texto="Só você vai saber qual é. Use pelo menos 8 letras ou números." />
        {recados}
        <Campo rotulo="Senha nova" type="password" autoComplete="new-password" grande value={senha} onChange={digitar(setSenha)} {...olhar('senha')} />
        <Campo rotulo="Repita a senha" type="password" autoComplete="new-password" grande value={repetida} onChange={digitar(setRepetida)} {...olhar('senha')} />
        <Botao type="submit" tipo="primario" className={css.enviar} disabled={enviando}>Criar senha e entrar</Botao>
      </form>
    );
  } else if (esqueci) {
    formulario = (
      <form className={css.formulario} onSubmit={pedirLink} noValidate>
        <Cabecalho titulo="Crie outra senha" texto="Enviamos um link para o seu e-mail corporativo." />
        {recados}
        {campoEmail}
        <Botao type="submit" tipo="primario" className={css.enviar} disabled={enviando}>Enviar link</Botao>
        <Botao tipo="link" className={css.centro} onClick={() => trocarParte(false)}>Voltar</Botao>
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
        <Botao tipo="link" className={css.centro} onClick={() => trocarParte(true)}>Esqueci a senha</Botao>
      </form>
    );
  }

  return (
    <div className={css.tela}>
      <PainelDoOlho olhando={foco !== null} fechado={foco === 'senha' && !senhaVisivel} />
      <main className={css.lado}>
        <div className={css.caixa}>
          {formulario}
          <p className={css.rodape}>Isto é um protótipo. Não use uma senha de verdade.</p>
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
