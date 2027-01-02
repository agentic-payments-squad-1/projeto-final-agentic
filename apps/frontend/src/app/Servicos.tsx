import { createContext, useContext, type ReactNode } from 'react';
import type { Servicos } from '../api';

const Contexto = createContext<Servicos | null>(null);

export const ProvedorDeServicos = ({ servicos, children }: { servicos: Servicos; children: ReactNode }) => (
  <Contexto.Provider value={servicos}>{children}</Contexto.Provider>
);

export function useServicos(): Servicos {
  const servicos = useContext(Contexto);
  if (!servicos) throw new Error('useServicos precisa estar dentro de ProvedorDeServicos.');
  return servicos;
}
