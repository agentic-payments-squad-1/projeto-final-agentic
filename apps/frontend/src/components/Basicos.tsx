import type { HTMLAttributes, ReactNode } from 'react';
import type { Resultado } from '../api/types';
import css from './Basicos.module.css';
import { Botao } from './Botao';
import { Icone, type NomeDoIcone } from './Icone';
import { APARENCIA, type Tom } from './resultado';

export function Cartao({ className = '', semEspaco = false, ...resto }: HTMLAttributes<HTMLElement> & { semEspaco?: boolean }) {
  return <section className={`${css.cartao} ${semEspaco ? '' : css.comEspaco} ${className}`} {...resto} />;
}

interface PropsDaPagina {
  titulo: ReactNode;
  descricao?: ReactNode;
  acao?: ReactNode;
  children: ReactNode;
}

export function Pagina({ titulo, descricao, acao, children }: PropsDaPagina) {
  return (
    <div className={css.pagina}>
      <div className={css.topo}>
        <div className={css.titulos}>
          <h1 className={css.titulo}>{titulo}</h1>
          {descricao && <p className={css.descricao}>{descricao}</p>}
        </div>
        {acao}
      </div>
      {children}
    </div>
  );
}

export function QuadroDeIcone({ icone, tom = 'neutro', tamanho = 44, desenho = 24 }: { icone: NomeDoIcone; tom?: Tom; tamanho?: number; desenho?: number }) {
  return (
    <span className={css.quadro} data-tom={tom} style={{ width: tamanho, height: tamanho }}>
      <Icone nome={icone} tamanho={desenho} />
    </span>
  );
}

export function Selo({ resultado }: { resultado: Resultado }) {
  const { tom, icone } = APARENCIA[resultado];
  return (
    <span className={css.selo} data-tom={tom}>
      <Icone nome={icone} tamanho={16} />
      {resultado}
    </span>
  );
}

export function Carregando({ texto = 'Carregando' }: { texto?: string }) {
  return <p role="status" className={css.estado}>{texto}…</p>;
}

export function Falhou({ erro, tentar }: { erro: unknown; tentar?: () => void }) {
  return (
    <div role="alert" className={css.falha}>
      <p>{erro instanceof Error ? erro.message : 'Algo deu errado. Tente de novo.'}</p>
      {tentar && <Botao onClick={tentar}>Tentar de novo</Botao>}
    </div>
  );
}
