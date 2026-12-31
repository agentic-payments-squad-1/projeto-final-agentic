import { useId, useState } from 'react';
import { useComprovante } from '../../api/consultas';
import type { Boleto, Verificacao } from '../../api/types';
import { Cartao, QuadroDeIcone } from '../../components/Basicos';
import { Botao } from '../../components/Botao';
import { Icone } from '../../components/Icone';
import { APARENCIA } from '../../components/resultado';
import { formatarReais } from '../../lib/dinheiro';
import { plural } from '../../lib/texto';
import { SITUACOES, VERIFICACOES, temProblema } from '../boletos/situacao';
import { GraficoDeValores } from './GraficoDeValores';
import { grifadas } from './PapelDoBoleto';
import css from './Verificacoes.module.css';

interface Props {
  boleto: Boleto;
  verComprovante: (id: string) => void;
}

/** O que não está grifado no papel. */
export function Verificacoes({ boleto, verComprovante }: Props) {
  const noPapel = grifadas(boleto);
  const outras = boleto.verificacoes.filter((v) => !noPapel.includes(v));
  const problemas = outras.filter(temProblema).length;
  return (
    <Cartao semEspaco>
      <div className={css.topo} data-tom={problemas ? APARENCIA[boleto.resultado].tom : 'pode-pagar'}>
        <h2>{noPapel.length ? 'O que mais o Confere verificou' : 'O que o Confere verificou'}</h2>
        <span>{problemas ? plural(problemas, 'problema encontrado', 'problemas encontrados') : 'Tudo certo'}</span>
      </div>
      {outras.map((v) => <Item key={v.tipo} verificacao={v} boleto={boleto} verComprovante={verComprovante} />)}
    </Cartao>
  );
}

function Item({ verificacao: v, boleto, verComprovante }: Props & { verificacao: Verificacao }) {
  const [aberta, setAberta] = useState(temProblema(v));
  const id = useId();
  const { nome, icone } = VERIFICACOES[v.tipo];
  const situacao = SITUACOES[v.situacao];
  const grafico = v.tipo === 'valor' && boleto.pagamentosAnteriores.length > 0;
  const pesquisa = v.tipo === 'reputacao' ? boleto.comprovanteId : null;
  const temDetalhes = !!(v.comparacao || v.fatos || v.nota || grafico || pesquisa);

  const linha = (
    <>
      <QuadroDeIcone icone={icone} tamanho={40} desenho={20} />
      <span className={css.textos}><span className={css.rotulo}>{nome}</span><b>{v.resumo}</b></span>
      <span className={css.sinal}><Icone nome={situacao.icone} tamanho={16} /><span className="so-leitor">{situacao.texto}</span></span>
    </>
  );
  if (!temDetalhes) return <div className={css.item} data-tom={situacao.tom}><div className={css.linha}>{linha}</div></div>;

  return (
    <div className={css.item} data-tom={situacao.tom}>
      <button type="button" className={css.linha} aria-expanded={aberta} aria-controls={id} onClick={() => setAberta(!aberta)}>
        {linha}
        <span className={css.seta}><Icone nome="abaixo" /></span>
      </button>
      {aberta && (
        <div id={id} className={css.detalhes}>
          {v.comparacao && (
            <div className={css.comparacao}>
              <span className={css.neste}><span className={css.rotulo}>{v.comparacao.noBoleto.rotulo}</span><b>{v.comparacao.noBoleto.valor}</b></span>
              <span className={css.rotulo}>{temProblema(v) ? 'é diferente de' : 'é igual a'}</span>
              <span className={css.esperado}><span className={css.rotulo}>{v.comparacao.esperado.rotulo}</span><b>{v.comparacao.esperado.valor}</b></span>
            </div>
          )}
          {v.fatos && (
            <dl>
              {v.fatos.map((f) => <div key={f.nome} className={css.fato}><dt>{f.nome}</dt><dd><b>{f.valor}</b><span className={css.rotulo}>{f.explicacao}</span></dd></div>)}
            </dl>
          )}
          {v.nota && <p className={css.nota}>{v.nota}</p>}
          {grafico && <GraficoDeValores boleto={boleto} />}
          {pesquisa && <Pesquisa id={pesquisa} ver={() => verComprovante(pesquisa)} />}
        </div>
      )}
    </div>
  );
}

function Pesquisa({ id, ver }: { id: string; ver: () => void }) {
  const { data } = useComprovante(id);
  return (
    <div className={css.pesquisa}>
      <span>O Confere pagou {data && `${formatarReais(data.custoCentavos)} `}por esta pesquisa</span>
      <Botao tipo="link" onClick={ver}>Ver comprovante</Botao>
    </div>
  );
}
