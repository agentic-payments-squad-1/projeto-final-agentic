import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Periodo } from '../../api/types';

export type ChaveDoFiltro = 'busca' | 'periodo' | 'de' | 'ate' | 'pessoa' | 'resultado' | 'acao' | 'tipo';
export type Mudanca = Partial<Record<ChaveDoFiltro, string>>;

/** Vazio quer dizer "sem filtro". */
export const PERIODOS: [Periodo | '', string][] = [
  ['', 'Todo o período'], ['hoje', 'Hoje'], ['7dias', 'Últimos 7 dias'], ['mes', 'Este mês'],
  ['mes-passado', 'Mês passado'], ['ano', 'Este ano'], ['datas', 'Escolher datas'],
];

/** O filtro mora no endereço: dá para voltar, recarregar e mandar o link. */
export function useFiltroNaUrl() {
  const [parametros, setParametros] = useSearchParams();
  const ler = useCallback((chave: ChaveDoFiltro) => parametros.get(chave) ?? '', [parametros]);

  /** Só aceita valores conhecidos, porque o endereço pode ser editado à mão. */
  const lerOpcao = <T extends string>(chave: ChaveDoFiltro, opcoes: readonly (readonly [T, string])[]): T => {
    const valor = ler(chave);
    return opcoes.find(([opcao]) => opcao === valor)?.[0] ?? ('' as T);
  };

  const mudar = useCallback((mudanca: Mudanca) => {
    setParametros((antes) => {
      const novos = new URLSearchParams(antes);
      novos.delete('pagina');
      for (const [chave, valor] of Object.entries(mudanca)) {
        if (valor) novos.set(chave, valor);
        else novos.delete(chave);
      }
      return novos;
    }, { replace: true });
  }, [setParametros]);

  const irParaPagina = useCallback((pagina: number) => {
    setParametros((antes) => {
      const novos = new URLSearchParams(antes);
      novos.set('pagina', String(pagina));
      return novos;
    }, { replace: true });
  }, [setParametros]);

  const limpar = useCallback(() => setParametros({}, { replace: true }), [setParametros]);

  const periodo = lerOpcao('periodo', PERIODOS);
  const base = {
    busca: ler('busca'),
    periodo: (periodo || 'tudo') as Periodo,
    de: periodo === 'datas' ? ler('de') : '',
    ate: periodo === 'datas' ? ler('ate') : '',
    pessoaId: ler('pessoa'),
    pagina: Math.max(1, Math.trunc(Number(parametros.get('pagina'))) || 1),
  };
  return { base, ler, lerOpcao, mudar, limpar, irParaPagina };
}
