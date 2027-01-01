import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMatch, useNavigate } from 'react-router-dom';
import { useBoleto, useLote } from '../../api/consultas';
import type { AtalhoDaResposta, RespostaDoConfere } from '../../api/types';
import { Botao, BotaoDeIcone } from '../../components/Botao';
import { Icone } from '../../components/Icone';
import { Olho } from '../../components/Olho';
import { useTelaEstreita } from '../../hooks/useTela';
import { CartaoDaConversa } from './CartaoDaConversa';
import { useConversa } from './ContextoDaConversa';
import css from './Conversa.module.css';
import { sugerirPerguntas } from './perguntas';

const ATALHOS: Record<AtalhoDaResposta, { texto: string; para: string }> = {
  boletos: { texto: 'Ver boletos', para: '/boletos' },
  indicadores: { texto: 'Ver indicadores', para: '/indicadores' },
  gastos: { texto: 'Ver gastos', para: '/gastos' },
  historico: { texto: 'Ver histórico', para: '/historico' },
};

export function Conversa() {
  const { mensagens, perguntar, fechar, largura } = useConversa();
  const estreita = useTelaEstreita();
  const idAberto = useMatch('/boletos/:id')?.params.id ?? '';
  const { boleto: aberto } = useBoleto(idAberto);
  const { data: lote } = useLote();
  const [texto, setTexto] = useState('');
  const lista = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => entrada.current?.focus(), []);

  // A última pergunta sobe para o topo, com a resposta logo abaixo.
  useEffect(() => {
    const minhas = lista.current?.querySelectorAll<HTMLElement>('[data-minha]');
    const ultima = minhas?.[minhas.length - 1];
    if (ultima) lista.current!.scrollTop = ultima.offsetTop - 20;
  }, [mensagens]);

  const ultima = mensagens.at(-1);
  const esperando = ultima?.de === 'confere' && !ultima.resposta;
  const sugestoes = sugerirPerguntas(lote?.boletos ?? [], aberto, mensagens);
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    perguntar(texto);
    setTexto('');
  };
  const perguntas = (
    <div className={css.perguntas}>
      {sugestoes.map((p) => <button key={p} type="button" className={css.pergunta} onClick={() => perguntar(p)}>{p}</button>)}
    </div>
  );

  return (
    <section aria-label="Conversa" className={css.conversa} style={estreita ? undefined : { flex: `0 0 ${largura}px` }}>
      <div className={css.topo}>
        <h2>Conversa</h2>
        <BotaoDeIcone icone="fechar" rotulo="Fechar conversa" onClick={fechar} />
      </div>
      <div ref={lista} className={css.lista} aria-live="polite">
        {!mensagens.length && (
          <>
            <div className={css.inicio}><Olho tamanho={40} /><h3>O que você quer saber?</h3></div>
            {perguntas}
          </>
        )}
        {mensagens.map((m) =>
          m.de === 'pessoa' ? <p key={m.id} data-minha className={css.minha}>{m.texto}</p>
            : m.resposta ? <Resposta key={m.id} resposta={m.resposta} idAberto={idAberto} />
              : <div key={m.id} className={css.procurando}><Olho tamanho={30} trabalhando />Procurando</div>,
        )}
        {mensagens.length > 0 && !esperando && perguntas}
      </div>
      <div className={css.rodape}>
        <form className={css.caixa} onSubmit={enviar}>
          <input
            ref={entrada} aria-label="Mensagem para o Confere" autoComplete="off" maxLength={500}
            placeholder={aberto ? 'Pergunte sobre este boleto' : 'Pergunte ao Confere'} value={texto} onChange={(e) => setTexto(e.target.value)}
          />
          <button type="submit" aria-label="Enviar" className={css.enviar}><Icone nome="acima" /></button>
        </form>
      </div>
    </section>
  );
}

function Resposta({ resposta, idAberto }: { resposta: RespostaDoConfere; idAberto: string }) {
  const { fechar } = useConversa();
  const estreita = useTelaEstreita();
  const navegar = useNavigate();
  const atalho = resposta.atalho && ATALHOS[resposta.atalho];
  return (
    <div className={css.resposta}>
      <p>{resposta.texto}</p>
      {resposta.cartao && <CartaoDaConversa cartao={resposta.cartao} idAberto={idAberto} />}
      {atalho && (
        <Botao className={css.atalho} onClick={() => { if (estreita) fechar(); navegar(atalho.para); }}>
          {atalho.texto}<Icone nome="direita" tamanho={18} />
        </Botao>
      )}
    </div>
  );
}
