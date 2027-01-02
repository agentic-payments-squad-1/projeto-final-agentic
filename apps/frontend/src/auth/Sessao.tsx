import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import type { Usuario } from '../api/types';
import { useServicos } from '../app/Servicos';
import { Carregando } from '../components/Basicos';
import { config } from '../config';

interface Sessao {
  usuario: Usuario | null;
  /** Por que a conta foi fechada, para mostrar no login. */
  avisoDeSaida: string;
  abrir: (usuario: Usuario) => void;
  sair: (opcoes?: { aviso?: string }) => void;
}

const Contexto = createContext<Sessao | null>(null);
const SINAIS_DE_USO = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

export function ProvedorDeSessao({ children }: { children: ReactNode }) {
  const { auth } = useServicos();
  const cache = useQueryClient();
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [abrindo, setAbrindo] = useState(true);
  const [avisoDeSaida, setAviso] = useState('');

  // Ao recarregar a página, a pessoa continua na conta.
  useEffect(() => {
    let valendo = true;
    void auth.usuarioAtual().catch(() => null).then((atual) => {
      if (!valendo) return;
      setUsuario(atual);
      setAbrindo(false);
    });
    return () => { valendo = false; };
  }, [auth]);

  const abrir = useCallback((novo: Usuario) => {
    // Nada do que outra pessoa viu pode aparecer para quem entra agora.
    cache.clear();
    setAviso('');
    setUsuario(novo);
  }, [cache]);

  const sair = useCallback<Sessao['sair']>(({ aviso = '' } = {}) => {
    void auth.sair();
    cache.clear();
    setAviso(aviso);
    setUsuario(null);
  }, [auth, cache]);

  useEffect(() => {
    if (!usuario) return;
    let ultimoUso = Date.now();
    const marcar = () => { ultimoUso = Date.now(); };
    SINAIS_DE_USO.forEach((s) => document.addEventListener(s, marcar, { passive: true }));
    const relogio = setInterval(() => {
      if (Date.now() - ultimoUso > config.minutosParaSair * 60_000)
        sair({ aviso: `Você ficou ${config.minutosParaSair} minutos sem usar, então fechamos a sua conta.` });
    }, 15_000);
    return () => {
      clearInterval(relogio);
      SINAIS_DE_USO.forEach((s) => document.removeEventListener(s, marcar));
    };
  }, [usuario, sair]);

  const valor = useMemo(() => ({ usuario, avisoDeSaida, abrir, sair }), [usuario, avisoDeSaida, abrir, sair]);
  return <Contexto.Provider value={valor}>{abrindo ? <Carregando texto="Abrindo a sua conta" /> : children}</Contexto.Provider>;
}

export function useSessao(): Sessao {
  const sessao = useContext(Contexto);
  if (!sessao) throw new Error('useSessao precisa estar dentro de ProvedorDeSessao.');
  return sessao;
}

/** Para telas que só existem com alguém dentro da conta. */
export function useUsuario(): Usuario {
  const { usuario } = useSessao();
  if (!usuario) throw new Error('Esta tela precisa de uma pessoa na conta.');
  return usuario;
}

export function RotaProtegida() {
  const { usuario } = useSessao();
  return usuario ? <Outlet /> : <Navigate to="/entrar" replace />;
}

/** Só para administradores, e só quando a tela muda de verdade quem pode entrar. */
export function RotaDaOrganizacao() {
  const { auth } = useServicos();
  return useUsuario().administrador && auth.gerenciaEquipe ? <Outlet /> : <Navigate to="/boletos" replace />;
}
