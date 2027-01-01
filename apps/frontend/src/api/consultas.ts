import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServicos } from '../app/Servicos';
import { useAvisar } from '../components/Avisos';
import type { ConfereApi } from './ConfereApi';
import type { FiltroDecisoes, FiltroGastos, LoteDoDia, PeriodoIndicadores } from './types';

/** De quanto em quanto tempo olhar de novo enquanto algo está acontecendo. */
const ACOMPANHAR_MS = 600;

const temAlgoAndando = (lote?: LoteDoDia) =>
  !!lote?.boletos.some((b) => b.andamento || b.decisao?.erp.estado === 'ENVIANDO');

export function useLote() {
  const { api } = useServicos();
  return useQuery({
    queryKey: ['boletos'],
    queryFn: () => api.listarBoletos(),
    refetchInterval: (consulta) => (temAlgoAndando(consulta.state.data) ? ACOMPANHAR_MS : false),
  });
}

/** Os boletos do dia já estão no lote; só os antigos precisam de outra busca. */
export function useBoleto(id: string) {
  const { api } = useServicos();
  const lote = useLote();
  const doDia = lote.data?.boletos.find((b) => b.id === id);
  const antigo = useQuery({
    queryKey: ['boleto', id],
    queryFn: () => api.buscarBoleto(id),
    enabled: !!id && lote.isSuccess && !doDia,
  });
  return { boleto: doDia ?? antigo.data, erro: lote.error ?? antigo.error, tentar: () => void (lote.error ? lote.refetch() : antigo.refetch()) };
}

export function useDecisoes(filtro: FiltroDecisoes) {
  const { api } = useServicos();
  return useQuery({ queryKey: ['decisoes', filtro], queryFn: () => api.listarDecisoes(filtro), placeholderData: keepPreviousData });
}

export function useGastos(filtro: FiltroGastos) {
  const { api } = useServicos();
  return useQuery({ queryKey: ['gastos', filtro], queryFn: () => api.listarGastos(filtro), placeholderData: keepPreviousData });
}

export function useResumoDeGastos() {
  const { api } = useServicos();
  return useQuery({ queryKey: ['resumo-de-gastos'], queryFn: () => api.resumirGastos() });
}

export function useComprovante(id: string) {
  const { api } = useServicos();
  return useQuery({ queryKey: ['comprovante', id], queryFn: () => api.buscarComprovante(id) });
}

export function useIndicadores(periodo: PeriodoIndicadores) {
  const { api } = useServicos();
  return useQuery({ queryKey: ['indicadores', periodo], queryFn: () => api.buscarIndicadores(periodo), placeholderData: keepPreviousData });
}

export function useOrganizacao() {
  const { api } = useServicos();
  return useQuery({ queryKey: ['organizacao'], queryFn: () => api.buscarOrganizacao() });
}

interface OpcoesDaAcao<E> {
  aoTerminar?: (entrada: E) => void;
  /** A própria tela mostra o erro, então não precisa de aviso. */
  erroNaTela?: boolean;
}

/** Faz uma mudança e atualiza as telas. Qualquer mudança pode aparecer em várias delas. */
export function useAcao<E = void>(acao: (api: ConfereApi, entrada: E) => Promise<void>, { aoTerminar, erroNaTela }: OpcoesDaAcao<E> = {}) {
  const { api } = useServicos();
  const cache = useQueryClient();
  const avisar = useAvisar();
  return useMutation({
    mutationFn: (entrada: E) => acao(api, entrada),
    onSuccess: async (_, entrada) => {
      aoTerminar?.(entrada);
      await cache.invalidateQueries();
    },
    onError: (erro) => {
      if (!erroNaTela) avisar('Não deu certo', erro.message, { erro: true });
    },
  });
}
