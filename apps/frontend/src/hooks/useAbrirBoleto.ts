import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export interface EstadoDoBoleto {
  /** Tela de onde o boleto foi aberto, para o botão de voltar. */
  origem?: string;
  /** Aberto pela conversa no celular: voltar reabre a conversa. */
  daConversa?: boolean;
}

export const lerEstado = (estado: unknown): EstadoDoBoleto => (estado as EstadoDoBoleto | null) ?? {};

export function useAbrirBoleto() {
  const navegar = useNavigate();
  const { pathname, search, state } = useLocation();
  return useCallback((id: string, daConversa = false) => {
    const jaEmBoleto = pathname.startsWith('/boletos/');
    const origem = jaEmBoleto ? (lerEstado(state).origem ?? '/boletos') : pathname + search;
    navegar(`/boletos/${id}`, { state: { origem, daConversa } satisfies EstadoDoBoleto });
  }, [navegar, pathname, search, state]);
}
