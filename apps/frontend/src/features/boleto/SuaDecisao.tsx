import { useState, type FormEvent } from 'react';
import { useAcao } from '../../api/consultas';
import type { Boleto } from '../../api/types';
import { Botao } from '../../components/Botao';
import { classeDeEntrada } from '../../components/Campo';
import { Icone } from '../../components/Icone';
import css from './SuaDecisao.module.css';

type Acao = 'liberar' | 'bloquear';

const MOTIVOS: Record<Acao, string[]> = {
  bloquear: ['Parece golpe', 'Valor errado', 'Já foi pago', 'Ninguém reconhece', 'Vou confirmar com o fornecedor'],
  liberar: ['Confirmei com o fornecedor', 'A compra existe', 'O valor foi combinado'],
};
const MINIMO_DO_MOTIVO = 5;

/** Liberar sem motivo só quando o Confere disse "Pode pagar". Bloquear sempre pede motivo. */
export function SuaDecisao({ boleto }: { boleto: Boleto }) {
  const [pedindo, setPedindo] = useState<Acao | null>(null);
  const decidir = useAcao<{ acao: Acao; motivo: string }>((api, { acao, motivo }) =>
    acao === 'liberar' ? api.liberar(boleto.id, motivo || undefined) : api.bloquear(boleto.id, motivo));
  const podePagar = boleto.resultado === 'Pode pagar';

  if (pedindo)
    return (
      <section aria-label="Sua decisão" className={css.decisao}>
        <Motivo acao={pedindo} enviando={decidir.isPending} voltar={() => setPedindo(null)} confirmar={(motivo) => decidir.mutate({ acao: pedindo, motivo })} />
      </section>
    );

  const bloquear = (
    <Botao key="bloquear" tipo={podePagar ? 'secundario' : 'primario'} className={css.botao} onClick={() => setPedindo('bloquear')}>
      <Icone nome="veto" />{boleto.resultado === 'Confirmar antes' ? 'Bloquear até confirmar' : 'Bloquear pagamento'}
    </Botao>
  );
  const liberar = (
    <Botao
      key="liberar" tipo={podePagar ? 'primario' : 'secundario'} className={css.botao} disabled={decidir.isPending}
      onClick={() => (podePagar ? decidir.mutate({ acao: 'liberar', motivo: '' }) : setPedindo('liberar'))}
    >
      <Icone nome="ok" />{podePagar ? 'Liberar pagamento' : 'Liberar mesmo assim'}
    </Botao>
  );

  return (
    <section aria-label="Sua decisão" className={css.decisao}>
      <div className={css.pergunta}>
        <div className={css.texto}>
          <h2>Qual é a sua decisão?</h2>
          <p>Vai para o ERP no seu nome. Dá para mudar depois.</p>
        </div>
        {/* A opção recomendada fica por último, em preto. */}
        <div className={css.botoes}>{podePagar ? [bloquear, liberar] : [liberar, bloquear]}</div>
      </div>
    </section>
  );
}

function Motivo({ acao, enviando, voltar, confirmar }: { acao: Acao; enviando: boolean; voltar: () => void; confirmar: (motivo: string) => void }) {
  const [motivo, setMotivo] = useState('');
  const completo = motivo.trim().length >= MINIMO_DO_MOTIVO;
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (completo) confirmar(motivo.trim());
  };
  return (
    <form className={css.motivo} onSubmit={enviar}>
      <div className={css.texto}>
        <h2>{acao === 'bloquear' ? 'Por que bloquear?' : 'Por que liberar mesmo assim?'}</h2>
        <p>Fica no histórico, com o seu nome.</p>
      </div>
      <div role="group" aria-label="Motivos prontos" className={css.prontos}>
        {MOTIVOS[acao].map((m) => (
          <button key={m} type="button" className={css.pronto} aria-pressed={motivo === m} onClick={() => setMotivo(motivo === m ? '' : m)}>{m}</button>
        ))}
      </div>
      <div className={css.linha}>
        <input className={`${classeDeEntrada} ${css.entrada}`} aria-label="Motivo" placeholder="Ou escreva o motivo" autoFocus maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <Botao className={css.alto} onClick={voltar}>Voltar</Botao>
        <Botao type="submit" tipo="primario" className={css.alto} disabled={!completo || enviando}>{acao === 'bloquear' ? 'Bloquear pagamento' : 'Liberar pagamento'}</Botao>
      </div>
    </form>
  );
}
