import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useLocation } from 'react-router-dom';

/** Tela nova começa do topo; ao voltar de um boleto, a lista reabre na mesma altura. */
export function useRolagem(ref: RefObject<HTMLElement>) {
  const { pathname, search } = useLocation();
  const alturas = useRef(new Map<string, number>());
  const anterior = useRef(pathname);
  const endereco = pathname + search;

  useLayoutEffect(() => {
    const pagina = ref.current;
    if (!pagina) return;
    const voltouDeUmBoleto = anterior.current.startsWith('/boletos/') && !pathname.startsWith('/boletos/');
    if (anterior.current !== pathname) pagina.scrollTop = voltouDeUmBoleto ? (alturas.current.get(endereco) ?? 0) : 0;
    anterior.current = pathname;
    const guardar = () => alturas.current.set(endereco, pagina.scrollTop);
    pagina.addEventListener('scroll', guardar, { passive: true });
    return () => pagina.removeEventListener('scroll', guardar);
  }, [ref, pathname, endereco]);
}
