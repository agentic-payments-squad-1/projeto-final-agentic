import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import css from './Avisos.module.css';
import { BotaoDeIcone } from './Botao';
import { Icone } from './Icone';

interface Aviso {
  id: number;
  titulo: string;
  texto?: string;
  erro?: boolean;
}

type Avisar = (titulo: string, texto?: string, opcoes?: { erro?: boolean }) => void;

const ContextoAvisar = createContext<Avisar>(() => {});
const ContextoLista = createContext<{ avisos: Aviso[]; tirar: (id: number) => void }>({ avisos: [], tirar: () => {} });

const TEMPO_MS = 5000;
const MAXIMO = 3;

export function ProvedorDeAvisos({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const ultimo = useRef(0);
  const tirar = useCallback((id: number) => setAvisos((lista) => lista.filter((a) => a.id !== id)), []);
  const avisar = useCallback<Avisar>((titulo, texto, opcoes) => {
    const id = ++ultimo.current;
    setAvisos((lista) => [...lista, { id, titulo, texto, ...opcoes }].slice(-MAXIMO));
    setTimeout(() => tirar(id), TEMPO_MS);
  }, [tirar]);
  const lista = useMemo(() => ({ avisos, tirar }), [avisos, tirar]);

  return (
    <ContextoAvisar.Provider value={avisar}>
      <ContextoLista.Provider value={lista}>{children}</ContextoLista.Provider>
    </ContextoAvisar.Provider>
  );
}

export const useAvisar = () => useContext(ContextoAvisar);

/** `children` recebe avisos que não somem sozinhos, como a falha do ERP. */
export function Avisos({ children }: { children?: ReactNode }) {
  const { avisos, tirar } = useContext(ContextoLista);
  return (
    <div role="status" aria-live="polite" className={css.pilha}>
      {avisos.map((a) => <CaixaDeAviso key={a.id} titulo={a.titulo} texto={a.texto} erro={a.erro} fechar={() => tirar(a.id)} />)}
      {children}
    </div>
  );
}

export function CaixaDeAviso({ titulo, texto, erro = false, fechar, acao }: Omit<Aviso, 'id'> & { fechar: () => void; acao?: ReactNode }) {
  return (
    <div className={`${css.aviso} ${erro ? css.erro : ''}`}>
      <Icone nome={erro ? 'exclamacao' : 'ok'} tamanho={22} />
      <span className={css.textos}>
        <span className={css.titulo}>{titulo}</span>
        {texto && <span className={css.texto}>{texto}</span>}
      </span>
      {acao}
      <BotaoDeIcone icone="fechar" rotulo="Fechar aviso" className={css.fechar} onClick={fechar} />
    </div>
  );
}
