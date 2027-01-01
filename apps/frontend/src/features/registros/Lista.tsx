import type { ReactNode } from 'react';
import type { PaginaDeRegistros, Registro } from '../../api/types';
import { Cartao } from '../../components/Basicos';
import { Icone } from '../../components/Icone';
import { diaDeLista, nomeDoMes } from '../../lib/datas';
import css from './Registros.module.css';

interface PropsDaLista<R extends Registro> {
  pagina: PaginaDeRegistros<R>;
  resumirMes: (mes: { registros: number; compras: number; gastoCentavos: number }) => string;
  linha: (registro: R) => ReactNode;
  irParaPagina: (n: number) => void;
}

/** Lista agrupada por mês, usada em Gastos e em Histórico. */
export function Lista<R extends Registro>({ pagina, resumirMes, linha, irParaPagina }: PropsDaLista<R>) {
  if (!pagina.registros.length) return <p className={css.vazio}>Nada encontrado com esses filtros.</p>;
  const meses = [...new Set(pagina.registros.map((r) => r.dia.slice(0, 7)))];
  return (
    <>
      {meses.map((mes) => (
        <section key={mes} className={css.mes}>
          <h2>{nomeDoMes(mes)}<span>{resumirMes(pagina.meses[mes])}</span></h2>
          <Cartao semEspaco>{pagina.registros.filter((r) => r.dia.startsWith(mes)).map((r) => <div key={r.id} className={css.item}>{linha(r)}</div>)}</Cartao>
        </section>
      ))}
      {pagina.paginas > 1 && <Paginacao pagina={pagina} ir={irParaPagina} />}
    </>
  );
}

export const Quando = ({ registro }: { registro: Registro }) => (
  <span className={css.quando}>{diaDeLista(registro.dia)}<span className={css.fraco}>, {registro.hora}</span></span>
);

function Paginacao({ pagina: { pagina, paginas, porPagina, total }, ir }: { pagina: PaginaDeRegistros<Registro>; ir: (n: number) => void }) {
  const primeiro = (pagina - 1) * porPagina + 1;
  return (
    <nav aria-label="Páginas do histórico" className={css.paginacao}>
      <span className={css.fraco}>{primeiro} a {Math.min(primeiro + porPagina - 1, total)} de {total}</span>
      <span className={css.numeros}>
        <button type="button" disabled={pagina <= 1} onClick={() => ir(pagina - 1)}><Icone nome="esquerda" tamanho={18} />Anterior</button>
        <span className={css.soLargo}>
          {numerosDaPaginacao(paginas, pagina).map((n, i) =>
            n === null ? <span key={`intervalo-${i}`} className={css.intervalo}>…</span>
              : <button key={n} type="button" aria-label={`Página ${n}`} aria-current={n === pagina ? 'page' : undefined} onClick={() => ir(n)}>{n}</button>)}
        </span>
        <button type="button" disabled={pagina >= paginas} onClick={() => ir(pagina + 1)}>Próxima<Icone nome="direita" tamanho={18} /></button>
      </span>
    </nav>
  );
}

/** 1 … 4 5 6 … 12, com null no lugar das reticências. */
export function numerosDaPaginacao(paginas: number, atual: number): (number | null)[] {
  if (paginas <= 7) return Array.from({ length: paginas }, (_, i) => i + 1);
  const mostrar = [1, paginas, atual - 1, atual, atual + 1];
  if (atual < 4) mostrar.push(2, 3, 4);
  if (atual > paginas - 3) mostrar.push(paginas - 1, paginas - 2, paginas - 3);
  const ordem = [...new Set(mostrar)].filter((n) => n >= 1 && n <= paginas).sort((a, b) => a - b);
  return ordem.flatMap((n, i) => (i && n - ordem[i - 1] > 1 ? [null, n] : [n]));
}
