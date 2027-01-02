import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useIndicadores } from '../../api/consultas';
import type { CustoPorBoleto, Indicadores as Dados, PeriodoIndicadores, TipoDeProblema } from '../../api/types';
import { useUsuario } from '../../auth/Sessao';
import { Carregando, Cartao, Falhou, Pagina, QuadroDeIcone } from '../../components/Basicos';
import { Icone, type NomeDoIcone } from '../../components/Icone';
import { useTitulo } from '../../hooks/useTitulo';
import { mesCurto, mesDeHoje } from '../../lib/datas';
import { formatarReais, formatarReaisCurto } from '../../lib/dinheiro';
import { plural } from '../../lib/texto';
import css from './Indicadores.module.css';

const PROBLEMAS: Record<TipoDeProblema, { nome: string; icone: NomeDoIcone }> = {
  golpe: { nome: 'Golpe', icone: 'perigo' },
  'ja-pago': { nome: 'Boleto que já tinha sido pago', icone: 'copia' },
  'nao-pedido': { nome: 'Cobrança que ninguém pediu', icone: 'caixa' },
  'valor-a-mais': { nome: 'Valor cobrado a mais', icone: 'barras' },
};
const ALTURA = 120;
const porcento = ({ quantidade, total }: { quantidade: number; total: number }) => `${Math.round((quantidade / total) * 100)}%`;

export function Indicadores() {
  const [periodo, setPeriodo] = useState<PeriodoIndicadores>('seis-meses');
  const { data, error, refetch } = useIndicadores(periodo);
  useTitulo('Indicadores');
  const mes = mesDeHoje();
  const opcoes: [PeriodoIndicadores, string][] = [['mes', mes[0].toUpperCase() + mes.slice(1)], ['seis-meses', 'Últimos 6 meses']];

  return (
    <Pagina
      titulo="Indicadores"
      descricao="O que o Confere trouxe para a Móveis Aurora. Números de exemplo."
      acao={
        <div role="group" aria-label="Período" className={css.periodo}>
          {opcoes.map(([valor, nome]) => <button key={valor} type="button" aria-pressed={periodo === valor} onClick={() => setPeriodo(valor)}>{nome}</button>)}
        </div>
      }
    >
      {!data && (error ? <Falhou erro={error} tentar={() => void refetch()} /> : <Carregando texto="Somando os resultados" />)}
      {data && (
        <>
          <DinheiroProtegido dados={data} />
          <div className={css.cartoes}>
            <Numero icone="perigo" nome="Golpes barrados" valor={String(data.golpesBarrados)} texto={data.golpesBarrados ? 'O dinheiro iria para outra empresa' : 'Nenhum bloqueado no período'} />
            <Numero icone="certo" nome="Certos sem precisar analisar" valor={porcento(data.certosSemAnalise)} texto={`${data.certosSemAnalise.quantidade} de ${data.certosSemAnalise.total} boletos`} />
            <Numero
              icone="agenda" nome="Decididos antes do vencimento" valor={data.noPrazo.total ? porcento(data.noPrazo) : 'Nenhum'}
              texto={data.noPrazo.total ? `${data.noPrazo.quantidade} de ${data.noPrazo.total} decisões` : 'Ninguém decidiu nenhum ainda'}
            />
          </div>
          <Problemas problemas={data.problemas} />
          {data.custos && <Custos custos={data.custos} />}
        </>
      )}
    </Pagina>
  );
}

function DinheiroProtegido({ dados: { protegidoCentavos, gastoCentavos, esperando, porMes } }: { dados: Dados }) {
  const { administrador } = useUsuario();
  const maior = Math.max(1, ...porMes.map((m) => m.protegidoCentavos + m.esperandoCentavos));
  let retorno = 'Aparece aqui quando você bloqueia um boleto com problema';
  if (protegidoCentavos && !administrador) retorno = 'Em boletos com problema que foram bloqueados';
  else if (protegidoCentavos && gastoCentavos) retorno = `Para cada ${formatarReais(100)} gasto em pesquisas, ${formatarReais((protegidoCentavos / gastoCentavos) * 100)} protegidos`;

  return (
    <Cartao className={css.protegido}>
      <div className={css.total}>
        <h2><Icone nome="escudo" />Dinheiro protegido</h2>
        <b className={css.grande}>{formatarReais(protegidoCentavos)}</b>
        <span className={css.medio}>{retorno}</span>
        {esperando.boletos > 0 && (
          <div className={css.esperando}>
            <span><b>Mais {formatarReais(esperando.valorCentavos)}</b>{plural(esperando.boletos, 'boleto com problema espera', 'boletos com problema esperam')} uma decisão</span>
            <Link to="/boletos" className={css.decidir}>Decidir agora</Link>
          </div>
        )}
      </div>
      <figure className={css.grafico}>
        <figcaption>Dinheiro protegido por mês, em reais</figcaption>
        <ol className={css.colunas}>
          {porMes.map(({ mes, protegidoCentavos: valor, esperandoCentavos: espera, noPeriodo }) => (
            <li key={mes} data-periodo={noPeriodo}>
              <span className={css.valor} data-so-espera={!valor && espera > 0}>{formatarReaisCurto(valor || espera).slice(3)}</span>
              {espera > 0 && <span className={css.barraEmEspera} style={{ height: (espera / maior) * ALTURA }} />}
              <span className={css.barra} style={{ height: (valor / maior) * ALTURA }} />
              <span className={css.mes}>{mesCurto(mes)}</span>
            </li>
          ))}
        </ol>
        {esperando.boletos > 0 && <span className={css.legenda}>Esperando uma decisão</span>}
      </figure>
    </Cartao>
  );
}

const Numero = ({ icone, nome, valor, texto }: { icone: NomeDoIcone; nome: string; valor: string; texto: string }) => (
  <Cartao className={css.numero}><h2><Icone nome={icone} />{nome}</h2><b>{valor}</b><span>{texto}</span></Cartao>
);

function Problemas({ problemas }: { problemas: Dados['problemas'] }) {
  return (
    <Cartao className={css.problemas}>
      <h2>Problemas bloqueados</h2>
      {!problemas.length && <p className={css.fraco}>Nenhum neste período. Quando alguém bloqueia um boleto com problema, ele entra aqui.</p>}
      {problemas.map(({ tipo, boletos, valorCentavos }) => (
        <div key={tipo} className={css.problema}>
          <span className={css.tipo}>
            <QuadroDeIcone icone={PROBLEMAS[tipo].icone} tamanho={40} desenho={20} />
            <span><b>{PROBLEMAS[tipo].nome}</b><span>{plural(boletos, 'boleto', 'boletos')}</span></span>
          </span>
          <span className={css.medida}>
            <span className={css.pista}><span style={{ width: `${Math.max(2, (valorCentavos / problemas[0].valorCentavos) * 100)}%` }} /></span>
            <b>{formatarReais(valorCentavos)}</b>
          </span>
        </div>
      ))}
    </Cartao>
  );
}

function Custos({ custos }: { custos: NonNullable<Dados['custos']> }) {
  const somar = (c: CustoPorBoleto) => c.perdasCentavos + c.pesquisasCentavos + c.trabalhoCentavos;
  const jeitos: [nome: string, texto: string, custo: CustoPorBoleto, tom?: string][] = [
    ['Sem verificar', 'Os problemas são pagos', custos.semVerificar, 'nao-pagar'],
    ['Pesquisando todos', 'Uma pesquisa por boleto', custos.pesquisandoTodos],
    ['Com o Confere', 'Só pesquisa quando há dúvida', custos.comConfere, 'pode-pagar'],
  ];
  return (
    <Cartao>
      <h2>Com o Confere, cada boleto custa {formatarReais(somar(custos.comConfere))}</h2>
      <p className={css.fraco}>Custo médio por boleto em três jeitos de trabalhar</p>
      <div className={css.rolar} tabIndex={0} role="region" aria-label="Custo médio por boleto">
        <table className={css.tabela}>
          <thead><tr>{['Jeito de trabalhar', 'Perdas', 'Pesquisas', 'Trabalho', 'Total por boleto'].map((t) => <th key={t} scope="col">{t}</th>)}</tr></thead>
          <tbody>
            {jeitos.map(([nome, texto, custo, tom]) => (
              <tr key={nome} data-tom={tom}>
                <th scope="row">{nome}<span>{texto}</span></th>
                <td>{formatarReais(custo.perdasCentavos)}</td>
                <td>{formatarReais(custo.pesquisasCentavos)}</td>
                <td>{formatarReais(custo.trabalhoCentavos)}</td>
                <td>{formatarReais(somar(custo))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className={css.calculo}>
        <summary>Como calculamos</summary>
        <p>Perdas são os boletos com problema que seriam pagos. Em valor cobrado a mais, conta só a diferença. Trabalho considera R$ 40,00 por hora: 1 minuto por boleto sem verificar, 5 minutos pesquisando todos e 1 minuto e meio com o Confere. São hipóteses, até existirem números reais.</p>
      </details>
    </Cartao>
  );
}
