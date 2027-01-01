import { useSyncExternalStore } from 'react';

const ESTREITA = '(max-width: 959.98px)';
const consulta = () => (typeof window.matchMedia === 'function' ? window.matchMedia(ESTREITA) : null);

/** Só para o que muda de comportamento no celular. Aparência fica no CSS. */
export const useTelaEstreita = (): boolean =>
  useSyncExternalStore(
    (avisar) => {
      const c = consulta();
      c?.addEventListener('change', avisar);
      return () => c?.removeEventListener('change', avisar);
    },
    () => consulta()?.matches ?? false,
  );
