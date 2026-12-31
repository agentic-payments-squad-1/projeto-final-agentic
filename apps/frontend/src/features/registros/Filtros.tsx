import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Botao } from '../../components/Botao';
import { Campo, classeDeEntrada } from '../../components/Campo';
import { Icone } from '../../components/Icone';
import { useFecharAoSair } from '../../hooks/useFecharAoSair';
import { dataNumerica } from '../../lib/datas';
import { plural } from '../../lib/texto';
import css from './Registros.module.css';
import { PERIODOS, type ChaveDoFiltro, type Mudanca } from './useFiltroNaUrl';

export interface GrupoDeFiltro {
  chave: ChaveDoFiltro;
  nome: string;
  opcoes: readonly (readonly [valor: string, texto: string])[];
}

interface Props {
  titulo: ReactNode;
  busca: string;
  grupos: GrupoDeFiltro[];
  total: number;
  ler: (chave: ChaveDoFiltro) => string;
  mudar: (mudanca: Mudanca) => void;
  limpar: () => void;
}

export function Filtros({ titulo, busca, grupos: extras, total, ler, mudar, limpar }: Props) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const fechar = useCallback(() => setAberto(false), []);
  useFecharAoSair(ref, aberto, fechar);

  const grupos: GrupoDeFiltro[] = [{ chave: 'periodo', nome: 'Período', opcoes: PERIODOS }, ...extras];
  const comDatas = ler('periodo') === 'datas';
  const marcas = grupos.flatMap(({ chave, opcoes }) => {
    const valor = ler(chave);
    const texto = valor && opcoes.find(([opcao]) => opcao === valor)?.[1];
    if (!texto) return [];
    return [{ chave, texto: chave === 'periodo' && comDatas ? descreverDatas(ler('de'), ler('ate')) : texto }];
  });
  const escolher = (chave: ChaveDoFiltro, valor: string) => mudar({ [chave]: valor, ...(chave === 'periodo' ? { de: '', ate: '' } : {}) });

  return (
    <>
      <div className={css.topo}>
        <div className={css.titulo}>{titulo}</div>
        <div role="search" className={css.busca}>
          <label className={css.campoDeBusca}>
            <Icone nome="lupa" tamanho={18} />
            <input type="search" className={classeDeEntrada} aria-label={busca} placeholder={busca} value={ler('busca')} onChange={(e) => mudar({ busca: e.target.value })} />
          </label>
          <div ref={ref} className={css.filtrar}>
            <Botao icone="filtro" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
              Filtrar{marcas.length > 0 && <span className={css.quantos}>{marcas.length}</span>}
            </Botao>
            {aberto && (
              <div role="dialog" aria-label="Filtros" className={css.painel}>
                {grupos.map(({ chave, nome, opcoes }) => (
                  <div key={chave} role="group" aria-label={nome} className={css.grupo}>
                    <b>{nome}</b>
                    <div className={css.opcoes}>
                      {opcoes.map(([valor, texto]) => (
                        <button key={valor} type="button" className={css.opcao} aria-pressed={ler(chave) === valor} onClick={() => escolher(chave, valor)}>{texto}</button>
                      ))}
                    </div>
                  </div>
                ))}
                {comDatas && (
                  <div className={css.datas}>
                    <Campo rotulo="De" type="date" value={ler('de')} onChange={(e) => mudar({ de: e.target.value })} />
                    <Campo rotulo="Até" type="date" value={ler('ate')} onChange={(e) => mudar({ ate: e.target.value })} />
                  </div>
                )}
                <div className={css.fim}>
                  <Botao tipo="link" onClick={limpar}>Limpar</Botao>
                  <Botao tipo="primario" onClick={fechar}>Ver {plural(total, 'registro', 'registros')}</Botao>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {marcas.length > 0 && (
        <div className={css.marcas}>
          {marcas.map(({ chave, texto }) => (
            <button key={chave} type="button" className={css.marca} title="Tirar este filtro" onClick={() => escolher(chave, '')}>
              {texto}<Icone nome="fechar" tamanho={14} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function descreverDatas(de: string, ate: string): string {
  if (de && ate) return `De ${dataNumerica(de)} até ${dataNumerica(ate)}`;
  if (de) return `De ${dataNumerica(de)}`;
  return ate ? `Até ${dataNumerica(ate)}` : 'Escolher datas';
}
