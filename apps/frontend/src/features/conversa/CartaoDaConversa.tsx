import type { ReactNode } from 'react';
import { useAcao, useBoleto, useLote } from '../../api/consultas';
import type { Boleto, CartaoDaResposta } from '../../api/types';
import { Cartao } from '../../components/Basicos';
import { Botao } from '../../components/Botao';
import { Icone } from '../../components/Icone';
import { useAbrirBoleto } from '../../hooks/useAbrirBoleto';
import { useTelaEstreita } from '../../hooks/useTela';
import { diaDaSemana, diaEMes, diasAte } from '../../lib/datas';
import { formatarReais } from '../../lib/dinheiro';
import { plural } from '../../lib/texto';
import { SITUACOES, VERIFICACOES, lerErp, resumirSituacao, separar, somarValores, temProblema } from '../boletos/situacao';
import { useConversa } from './ContextoDaConversa';
import css from './Conversa.module.css';

/** Os cartões leem o lote de agora, então continuam certos depois que alguém decide. */
export function CartaoDaConversa({ cartao, idAberto }: { cartao: CartaoDaResposta; idAberto: string }) {
  const { data: lote } = useLote();
  const boletos = lote?.boletos ?? [];
  const escolher = (ids: string[]) => ids.flatMap((id) => boletos.filter((b) => b.id === id));
  switch (cartao.tipo) {
    case 'boleto': return <SobreUmBoleto id={cartao.boletoId} aberto={cartao.boletoId === idAberto} />;
    case 'lista': return <Cartao semEspaco>{escolher(cartao.boletoIds).map((b) => <Linha key={b.id} boleto={b} />)}</Cartao>;
    case 'lote': return <Lote boletos={escolher(cartao.boletoIds)} />;
    case 'agenda': return <Agenda boletos={separar(boletos).paraDecidir} />;
  }
}

function useAbrirDaConversa() {
  const abrir = useAbrirBoleto();
  const { fechar } = useConversa();
  const estreita = useTelaEstreita();
  return (id: string) => {
    if (estreita) fechar();
    abrir(id, estreita);
  };
}

function Linha({ boleto, extra, detalhe }: { boleto: Boleto; extra?: ReactNode; detalhe?: ReactNode }) {
  const abrir = useAbrirDaConversa();
  const situacao = resumirSituacao(boleto);
  return (
    <button type="button" className={css.linha} data-tom={situacao.tom} onClick={() => abrir(boleto.id)} disabled={!!boleto.andamento}>
      {detalhe === undefined && <span className={css.comTom}><Icone nome={situacao.icone} /></span>}
      <span className={css.quem}><b>{boleto.fornecedor}</b>{detalhe === undefined ? <span className={css.situacao}>{situacao.texto}</span> : detalhe}</span>
      <span className={css.valor}><b>{formatarReais(boleto.valorCentavos)}</b>{extra}</span>
      <span className={css.seta}><Icone nome="direita" tamanho={18} /></span>
    </button>
  );
}

function SobreUmBoleto({ id, aberto }: { id: string; aberto: boolean }) {
  const { boleto } = useBoleto(id);
  const abrir = useAbrirDaConversa();
  if (!boleto) return null;
  return (
    <div className={css.sobre}>
      <span className={css.fraco}>{formatarReais(boleto.valorCentavos)}, vencimento: {diaEMes(boleto.vencimento)}</span>
      {boleto.verificacoes.filter(temProblema).map((v) => (
        <span key={v.tipo} className={css.problema} data-tom={SITUACOES[v.situacao].tom}>
          <span className={css.comTom}><Icone nome={SITUACOES[v.situacao].icone} tamanho={18} /></span>
          <span>{VERIFICACOES[v.tipo].nome}: {v.resumo}</span>
        </span>
      ))}
      {!aberto && <Botao className={css.atalho} onClick={() => abrir(id)}>Abrir boleto<Icone nome="direita" tamanho={18} /></Botao>}
    </div>
  );
}

function Lote({ boletos }: { boletos: Boleto[] }) {
  const liberar = useAcao<string[]>((api, ids) => api.liberarEmLote(ids));
  const faltam = boletos.filter((b) => !b.decisao);
  const decididos = boletos.length - faltam.length;
  let titulo = 'Já decididos';
  if (faltam.length) titulo = `Pode pagar${decididos ? `, ${plural(decididos, 'já decidido', 'já decididos')}` : ''}`;
  else if (boletos.every((b) => b.decisao?.estado === 'RELEASED'))
    titulo = `${boletos.length === 1 ? 'Liberado' : 'Liberados'}, ${boletos.every((b) => b.decisao?.erp.estado === 'RECEBIDO') ? 'o ERP já recebeu' : 'enviando ao ERP'}`;
  return (
    <Cartao semEspaco>
      <div className={css.loteTopo}><Icone nome="certo" tamanho={22} />{titulo}</div>
      {boletos.map((b) => {
        const erp = b.decisao?.erp.estado === 'FALHOU' ? lerErp(b.decisao) : null;
        return <Linha key={b.id} boleto={b} detalhe={erp && <span className={css.situacao} data-tom={erp.tom}>{erp.texto}</span>} />;
      })}
      <div className={css.loteFim}>
        <span><span className={css.situacaoNeutra}>Total</span><b className={css.total}>{formatarReais(somarValores(boletos))}</b></span>
        {faltam.length > 0 && (
          <Botao tipo="primario" icone="ok" disabled={liberar.isPending} onClick={() => liberar.mutate(faltam.map((b) => b.id))}>
            {faltam.length === 1 ? 'Liberar 1 boleto' : `Liberar os ${faltam.length} boletos`}
          </Botao>
        )}
      </div>
    </Cartao>
  );
}

const FAIXAS: [ate: number, nome: string][] = [
  [-1, 'Já venceram'], [0, 'Vencem hoje'], [1, 'Vencem amanhã'], [5, 'Vencem nesta semana'], [12, 'Vencem na semana que vem'], [Infinity, 'Vencem mais para frente'],
];

function Agenda({ boletos }: { boletos: Boleto[] }) {
  const porData = [...boletos].sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const faixaDe = (b: Boleto) => FAIXAS.find(([ate]) => diasAte(b.vencimento) <= ate)![1];
  return (
    <div className={css.agenda}>
      {FAIXAS.map(([, nome]) => ({ nome, daFaixa: porData.filter((b) => faixaDe(b) === nome) })).filter(({ daFaixa }) => daFaixa.length).map(({ nome, daFaixa }) => (
        <div key={nome}>
          <h3>{nome}</h3>
          <Cartao semEspaco>{daFaixa.map((b) => <Linha key={b.id} boleto={b} extra={<span className={css.situacaoNeutra}>{diaDaSemana(b.vencimento)}</span>} />)}</Cartao>
        </div>
      ))}
    </div>
  );
}
