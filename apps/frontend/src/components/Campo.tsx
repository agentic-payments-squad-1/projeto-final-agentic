import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';
import css from './Campo.module.css';

type Props = InputHTMLAttributes<HTMLInputElement> & { rotulo: ReactNode; grande?: boolean };

export function Campo({ rotulo, grande = false, className = '', ...resto }: Props) {
  return (
    <label className={css.campo}>
      {rotulo}
      <input className={`${css.entrada} ${grande ? css.grande : ''} ${className}`} {...resto} />
    </label>
  );
}

export function CampoDeTexto({ rotulo, ...resto }: TextareaHTMLAttributes<HTMLTextAreaElement> & { rotulo: string }) {
  return (
    <label className={css.campo}>
      {rotulo}
      <textarea className={css.entrada} {...resto} />
    </label>
  );
}

/** Mensagem dentro de formulários. */
export function Recado({ erro = false, children }: { erro?: boolean; children: ReactNode }) {
  return <p role={erro ? 'alert' : 'status'} className={`${css.recado} ${erro ? css.erro : ''}`}>{children}</p>;
}

export const classeDeEntrada = css.entrada;
