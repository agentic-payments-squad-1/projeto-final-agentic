import { useEffect, useId, useRef, type ReactNode } from 'react';
import { BotaoDeIcone } from './Botao';
import css from './Modal.module.css';

interface Props {
  titulo: string;
  fechar: () => void;
  largura?: number;
  children: ReactNode;
}

/** Usa o <dialog> do navegador, que já prende o foco, fecha com Esc e devolve o foco ao sair. */
export function Modal({ titulo, fechar, largura = 480, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const dialogo = ref.current!;
    if (!dialogo.open) dialogo.showModal();
    return () => dialogo.close();
  }, []);

  return (
    <dialog
      ref={ref} className={css.modal} style={{ maxWidth: largura }} aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); fechar(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) fechar(); }}
    >
      <div className={css.corpo}>
        <div className={css.topo}>
          <h2 id={id} className={css.titulo}>{titulo}</h2>
          <BotaoDeIcone icone="fechar" rotulo="Fechar" fundo onClick={fechar} />
        </div>
        {children}
      </div>
    </dialog>
  );
}
