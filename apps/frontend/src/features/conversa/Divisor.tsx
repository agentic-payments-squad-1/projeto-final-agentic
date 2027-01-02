import { useState, type KeyboardEvent } from 'react';
import { LARGURA_MAXIMA, LARGURA_MINIMA, LARGURA_PADRAO, useConversa } from './ContextoDaConversa';
import css from './Conversa.module.css';

const PASSO = 24;

export function Divisor() {
  const { largura, setLargura } = useConversa();
  const [arrastando, setArrastando] = useState(false);
  const teclar = (e: KeyboardEvent) => {
    const passo = { ArrowLeft: PASSO, ArrowRight: -PASSO }[e.key];
    if (!passo) return;
    e.preventDefault();
    setLargura(largura + passo);
  };
  return (
    <div
      className={css.divisor} role="separator" aria-orientation="vertical" aria-label="Largura da conversa" tabIndex={0}
      aria-valuenow={largura} aria-valuemin={LARGURA_MINIMA} aria-valuemax={LARGURA_MAXIMA}
      title="Arraste para mudar a largura. Dois cliques voltam ao tamanho padrão."
      data-arrastando={arrastando}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setArrastando(true); }}
      onPointerMove={(e) => { if (arrastando) setLargura(window.innerWidth - e.clientX); }}
      onPointerUp={() => setArrastando(false)}
      onPointerCancel={() => setArrastando(false)}
      onKeyDown={teclar}
      onDoubleClick={() => setLargura(LARGURA_PADRAO)}
    >
      <span />
    </div>
  );
}
