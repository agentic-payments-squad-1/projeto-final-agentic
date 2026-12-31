import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMatch } from 'react-router-dom';
import type { RespostaDoConfere } from '../../api/types';
import { useServicos } from '../../app/Servicos';

export type Mensagem =
  | { id: number; de: 'pessoa'; texto: string }
  /** `resposta` nula: o Confere ainda está procurando. */
  | { id: number; de: 'confere'; resposta: RespostaDoConfere | null };

interface EstadoDaConversa {
  aberta: boolean;
  abrir: () => void;
  fechar: () => void;
  mensagens: Mensagem[];
  perguntar: (texto: string) => void;
  largura: number;
  setLargura: (largura: number) => void;
}

export const LARGURA_PADRAO = 380;
export const LARGURA_MINIMA = 320;
export const LARGURA_MAXIMA = 720;
/** Espaço que a página sempre conserva ao lado da conversa. */
const ESPACO_DA_PAGINA = 480;

const Contexto = createContext<EstadoDaConversa | null>(null);

/** Fica acima das telas para a conversa continuar ao trocar de seção. */
export function ProvedorDaConversa({ children }: { children: ReactNode }) {
  const { api } = useServicos();
  const cache = useQueryClient();
  const boletoAberto = useMatch('/boletos/:id')?.params.id ?? null;
  const [aberta, setAberta] = useState(false);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [largura, guardarLargura] = useState(LARGURA_PADRAO);
  const ultimoId = useRef(0);

  const abrir = useCallback(() => setAberta(true), []);
  const fechar = useCallback(() => setAberta(false), []);
  const setLargura = useCallback((nova: number) => {
    const maximo = Math.min(LARGURA_MAXIMA, window.innerWidth - ESPACO_DA_PAGINA);
    guardarLargura(Math.round(Math.max(LARGURA_MINIMA, Math.min(nova, maximo))));
  }, []);

  const perguntar = useCallback((digitado: string) => {
    const texto = digitado.trim();
    if (!texto) return;
    const id = ++ultimoId.current;
    const idDaResposta = ++ultimoId.current;
    setMensagens((antes) => [...antes, { id, de: 'pessoa', texto }, { id: idDaResposta, de: 'confere', resposta: null }]);
    api.perguntar(texto, boletoAberto)
      .catch((): RespostaDoConfere => ({ texto: 'Não consegui responder agora. Tente de novo daqui a pouco.' }))
      .then((resposta) => {
        setMensagens((antes) => antes.map((m) => (m.id === idDaResposta ? { id: idDaResposta, de: 'confere', resposta } : m)));
        // Um pedido recusado pela conversa entra no histórico de gastos.
        void cache.invalidateQueries({ queryKey: ['gastos'] });
      });
  }, [api, boletoAberto, cache]);

  const valor = useMemo(
    () => ({ aberta, abrir, fechar, mensagens, perguntar, largura, setLargura }),
    [aberta, abrir, fechar, mensagens, perguntar, largura, setLargura],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useConversa(): EstadoDaConversa {
  const conversa = useContext(Contexto);
  if (!conversa) throw new Error('useConversa precisa estar dentro de ProvedorDaConversa.');
  return conversa;
}
