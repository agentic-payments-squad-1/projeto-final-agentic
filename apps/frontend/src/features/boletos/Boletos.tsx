import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAcao, useLote } from '../../api/consultas';
import type { Boleto, LoteDoDia } from '../../api/types';
import { Carregando, Cartao, Falhou, Pagina, QuadroDeIcone } from '../../components/Basicos';
import { Botao, BotaoDeIcone } from '../../components/Botao';
import { Icone } from '../../components/Icone';
import { APARENCIA } from '../../components/resultado';
import { useAbrirBoleto } from '../../hooks/useAbrirBoleto';
import { useTitulo } from '../../hooks/useTitulo';
import { dataRelativa, diaEMes, diasAte } from '../../lib/datas';
import { formatarReais } from '../../lib/dinheiro';
import { plural } from '../../lib/texto';
import css from './Boletos.module.css';
import { IncluirBoleto } from './IncluirBoleto';
import { lerAndamento, lerDecisao, lerErp, separar, somarValores } from './situacao';

export function Boletos() {
  const { data: lote, error, refetch } = useLote();
  useTitulo('Boletos');
  if (error && !lote) return <Falhou erro={error} tentar={() => void refetch()} />;
  if (!lote) return <Carregando texto="Buscando os boletos" />;
  return <BoletosDoDia lote={lote} />;
}

function BoletosDoDia({ lote }: { lote: LoteDoDia }) {
  const [parametros, setParametros] = useSearchParams();
  const [incluindo, setIncluindo] = useState(false);
  const { verificando, paraDecidir, decididos, comProblema, certos, prontos } = separar(lote.boletos);
  const vendoDecididos = parametros.get('aba') === 'decididos';

  const resumo = [
    comProblema.length && plural(comProblema.length, 'tem problema', 'têm problema'),
    certos.length && plural(certos.length, 'está certo', 'estão certos'),
  ].filter(Boolean).join(' e ');

  let titulo = 'Todos os boletos já foram decididos';
  let descricao = 'Veja em "Já decididos" o que o ERP recebeu.';
  if (verificando.length) {
    titulo = `O Confere está verificando ${plural(verificando.length, 'boleto', 'boletos')}`;
    descricao = paraDecidir.length ? 'Você já pode decidir os que ficaram prontos.' : 'Eles aparecem aqui embaixo conforme ficam prontos.';
  } else if (paraDecidir.length) {
    titulo = `Você tem ${plural(paraDecidir.length, 'boleto', 'boletos')} para decidir`;
    descricao = `Todos verificados às ${lote.verificadoAs}. ${resumo}.`;
  }

  const aba = (nome: string, quantos: number, ativa: boolean, valor: string) => (
    <button type="button" className={css.aba} aria-pressed={ativa} onClick={() => setParametros(valor ? { aba: valor } : {}, { replace: true })}>
      {nome} ({quantos})
    </button>
  );

  return (
    <Pagina titulo={titulo} descricao={descricao} acao={<Botao icone="mais" onClick={() => setIncluindo(true)}>Incluir boleto</Botao>}>
      {verificando.length > 0 && <VerificandoAgora verificando={verificando} prontos={prontos} total={lote.boletos.length} />}
      <div role="group" aria-label="Boletos" className={css.abas}>
        {aba('Para decidir', paraDecidir.length, !vendoDecididos, '')}
        {aba('Já decididos', decididos.length, vendoDecididos, 'decididos')}
      </div>
      {vendoDecididos ? <Decididos boletos={decididos} /> : (
        <>
          {comProblema.length > 0 && <ComProblema boletos={comProblema} />}
          {certos.length > 0 && <Certos boletos={certos} />}
        </>
      )}
      {incluindo && <IncluirBoleto fechar={() => setIncluindo(false)} />}
    </Pagina>
  );
}

function VerificandoAgora({ verificando, prontos, total }: { verificando: Boleto[]; prontos: number; total: number }) {
  const agora = verificando.filter((b) => b.andamento!.fase !== 'NA_FILA');
  const naFila = verificando.length - agora.length;
  return (
    <Cartao semEspaco aria-label="Verificando agora">
      <div className={css.progresso}>
        <span className={css.progressoTopo}><b>Verificando agora</b><span className={css.fraco}>{prontos} de {total} prontos</span></span>
        <div className={css.trilho} role="progressbar" aria-label="Boletos prontos" aria-valuenow={prontos} aria-valuemin={0} aria-valuemax={total}>
          <div style={{ width: `${(prontos / total) * 100}%` }} />
        </div>
      </div>
      {agora.map((b) => {
        const { texto, icone } = lerAndamento(b.andamento!);
        return (
          <div key={b.id} className={css.verificando}>
            <QuadroDeIcone icone={icone} tamanho={40} desenho={20} />
            <span className={css.cresce}><b>{b.fornecedor}</b><span className={css.fraco}>{texto}</span></span>
            <span className={css.valorMedio}>{formatarReais(b.valorCentavos)}</span>
          </div>
        );
      })}
      {naFila > 0 && <div className={css.fila}><Icone nome="relogio" tamanho={18} />Mais {naFila} na fila</div>}
    </Cartao>
  );
}

function ComProblema({ boletos }: { boletos: Boleto[] }) {
  const abrir = useAbrirBoleto();
  return (
    <section className={css.grupo}>
      <h2>Olhe estes com calma</h2>
      {boletos.map((b) => {
        const { tom, icone } = APARENCIA[b.resultado];
        return (
          <button key={b.id} type="button" className={css.problema} data-tom={tom} onClick={() => abrir(b.id)}>
            <span className={css.quem}>
              <QuadroDeIcone icone={icone} tom={tom} />
              <span className={css.textos}>
                <span className={css.resultado}>{b.resultado}</span>
                <span className={css.nome}>{b.fornecedor}</span>
                <span className={css.medio}>{b.resumo}</span>
              </span>
            </span>
            <span className={css.dado}><span>Valor</span><b>{formatarReais(b.valorCentavos)}</b></span>
            <span className={css.dado}><span>Vencimento</span>{diasAte(b.vencimento) <= 1 ? <b>{dataRelativa(b.vencimento)}</b> : dataRelativa(b.vencimento)}</span>
            <span className={css.verEDecidir}>Ver e decidir</span>
          </button>
        );
      })}
    </section>
  );
}

function Certos({ boletos }: { boletos: Boleto[] }) {
  const abrir = useAbrirBoleto();
  const [escolhendo, setEscolhendo] = useState(false);
  const [fora, setFora] = useState<ReadonlySet<string>>(new Set());
  const marcados = boletos.filter((b) => !fora.has(b.id));
  const liberar = useAcao<string[]>((api, ids) => api.liberarEmLote(ids), {
    aoTerminar: () => { setEscolhendo(false); setFora(new Set()); },
  });
  const trocar = (id: string) => setFora((antes) => {
    const novo = new Set(antes);
    if (!novo.delete(id)) novo.add(id);
    return novo;
  });

  return (
    <section className={css.grupo}>
      <h2>Estes podem ser pagos</h2>
      <Cartao className={css.certos}>
        <div className={css.certosTopo}>
          <span className={css.quem}>
            <QuadroDeIcone icone="certo" tom="pode-pagar" />
            <span className={css.textos}>
              <span className={css.nome}>{plural(boletos.length, 'boleto certo', 'boletos certos')}, {formatarReais(somarValores(marcados))}</span>
              <span className={css.medio}>Empresa, banco e valor iguais às outras vezes</span>
            </span>
          </span>
          <Botao aria-expanded={escolhendo} onClick={() => setEscolhendo(!escolhendo)}>{escolhendo ? 'Fechar lista' : 'Ver quais são'}</Botao>
          <Botao tipo="primario" disabled={!marcados.length || liberar.isPending} onClick={() => liberar.mutate(marcados.map((b) => b.id))}>
            {marcados.length === 1 ? 'Liberar 1' : `Liberar os ${marcados.length}`}
          </Botao>
        </div>
        {escolhendo && (
          <div className={css.escolha}>
            {boletos.map((b) => (
              <div key={b.id} className={css.opcao}>
                <label><input type="checkbox" checked={!fora.has(b.id)} onChange={() => trocar(b.id)} />{b.fornecedor}</label>
                <span className={css.vence}>Vence em {diaEMes(b.vencimento)}</span>
                <span className={css.valorDireita}>{formatarReais(b.valorCentavos)}</span>
                <BotaoDeIcone icone="direita" rotulo={`Abrir boleto ${b.fornecedor}`} className={css.seta} onClick={() => abrir(b.id)} />
              </div>
            ))}
            <p className={css.dica}>Desmarque os que você não quer liberar agora.</p>
          </div>
        )}
      </Cartao>
    </section>
  );
}

function Decididos({ boletos }: { boletos: Boleto[] }) {
  const abrir = useAbrirBoleto();
  if (!boletos.length) return <p className={css.vazio}>Nenhum ainda. Quando alguém libera ou bloqueia um boleto, ele aparece aqui.</p>;
  return (
    <Cartao semEspaco>
      {boletos.map((b) => {
        const decisao = lerDecisao(b.decisao!);
        const erp = lerErp(b.decisao!);
        return (
          <button key={b.id} type="button" className={css.decidido} onClick={() => abrir(b.id)}>
            <QuadroDeIcone icone={decisao.icone} tom={decisao.tom} tamanho={32} desenho={18} />
            <span className={css.cresce}>
              <b>{b.fornecedor}</b>
              <span className={css.detalhe}>{decisao.texto}, às {b.decisao!.hora}</span>
              {b.decisao!.motivo && <span className={css.detalhe}>Motivo: {b.decisao!.motivo}</span>}
            </span>
            <span className={css.erp} data-tom={erp.tom}><Icone nome={erp.icone} tamanho={18} />{erp.texto}</span>
            <span className={css.valorDireita}><b>{formatarReais(b.valorCentavos)}</b></span>
            <span className={css.fraco}><Icone nome="direita" /></span>
          </button>
        );
      })}
    </Cartao>
  );
}
