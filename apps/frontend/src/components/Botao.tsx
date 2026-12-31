import type { ButtonHTMLAttributes } from 'react';
import css from './Botao.module.css';
import { Icone, type NomeDoIcone } from './Icone';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  tipo?: 'primario' | 'secundario' | 'link';
  icone?: NomeDoIcone;
}

export function Botao({ tipo = 'secundario', icone, className = '', children, ...resto }: Props) {
  return (
    <button type="button" className={`${css.botao} ${css[tipo]} ${className}`} {...resto}>
      {icone && <Icone nome={icone} tamanho={18} />}
      {children}
    </button>
  );
}

interface PropsDoIcone extends ButtonHTMLAttributes<HTMLButtonElement> {
  icone: NomeDoIcone;
  /** Lido por leitores de tela e mostrado ao passar o mouse. */
  rotulo: string;
  fundo?: boolean;
}

export function BotaoDeIcone({ icone, rotulo, fundo = false, className = '', ...resto }: PropsDoIcone) {
  return (
    <button type="button" aria-label={rotulo} title={rotulo} className={`${css.quadrado} ${fundo ? css.comFundo : ''} ${className}`} {...resto}>
      <Icone nome={icone} />
    </button>
  );
}
