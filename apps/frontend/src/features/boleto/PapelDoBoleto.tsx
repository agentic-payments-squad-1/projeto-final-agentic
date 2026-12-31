import type { CSSProperties, ReactNode } from 'react';
import type { Boleto, Verificacao } from '../../api/types';
import { Cartao } from '../../components/Basicos';
import { dataNumerica } from '../../lib/datas';
import { formatarReais } from '../../lib/dinheiro';
import { formatarLinhaDigitavel } from '../../lib/linhaDigitavel';
import { plural } from '../../lib/texto';
import { SITUACOES, VERIFICACOES, temProblema } from '../boletos/situacao';
import { APARENCIA } from '../../components/resultado';
import { GraficoDeValores } from './GraficoDeValores';
import css from './PapelDoBoleto.module.css';

/** Partes que existem no papel, na ordem em que aparecem nele. */
const NO_PAPEL = ['banco', 'recebedor', 'valor'] as const;
type ParteDoPapel = (typeof NO_PAPEL)[number];

export const grifadas = (boleto: Boleto): Verificacao[] =>
  NO_PAPEL.flatMap((tipo) => boleto.verificacoes.filter((v) => v.tipo === tipo && temProblema(v)));

/** Faixas do código de barras: só desenho, sem valor. */
const BARRAS = Array.from({ length: 14 }, (_, i) => i * 30)
  .flatMap((inicio) => [0, 3, 7, 10, 15, 19, 22, 27].map((x) => inicio + x)).filter((x) => x < 398)
  .map((x) => `M${x} 0h2v40h-2z`).join('');

export function PapelDoBoleto({ boleto }: { boleto: Boleto }) {
  const notas = grifadas(boleto);
  const temOutroProblema = boleto.verificacoes.some(temProblema);
  const linha = formatarLinhaDigitavel(boleto.id);

  const parte = (tipo: ParteDoPapel, texto: ReactNode, estilo?: CSSProperties) => {
    const indice = notas.findIndex((v) => v.tipo === tipo);
    if (indice < 0) return <span style={estilo}>{texto}</span>;
    return (
      <span className={css.parte} data-tom={SITUACOES[notas[indice].situacao].tom}>
        <mark style={estilo}>{texto}</mark>
        <Numero n={indice + 1} />
      </span>
    );
  };
  const banco = notas.find((v) => v.tipo === 'banco');

  return (
    <Cartao semEspaco aria-label="O boleto">
      <div className={css.topo} data-tom={notas.length ? APARENCIA[boleto.resultado].tom : temOutroProblema ? undefined : 'pode-pagar'}>
        <div>
          <h2>O boleto</h2>
          {boleto.incluidoPor && <span className={css.origem}>Montado com os números incluídos à mão.</span>}
        </div>
        <span className={css.quantas}>
          {notas.length ? plural(notas.length, 'parte suspeita', 'partes suspeitas') : temOutroProblema ? 'Nenhuma parte grifada' : 'Nada suspeito'}
        </span>
      </div>

      <div className={css.conteudo}>
        <div role="group" aria-label={`Boleto de ${boleto.fornecedor}`} className={css.papel}>
          <div className={css.faixa}>
            <span className={css.banco}>Banco {parte('banco', boleto.banco)}</span>
            <span className={css.linha}>
              {banco ? <mark data-tom={SITUACOES[banco.situacao].tom}>{linha.slice(0, 3)}</mark> : linha.slice(0, 3)}{linha.slice(3)}
            </span>
          </div>
          <div className={css.grade}>
            <Celula nome="Quem recebe (beneficiário)">
              {boleto.fornecedor}
              <span className={css.cnpj}>CNPJ {parte('recebedor', boleto.cnpj, { fontWeight: 600 })}</span>
            </Celula>
            <Celula curta nome="Vencimento">{dataNumerica(boleto.vencimento)}</Celula>
            <Celula nome="Quem paga (pagador)">Móveis Aurora</Celula>
            <Celula curta nome="Número do documento">{boleto.numeroDocumento ?? 'Não informado'}</Celula>
            <Celula nome="Instruções">Pagável em qualquer banco até o vencimento</Celula>
            <Celula curta nome="Valor do documento"><span className={css.valor}>{parte('valor', formatarReais(boleto.valorCentavos))}</span></Celula>
          </div>
          <div className={css.codigo}>
            <svg aria-hidden="true" viewBox="0 0 400 40" preserveAspectRatio="none"><path d={BARRAS} fill="#111111" /></svg>
            Boleto de exemplo, sem valor
          </div>
        </div>

        {notas.length > 0 && (
          <ol className={css.notas}>
            {notas.map((v, i) => <Nota key={v.tipo} verificacao={v} n={i + 1} boleto={boleto} />)}
          </ol>
        )}
      </div>

      {notas.some((v) => v.tipo === 'valor') && boleto.pagamentosAnteriores.length > 0 && (
        <div className={css.grafico}><GraficoDeValores boleto={boleto} /></div>
      )}
    </Cartao>
  );
}

const Numero = ({ n }: { n: number }) => <span className={css.numero}><span className="so-leitor">Parte suspeita </span>{n}</span>;

const Celula = ({ nome, curta = false, children }: { nome: string; curta?: boolean; children: ReactNode }) => (
  <div className={`${css.celula} ${curta ? css.curta : ''}`}><span className={css.nomeDaCelula}>{nome}</span>{children}</div>
);

function Nota({ verificacao, n, boleto }: { verificacao: Verificacao; n: number; boleto: Boleto }) {
  const { comparacao, nota, tipo, resumo, situacao } = verificacao;
  const eValor = tipo === 'valor' && boleto.mediaCentavos !== null;
  const neste = eValor ? formatarReais(boleto.valorCentavos) : comparacao?.noBoleto.valor;
  const sempre = eValor ? `perto de ${formatarReais(boleto.mediaCentavos!)}` : comparacao?.esperado.valor;
  return (
    <li className={css.nota} data-tom={SITUACOES[situacao].tom}>
      <Numero n={n} />
      <div>
        <span><span className={css.rotulo}>{VERIFICACOES[tipo].nome}</span><b className={css.resumo}>{resumo}</b></span>
        {neste && <span><span className={css.rotulo}>Neste boleto</span><mark>{neste}</mark></span>}
        {sempre && <span><span className={css.rotulo}>{eValor ? 'Vocês costumam pagar' : 'O que vocês sempre pagaram'}</span><b>{sempre}</b></span>}
        {nota && <span className={css.medio}>{nota}</span>}
      </div>
    </li>
  );
}
