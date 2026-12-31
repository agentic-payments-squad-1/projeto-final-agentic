import { useState, type FormEvent } from 'react';
import { useAcao } from '../../api/consultas';
import type { LimiteAutorizado, LimiteDeGasto } from '../../api/types';
import { useUsuario } from '../../auth/Sessao';
import { useAvisar } from '../../components/Avisos';
import { Cartao } from '../../components/Basicos';
import { Botao } from '../../components/Botao';
import { Campo, Recado } from '../../components/Campo';
import { hoje } from '../../config';
import { formatarReais } from '../../lib/dinheiro';
import css from './Gastos.module.css';

export function MudarLimite({ limite, fechar }: { limite: LimiteAutorizado; fechar: () => void }) {
  const { nome } = useUsuario();
  const avisar = useAvisar();
  const [porPesquisa, setPorPesquisa] = useState(limite.porPesquisaCentavos / 100);
  const [porMes, setPorMes] = useState(limite.porMesCentavos / 100);
  const [validoAte, setValidoAte] = useState(limite.validoAte);
  const novo: LimiteDeGasto = { porPesquisaCentavos: porPesquisa * 100, porMesCentavos: porMes * 100, validoAte };
  const mudou = novo.porPesquisaCentavos !== limite.porPesquisaCentavos || novo.porMesCentavos !== limite.porMesCentavos || validoAte !== limite.validoAte;

  const autorizar = useAcao<LimiteDeGasto>((api, dados) => api.mudarLimite(dados), {
    erroNaTela: true,
    aoTerminar: (dados) => {
      avisar('Novo limite autorizado', `Até ${formatarReais(dados.porPesquisaCentavos)} por pesquisa e ${formatarReais(dados.porMesCentavos)} por mês`);
      fechar();
    },
  });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (mudou) autorizar.mutate(novo);
  };

  return (
    <Cartao className={css.mudar} aria-label="Mudar limite">
      <form onSubmit={enviar}>
        <h2>Mudar limite</h2>
        <div className={css.campos}>
          <Campo rotulo={<span className={css.faixa}>Por pesquisa, até<b>{formatarReais(porPesquisa * 100)}</b></span>} type="range" className={css.deslizar} min={1} max={20} value={porPesquisa} onChange={(e) => setPorPesquisa(Number(e.target.value))} />
          <Campo rotulo={<span className={css.faixa}>Por mês, até<b>{formatarReais(porMes * 100)}</b></span>} type="range" className={css.deslizar} min={20} max={200} step={10} value={porMes} onChange={(e) => setPorMes(Number(e.target.value))} />
          <Campo rotulo="Válido até" type="date" className={css.data} min={hoje()} value={validoAte} onChange={(e) => setValidoAte(e.target.value)} />
        </div>
        {autorizar.error && <Recado erro>{autorizar.error.message}</Recado>}
        <div className={css.acoes}>
          <Botao type="submit" tipo="primario" disabled={!mudou || autorizar.isPending}>Autorizar como {nome}</Botao>
          <Botao onClick={fechar}>Cancelar</Botao>
        </div>
      </form>
    </Cartao>
  );
}
