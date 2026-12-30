import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAcao, useBoleto } from '../../api/consultas';
import type { Boleto, Decisao as DecisaoTomada } from '../../api/types';
import { useAvisar } from '../../components/Avisos';
import { Carregando, Cartao, Falhou } from '../../components/Basicos';
import { Botao } from '../../components/Botao';
import { Icone } from '../../components/Icone';
import { APARENCIA } from '../../components/resultado';
import { useConversa } from '../conversa/ContextoDaConversa';
import { ComprovanteModal } from '../gastos/ComprovanteModal';
import { lerEstado } from '../../hooks/useAbrirBoleto';
import { useTelaEstreita } from '../../hooks/useTela';
import { useTitulo } from '../../hooks/useTitulo';
import { dataPorExtenso, dataRelativa, diaEMes, diasAte } from '../../lib/datas';
import { formatarReais } from '../../lib/dinheiro';
import { lerAndamento } from '../boletos/situacao';
import css from './BoletoAberto.module.css';
import { PapelDoBoleto } from './PapelDoBoleto';
import { SuaDecisao } from './SuaDecisao';
import { Verificacoes } from './Verificacoes';

const VOLTAR: Record<string, string> = {
  '/boletos': 'Voltar para os boletos',
  '/gastos': 'Voltar para os gastos',
  '/indicadores': 'Voltar para os indicadores',
  '/historico': 'Voltar para o histórico',
  '/organizacao': 'Voltar para a organização',
};

export function BoletoAberto() {
  const { id = '' } = useParams();
  const { boleto, erro, tentar } = useBoleto(id);
  const [comprovante, setComprovante] = useState<string | null>(null);
  const topo = useRef<HTMLDivElement>(null);
  useTitulo(boleto ? `Boleto ${boleto.fornecedor}` : 'Boleto');

  // Depois de decidir, o resultado aparece no topo.
  const estado = boleto?.decisao?.estado;
  const estadoAnterior = useRef(estado);
  useEffect(() => {
    if (estadoAnterior.current !== estado) topo.current?.closest('main')?.scrollTo?.({ top: 0, behavior: 'smooth' });
    estadoAnterior.current = estado;
  }, [estado]);

  return (
    <div ref={topo} key={id} className={css.tela}>
      <BotaoDeVoltar />
      {!boleto && (erro ? <Falhou erro={erro} tentar={tentar} /> : <Carregando texto="Abrindo o boleto" />)}
      {boleto?.andamento && (
        <Cartao>
          <h1 className={css.titulo}>O Confere ainda está verificando este boleto</h1>
          <p className={css.explicacao}>{boleto.fornecedor}, {formatarReais(boleto.valorCentavos)}. {lerAndamento(boleto.andamento).texto}.</p>
        </Cartao>
      )}
      {boleto && !boleto.andamento && (
        <>
          <div>
            <div className={`${css.resumo} ${boleto.decisao ? '' : css.comDecisao}`}>
              {boleto.decisao ? <JaDecidido boleto={boleto} decisao={boleto.decisao} /> : <Recomendacao boleto={boleto} />}
              <Dados boleto={boleto} />
            </div>
            {!boleto.decisao && <SuaDecisao boleto={boleto} />}
          </div>
          <PapelDoBoleto boleto={boleto} />
          <Verificacoes boleto={boleto} verComprovante={setComprovante} />
        </>
      )}
      {comprovante && <ComprovanteModal id={comprovante} fechar={() => setComprovante(null)} />}
    </div>
  );
}

function BotaoDeVoltar() {
  const { state } = useLocation();
  const navegar = useNavigate();
  const conversa = useConversa();
  const estreita = useTelaEstreita();
  const { origem = '/boletos', daConversa = false } = lerEstado(state);
  const paraConversa = daConversa && estreita;
  const voltar = () => {
    if (paraConversa) conversa.abrir();
    navegar(origem);
  };
  return <Botao icone="esquerda" className={css.voltar} onClick={voltar}>{paraConversa ? 'Voltar para a conversa' : (VOLTAR[origem.split('?')[0]] ?? 'Voltar')}</Botao>;
}

function Recomendacao({ boleto }: { boleto: Boleto }) {
  const { tom, icone } = APARENCIA[boleto.resultado];
  return (
    <div className={css.recomendacao} data-tom={tom}>
      <span className={css.icone}><Icone nome={icone} tamanho={36} /></span>
      <div>
        <span className={css.resultado}>{boleto.resultado}</span>
        <h1 className={css.titulo}>{boleto.titulo}</h1>
        <p className={css.explicacao}>{boleto.explicacao}</p>
      </div>
    </div>
  );
}

function JaDecidido({ boleto, decisao }: { boleto: Boleto; decisao: DecisaoTomada }) {
  const avisar = useAvisar();
  const liberado = decisao.estado === 'RELEASED';
  const { estado: erp } = decisao.erp;
  const desfazer = useAcao((api) => api.desfazerDecisao(boleto.id), {
    aoTerminar: () => avisar(`Boleto ${boleto.fornecedor} de volta para decidir`, 'O ERP foi avisado'),
  });
  const reenviar = useAcao((api) => api.reenviarAoErp([boleto.id]));

  let destino = 'O pagamento não vai sair.';
  if (liberado) destino = `O pagamento ${diasAte(boleto.vencimento) < 0 ? 'saiu' : 'sai'} em ${diaEMes(boleto.vencimento)}, no vencimento.`;
  else if (boleto.encerrado) destino = 'O pagamento não saiu.';

  return (
    <>
      <div role="status">
        <div className={`${css.decidido} ${liberado ? css.liberado : ''}`}>
          <span className={css.selo}><Icone nome={liberado ? 'ok' : 'veto'} tamanho={28} /></span>
          <div className={css.decididoTexto}>
            <h1 className={css.titulo}>Pagamento {liberado ? 'liberado' : 'bloqueado'}</h1>
            <p>{liberado ? 'Liberado' : 'Bloqueado'} por {decisao.por.nome}{boleto.encerrado && `, em ${dataPorExtenso(decisao.dia)}`}, às {decisao.hora}. {destino}</p>
          </div>
          {!boleto.encerrado && erp === 'RECEBIDO' && <Botao disabled={desfazer.isPending} onClick={() => desfazer.mutate()}>Mudar a decisão</Botao>}
        </div>
        {erp !== 'RECEBIDO' && (
          <div className={css.erp} data-tom={erp === 'FALHOU' ? 'nao-pagar' : 'neutro'}>
            <Icone nome={erp === 'FALHOU' ? 'exclamacao' : 'relogio'} />
            <span className={css.erpTexto}>{erp === 'FALHOU' ? <><b>O ERP não respondeu.</b> A decisão está guardada.</> : <b>Enviando a decisão ao ERP</b>}</span>
            {erp === 'FALHOU' && <Botao tipo="primario" disabled={reenviar.isPending} onClick={() => reenviar.mutate()}>Tentar de novo</Botao>}
          </div>
        )}
      </div>
      <div className={css.contexto}>
        <div data-tom={APARENCIA[boleto.resultado].tom}>
          <span className={css.rotulo}>O que o Confere recomendou</span>
          <span className={css.resultado}>{boleto.resultado}</span><span className={css.medio}>. {boleto.titulo}</span>
        </div>
        {decisao.motivo && <div><span className={css.rotulo}>Motivo de {decisao.por.nome}</span>{decisao.motivo}</div>}
      </div>
    </>
  );
}

function Dados({ boleto }: { boleto: Boleto }) {
  return (
    <dl className={css.dados}>
      <div><dt>Fornecedor no boleto</dt><dd>{boleto.fornecedor}</dd></div>
      <div><dt>Valor a pagar</dt><dd>{formatarReais(boleto.valorCentavos)}</dd></div>
      <div><dt>Vencimento</dt><dd>{dataRelativa(boleto.vencimento)}<span>, {diaEMes(boleto.vencimento)}</span></dd></div>
      {boleto.incluidoPor && <div><dt>Incluído por</dt><dd>{boleto.incluidoPor.nome}</dd></div>}
    </dl>
  );
}
