import { useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Avisos, ProvedorDeAvisos } from '../components/Avisos';
import { Conversa } from '../features/conversa/Conversa';
import { ProvedorDaConversa, useConversa } from '../features/conversa/ContextoDaConversa';
import { Divisor } from '../features/conversa/Divisor';
import { useRolagem } from '../hooks/useRolagem';
import { useTelaEstreita } from '../hooks/useTela';
import { AcompanharLote } from './AcompanharLote';
import { Cabecalho } from './Cabecalho';
import { ComoFunciona } from './ComoFunciona';
import css from './Estrutura.module.css';

/** Avisos e conversa vivem aqui dentro: somem quando a pessoa sai da conta. */
export const Estrutura = () => (
  <ProvedorDeAvisos>
    <ProvedorDaConversa>
      <Moldura />
    </ProvedorDaConversa>
  </ProvedorDeAvisos>
);

function Moldura() {
  const { aberta } = useConversa();
  const estreita = useTelaEstreita();
  const [guia, setGuia] = useState(false);
  const pagina = useRef<HTMLElement>(null);
  useRolagem(pagina);

  return (
    <div className={css.moldura}>
      <Cabecalho abrirGuia={() => setGuia(true)} />
      <Avisos><AcompanharLote /></Avisos>
      <div className={css.corpo}>
        <main ref={pagina} className={css.pagina} hidden={estreita && aberta}><Outlet /></main>
        {aberta && !estreita && <Divisor />}
        {aberta && <Conversa />}
      </div>
      {guia && <ComoFunciona fechar={() => setGuia(false)} />}
    </div>
  );
}
