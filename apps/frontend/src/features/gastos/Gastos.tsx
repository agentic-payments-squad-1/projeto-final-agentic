import { useRef, useState } from 'react';
import { useAcao, useGastos, useResumoDeGastos } from '../../api/consultas';
import type { FiltroGastos, RegistroGasto, ResumoDeGastos } from '../../api/types';
import { useUsuario } from '../../auth/Sessao';
import { useAvisar } from '../../components/Avisos';
import { Carregando, Cartao, Falhou, Pagina, QuadroDeIcone } from '../../components/Basicos';
import { Botao } from '../../components/Botao';
import { Icone } from '../../components/Icone';
import { useTitulo } from '../../hooks/useTitulo';
import { dataNumerica, diaDeLista, mesDeHoje } from '../../lib/datas';
import { formatarReais } from '../../lib/dinheiro';
import { plural } from '../../lib/texto';
import { Filtros, type GrupoDeFiltro } from '../registros/Filtros';
import { Lista, Quando } from '../registros/Lista';
import lista from '../registros/Registros.module.css';
import { useFiltroNaUrl } from '../registros/useFiltroNaUrl';
import { ComprovanteModal } from './ComprovanteModal';
import css from './Gastos.module.css';
import { MudarLimite } from './MudarLimite';

export function Gastos() {
  const { administrador } = useUsuario();
  const { data: resumo, error, refetch } = useResumoDeGastos();
  const [mudando, setMudando] = useState(false);
  const filtro = useFiltroNaUrl();
  useTitulo('Gastos');

  return (
    <Pagina
      titulo={administrador ? 'Gastos do Confere' : 'Seus gastos'}
      descricao={administrador
        ? 'Quando tem dúvida sobre um boleto, o Confere paga uma pesquisa sobre a empresa que vai receber. Aqui estão os gastos de todos.'
        : 'Quando tem dúvida sobre um boleto seu, o Confere paga uma pesquisa sobre a empresa que vai receber.'}
    >
      {!resumo && (error ? <Falhou erro={error} tentar={() => void refetch()} /> : <Carregando texto="Somando os gastos" />)}
      {resumo && !administrador && <MeuGasto resumo={resumo} />}
      {resumo && administrador && (
        <>
          <div className={css.cartoes}>
            <GastoDeTodos resumo={resumo} verPessoa={(pessoa) => filtro.mudar({ pessoa, periodo: 'mes', tipo: '', busca: '' })} />
            <Limite resumo={resumo} mudando={mudando} mudar={() => setMudando(true)} />
          </div>
          {mudando && <MudarLimite limite={resumo.limite} fechar={() => setMudando(false)} />}
        </>
      )}
      <HistoricoDeGastos administrador={administrador} filtro={filtro} />
    </Pagina>
  );
}

function MeuGasto({ resumo: { gastoCentavos, pesquisas, limite } }: { resumo: ResumoDeGastos }) {
  return (
    <Cartao className={css.cartao}>
      <h2>Gasto com os seus boletos em {mesDeHoje()}</h2>
      <p className={css.numero}><b>{formatarReais(gastoCentavos)}</b>{pesquisas ? `em ${plural(pesquisas, 'pesquisa', 'pesquisas')}` : 'nenhuma pesquisa ainda'}</p>
      {limite.pausado && <p className={css.pausa}>Compras pausadas por um administrador. Boletos com dúvida ficam em Confirmar antes.</p>}
    </Cartao>
  );
}

function GastoDeTodos({ resumo: { gastoCentavos, limite, porPessoa }, verPessoa }: { resumo: ResumoDeGastos; verPessoa: (id: string) => void }) {
  return (
    <Cartao className={css.cartao}>
      <h2>Gasto de todos em {mesDeHoje()}</h2>
      <p className={css.numero}><b>{formatarReais(gastoCentavos)}</b>de {formatarReais(limite.porMesCentavos)} autorizados</p>
      <div className={css.trilho}><div style={{ width: `${Math.min(100, (gastoCentavos / limite.porMesCentavos) * 100)}%` }} /></div>
      <span className={css.fraco}>Ainda pode gastar {formatarReais(Math.max(0, limite.porMesCentavos - gastoCentavos))} neste mês</span>
      <div role="group" aria-label="Gasto por pessoa" className={css.pessoas}>
        {porPessoa.map(({ pessoa, pesquisas, gastoCentavos: valor }) => (
          <button key={pessoa.id} type="button" title="Ver só os gastos desta pessoa" onClick={() => verPessoa(pessoa.id)}>
            <span>{pessoa.nome}</span>
            <span className={css.fraco}>{pesquisas ? plural(pesquisas, 'pesquisa', 'pesquisas') : 'Nenhuma pesquisa'}</span>
            <b>{formatarReais(valor)}</b>
          </button>
        ))}
      </div>
    </Cartao>
  );
}

function Limite({ resumo: { limite }, mudando, mudar }: { resumo: ResumoDeGastos; mudando: boolean; mudar: () => void }) {
  const avisar = useAvisar();
  const pausar = useAcao<boolean>((api, pausado) => api.pausarCompras(pausado), {
    aoTerminar: (pausado) => (pausado
      ? avisar('Compras pausadas', 'Boletos com dúvida ficam em Confirmar antes')
      : avisar('Compras permitidas de novo', 'O Confere pode pesquisar dentro do limite')),
  });
  return (
    <Cartao className={css.cartao}>
      <h2>Limite autorizado</h2>
      <dl className={css.limite}>
        <div><dt>Por pesquisa</dt><dd>até {formatarReais(limite.porPesquisaCentavos)}</dd></div>
        <div><dt>Por mês</dt><dd>até {formatarReais(limite.porMesCentavos)}</dd></div>
        <div><dt>Válido até</dt><dd>{dataNumerica(limite.validoAte)}</dd></div>
        <div><dt>Autorizado por</dt><dd>{limite.por.nome}<span>Em {dataNumerica(limite.em)}</span></dd></div>
      </dl>
      {limite.pausado && <p className={css.pausa}>Compras pausadas. Boletos com dúvida ficam em Confirmar antes.</p>}
      {!mudando && (
        <div className={`${css.acoes} ${css.lado}`}>
          <Botao icone="lapis" onClick={mudar}>Mudar limite</Botao>
          <Botao icone={limite.pausado ? 'continuar' : 'pausar'} disabled={pausar.isPending} onClick={() => pausar.mutate(!limite.pausado)}>
            {limite.pausado ? 'Permitir compras de novo' : 'Pausar compras'}
          </Botao>
        </div>
      )}
    </Cartao>
  );
}

function HistoricoDeGastos({ administrador, filtro }: { administrador: boolean; filtro: ReturnType<typeof useFiltroNaUrl> }) {
  const { base, ler, lerOpcao, mudar, limpar, irParaPagina } = filtro;
  const TIPOS: [FiltroGastos['tipo'], string][] = [
    ['', 'Tudo'], ['compra', 'Pesquisas pagas'], ['outros', administrador ? 'Limites e recusas' : 'Pedidos recusados'],
  ];
  const tipo = lerOpcao('tipo', TIPOS);
  const { data: pagina, error, refetch } = useGastos({ ...base, tipo });
  const [comprovante, setComprovante] = useState<string | null>(null);
  const inicio = useRef<HTMLDivElement>(null);

  if (!pagina) return error ? <Falhou erro={error} tentar={() => void refetch()} /> : <Carregando texto="Buscando o histórico" />;
  const contar = (n: { compras: number; gastoCentavos: number }) => `${plural(n.compras, 'pesquisa', 'pesquisas')}, ${formatarReais(n.gastoCentavos)}`;
  const grupos: GrupoDeFiltro[] = [{ chave: 'tipo', nome: 'Tipo', opcoes: TIPOS }];
  if (administrador) grupos.push({ chave: 'pessoa', nome: 'De quem', opcoes: [['', 'Todos'], ...pagina.pessoas.map((p) => [p.id, p.nome] as const)] });

  return (
    <div ref={inicio} className={lista.lista}>
      <Filtros
        titulo={<><h2>{administrador ? 'Histórico de todos' : 'Seu histórico de gastos'}</h2><span role="status">{tipo === 'outros' ? plural(pagina.total, 'registro', 'registros') : contar(pagina)}</span></>}
        busca="Buscar empresa" grupos={grupos} total={pagina.total} ler={ler} mudar={mudar} limpar={limpar}
      />
      <Lista
        pagina={pagina} resumirMes={contar}
        linha={(registro) => <Linha registro={registro} administrador={administrador} abrir={setComprovante} />}
        irParaPagina={(n) => { irParaPagina(n); inicio.current?.scrollIntoView?.({ block: 'start' }); }}
      />
      {comprovante && <ComprovanteModal id={comprovante} fechar={() => setComprovante(null)} />}
    </div>
  );
}

function descrever(r: RegistroGasto) {
  switch (r.tipo) {
    case 'compra': return { icone: 'recibo', tom: 'neutro', titulo: r.fornecedor, detalhe: r.porque, resumo: r.descoberta, valor: formatarReais(r.custoCentavos) } as const;
    case 'recusa': return { icone: 'veto', tom: 'nao-pagar', titulo: 'Pedido recusado', detalhe: `${r.pessoa.nome} pediu: "${r.pedido}"`, resumo: `${r.explicacao} Nada foi cobrado.`, valor: formatarReais(0) } as const;
    case 'limite': return { icone: 'carteira', tom: 'neutro', titulo: `${r.pessoa.nome} ${r.acao}`, detalhe: r.detalhe, resumo: r.resumo, valor: '' } as const;
  }
}

function Linha({ registro: r, administrador, abrir }: { registro: RegistroGasto; administrador: boolean; abrir: (id: string) => void }) {
  const { icone, tom, titulo, detalhe, resumo, valor } = descrever(r);
  const conteudo = (
    <>
      <Quando registro={r} />
      <QuadroDeIcone icone={icone} tom={tom} tamanho={32} desenho={18} />
      <span className={lista.texto}>
        <b>{titulo}</b>
        <span className={lista.detalhe}>{detalhe}</span>
        {administrador && <span className={`${lista.soEstreito} ${lista.detalhe}`}>De {r.pessoa.nome}</span>}
        <span className={`${lista.soEstreito} ${lista.forte}`}>{resumo}</span>
        <span className={`${lista.soEstreito} ${lista.detalhe}`}>{diaDeLista(r.dia)}, {r.hora}</span>
      </span>
      {administrador && <span className={lista.quem}>{r.pessoa.nome}</span>}
      <span className={lista.achou}>{resumo}</span>
      <span className={lista.valor}>{valor}</span>
      <span className={lista.seta}>{r.tipo === 'compra' && <Icone nome="direita" />}</span>
    </>
  );
  return r.tipo === 'compra'
    ? <button type="button" className={lista.linha} onClick={() => abrir(r.comprovanteId)}>{conteudo}</button>
    : <div className={lista.linha}>{conteudo}</div>;
}
