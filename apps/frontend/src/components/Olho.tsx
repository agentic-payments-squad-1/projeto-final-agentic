import css from './Olho.module.css';

/** O olho do Confere. Gira enquanto ele trabalha e olha em volta quando está parado. */
export function Olho({ tamanho = 32, trabalhando = false }: { tamanho?: number; trabalhando?: boolean }) {
  return (
    <span aria-hidden="true" className={`${css.olho} ${trabalhando ? css.girando : ''}`} style={{ width: tamanho, height: tamanho }}>
      <span className={css.pupila} />
    </span>
  );
}
