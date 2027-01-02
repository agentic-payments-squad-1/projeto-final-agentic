import { useRef, useState } from 'react';
import { useDecisoes } from '../../api/consultas';
import type { FiltroDecisoes, RegistroDecisao } from '../../api/types';
import { Carregando, Falhou, QuadroDeIcone, Selo } from '../../components/Basicos';
import { Icone, type NomeDoIcone } from '../../components/Icone';
import type { Tom } from '../../components/resultado';
import { useAbrirBoleto } from '../../hooks/useAbrirBoleto';
import { useTitulo } from '../../hooks/useTitulo';
import { diaDeLista } from '../../lib/datas';
import { formatarReais } from '../../lib/dinheiro';
import { normalizar, plural } from '../../lib/texto';
import { somarValores } from '../boletos/situacao';
import { Filtros } from '../registros/Filtros';
import { Lista, Quando } from '../registros/Lista';
import css from '../registros/Registros.module.css';
import { useFiltroNaUrl } from '../registros/useFiltroNaUrl';

const RESULTADOS: [FiltroDecisoes['resultado'], string][] = [
  ['', 'Tudo'], ['Não pagar', 'Não pagar'], ['Confirmar antes', 'Confirmar antes'], ['Pode pagar', 'Pode pagar'],
];
const ACOES: [FiltroDecisoes['acao'], string][] = [
  ['', 'Tudo'], ['RELEASE', 'Liberado'], ['RELEASE_COM_AVISO', 'Liberado com aviso'], ['HOLD', 'Bloqueado'], ['UNDO', 'Voltou atrás'],
];

export function Historico() {
  const { base, ler, lerOpcao, mudar, limpar, irParaPagina } = useFiltroNaUrl();
  const { data: pagina, error, refetch } = useDecisoes({ ...base, resultado: lerOpcao('resultado', RESULTADOS), acao: lerOpcao('acao', ACOES) });
  const inicio = useRef<HTMLDivElement>(null);
  useTitulo('Histórico');

  if (!pagina) return error ? <Falhou erro={error} tentar={() => void refetch()} /> : <Carregando texto="Buscando o histórico" />;
  return (
    <div ref={inicio} className={css.lista} style={{ maxWidth: 1000, margin: '0 auto' }}>
      <Filtros
        titulo={<><h1>Histórico</h1><span role="status">{plural(pagina.total, 'registro', 'registros')} de decisões</span></>}
        busca="Buscar fornecedor"
        grupos={[
          { chave: 'resultado', nome: 'O Confere disse', opcoes: RESULTADOS },
          { chave: 'acao', nome: 'O que foi feito', opcoes: ACOES },
          { chave: 'pessoa', nome: 'Quem decidiu', opcoes: [['', 'Todos'], ...pagina.pessoas.map((p) => [p.id, p.nome] as const)] },
        ]}
        total={pagina.total} ler={ler} mudar={mudar} limpar={limpar}
      />
      <Lista
        pagina={pagina}
        resumirMes={(mes) => plural(mes.registros, 'registro', 'registros')}
        linha={(registro) => <Linha registro={registro} busca={base.busca} />}
        irParaPagina={(n) => { irParaPagina(n); inicio.current?.scrollIntoView?.({ block: 'start' }); }}
      />
    </div>
  );
}

const ACAO: Record<RegistroDecisao['acao'], { verbo: string; icone: NomeDoIcone; tom: Tom }> = {
  RELEASE: { verbo: 'Liberou', icone: 'ok', tom: 'pode-pagar' },
  HOLD: { verbo: 'Bloqueou', icone: 'veto', tom: 'nao-pagar' },
  UNDO: { verbo: 'Voltou atrás em', icone: 'volta', tom: 'confirmar' },
};

function Linha({ registro: r, busca }: { registro: RegistroDecisao; busca: string }) {
  const abrir = useAbrirBoleto();
  const [aberto, setAberto] = useState(false);
  const um = r.boletos.length === 1;
  const { verbo, icone, tom } = ACAO[r.acao];
  const problema = r.problemas[0] && r.problemas[0] + (r.problemas.length > 1 ? `, e mais ${plural(r.problemas.length - 1, 'problema', 'problemas')}` : '');
  const detalhe = r.motivo ? `Motivo: ${r.motivo}` : r.acao === 'UNDO' ? `Antes estava ${r.antes}` : um ? '' : listarNomes(r, busca);
  const valor = formatarReais(somarValores(r.boletos));

  return (
    <>
      <button type="button" className={css.linha} aria-expanded={um ? undefined : aberto} onClick={() => (um ? abrir(r.boletos[0].id) : setAberto(!aberto))}>
        <Quando registro={r} />
        <QuadroDeIcone icone={icone} tom={tom} tamanho={32} desenho={18} />
        <span className={css.texto}>
          <b>{verbo} {um ? r.boletos[0].fornecedor : plural(r.boletos.length, 'boleto', 'boletos')}</b>
          <b className={css.soEstreito}>{valor}</b>
          {problema && <span className={css.forte}>{problema}</span>}
          {detalhe && <span className={css.detalhe}>{detalhe}</span>}
          <span className={`${css.soEstreito} ${css.detalhe}`}>Por {r.pessoa.nome}</span>
          <span className={`${css.soEstreito} ${css.seloEData}`}><Selo resultado={r.resultado} />{diaDeLista(r.dia)}, {r.hora}</span>
          {r.erp.estado !== 'RECEBIDO' && (
            <span className={css.etiqueta} data-tom={r.erp.estado === 'FALHOU' ? 'nao-pagar' : 'neutro'}>{r.erp.estado === 'FALHOU' ? 'O ERP não respondeu' : 'Enviando ao ERP'}</span>
          )}
        </span>
        <span className={css.resultado}><Selo resultado={r.resultado} /></span>
        <span className={css.quem}>{r.pessoa.nome}</span>
        <span className={`${css.valor} ${css.soEmColunas}`}>{valor}</span>
        <span className={css.seta}><Icone nome={um ? 'direita' : 'abaixo'} /></span>
      </button>
      {aberto && (
        <div className={css.aberto}>
          <div className={css.boletos}>
            {r.boletos.map((b) => (
              <button key={b.id} type="button" onClick={() => abrir(b.id)}><span>{b.fornecedor}</span><b>{formatarReais(b.valorCentavos)}</b><Icone nome="direita" tamanho={18} /></button>
            ))}
          </div>
          <span className={css.detalhe}>{descreverErp(r)}</span>
        </div>
      )}
    </>
  );
}

/** Quem foi buscado aparece primeiro, para a pessoa entender por que a linha está ali. */
function listarNomes(r: RegistroDecisao, busca: string): string {
  const procurado = normalizar(busca.trim());
  const nomes = [...new Set(r.boletos.map((b) => b.fornecedor))];
  if (procurado) nomes.sort((a, b) => Number(normalizar(b).includes(procurado)) - Number(normalizar(a).includes(procurado)));
  return nomes.slice(0, 2).join(', ') + (nomes.length > 2 ? ` e mais ${nomes.length - 2}` : '');
}

function descreverErp({ erp, hora }: RegistroDecisao): string {
  if (erp.estado === 'ENVIANDO') return 'Enviando ao ERP.';
  if (erp.estado === 'FALHOU') return `O ERP não respondeu em ${plural(erp.falhas, 'boleto', 'boletos')}. A decisão está guardada.`;
  return `O ERP recebeu às ${erp.hora ?? hora}.`;
}
