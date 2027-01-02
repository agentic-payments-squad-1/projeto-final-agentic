import { useCallback, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLote } from '../api/consultas';
import { useSessao, useUsuario } from '../auth/Sessao';
import { Icone, type NomeDoIcone } from '../components/Icone';
import { Olho } from '../components/Olho';
import { separar } from '../features/boletos/situacao';
import { useConversa } from '../features/conversa/ContextoDaConversa';
import { lerEstado } from '../hooks/useAbrirBoleto';
import { useFecharAoSair } from '../hooks/useFecharAoSair';
import { useTelaEstreita } from '../hooks/useTela';
import css from './Cabecalho.module.css';
import { useServicos } from './Servicos';

const SECOES: { nome: string; para: string; icone: NomeDoIcone }[] = [
  { nome: 'Boletos', para: '/boletos', icone: 'boleto' },
  { nome: 'Indicadores', para: '/indicadores', icone: 'barras' },
  { nome: 'Gastos', para: '/gastos', icone: 'carteira' },
  { nome: 'Histórico', para: '/historico', icone: 'relogio' },
];

export function Cabecalho({ abrirGuia }: { abrirGuia: () => void }) {
  const { pathname, state } = useLocation();
  const { data: lote } = useLote();
  const conversa = useConversa();
  const estreita = useTelaEstreita();
  const boletos = lote?.boletos ?? [];
  const { verificando, prontos } = separar(boletos);
  const secaoAtual = pathname.startsWith('/boletos/') ? (lerEstado(state).origem ?? '/boletos') : pathname;
  // Na tela estreita a conversa cobre a página: escolher uma seção fecha a conversa.
  const aoTrocar = () => { if (estreita) conversa.fechar(); };

  return (
    <header className={css.cabecalho}>
      <div className={css.marca}><Olho trabalhando={verificando.length > 0} />Confere</div>
      <nav aria-label="Seções" className={css.secoes}>
        {SECOES.map(({ nome, para, icone }) => (
          <Link key={para} to={para} onClick={aoTrocar} className={css.secao} aria-current={secaoAtual.startsWith(para) ? 'page' : undefined}>
            <Icone nome={icone} />{nome}
          </Link>
        ))}
      </nav>
      <div className={css.lado}>
        {verificando.length > 0 && pathname !== '/boletos' && (
          <Link to="/boletos" onClick={aoTrocar} className={css.pilula}><span className={css.soLargo}>Verificando </span>{prontos} de {boletos.length}</Link>
        )}
        <button
          type="button" className={css.perguntar} aria-pressed={conversa.aberta} aria-label="Perguntar ao Confere" title="Perguntar ao Confere"
          onClick={conversa.aberta ? conversa.fechar : conversa.abrir}
        >
          <Icone nome="balao" /><span className={css.soLargo}>Perguntar</span>
        </button>
        <MenuDaConta abrirGuia={abrirGuia} aoTrocar={aoTrocar} />
      </div>
    </header>
  );
}

function MenuDaConta({ abrirGuia, aoTrocar }: { abrirGuia: () => void; aoTrocar: () => void }) {
  const usuario = useUsuario();
  const { sair } = useSessao();
  const { auth } = useServicos();
  const navegar = useNavigate();
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const fechar = useCallback(() => setAberto(false), []);
  useFecharAoSair(ref, aberto, fechar);

  const item = (nome: string, icone: NomeDoIcone, acao: () => void) => (
    <button type="button" className={css.item} onClick={() => { fechar(); acao(); }}><Icone nome={icone} />{nome}</button>
  );

  return (
    <div ref={ref} className={css.conta}>
      <button type="button" className={css.botaoDaConta} aria-label={`Sua conta, ${usuario.nome}`} title="Sua conta" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
        <span aria-hidden="true" className={css.iniciais} data-iniciais={usuario.iniciais} />
        <span className={css.nome}>{usuario.nome}</span>
      </button>
      {aberto && (
        <div className={css.menu}>
          <div className={css.quem}><b>{usuario.nome}</b><span>Financeiro, {usuario.empresa}</span></div>
          {item('Como funciona', 'ajuda', abrirGuia)}
          {usuario.administrador && auth.gerenciaEquipe && item('Organização', 'predio', () => { aoTrocar(); navegar('/organizacao'); })}
          {item('Sair', 'sair', () => sair())}
        </div>
      )}
    </div>
  );
}
