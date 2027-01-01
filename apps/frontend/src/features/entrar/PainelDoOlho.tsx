import type { Resultado } from '../../api/types';
import { QuadroDeIcone } from '../../components/Basicos';
import { APARENCIA } from '../../components/resultado';
import css from './Entrar.module.css';

const EXEMPLOS: { nome: string; resultado: Resultado; valor: string }[] = [
  { nome: 'Ferragens União', resultado: 'Pode pagar', valor: 'R$ 1.862,40' },
  { nome: 'Madeireira Paraná', resultado: 'Confirmar antes', valor: 'R$ 6.374,40' },
  { nome: 'Embalagens Sul', resultado: 'Não pagar', valor: 'R$ 8.740,00' },
];

/** O olho acompanha os boletos, olha para o campo em uso e se fecha na hora da senha. */
export function PainelDoOlho({ olhando, fechado }: { olhando: boolean; fechado: boolean }) {
  return (
    <aside className={css.painel}>
      <span className={css.marca}>Confere</span>
      <div aria-hidden="true" className={css.cena}>
        <div className={css.olho}>
          <svg viewBox="0 0 100 100" className={css.pupilaSolta} style={{ opacity: olhando ? 0 : 1 }}>
            <circle cx="50" cy="50" r="18" fill="#111111" />
          </svg>
          <span className={css.pupilaNoCampo} style={{ opacity: olhando ? 1 : 0 }} />
          <span className={css.palpebra} style={{ height: fechado ? '100%' : 0 }}>
            <svg viewBox="0 0 100 100" fill="none" stroke="#f5f5f5" strokeWidth="5" strokeLinecap="round">
              <path d="M26 52c12 14 36 14 48 0M34 62l-4 8M50 66v9M66 62l4 8" />
            </svg>
          </span>
        </div>
        <div className={css.exemplos}>
          {EXEMPLOS.map(({ nome, resultado, valor }) => {
            const { tom, icone } = APARENCIA[resultado];
            return (
              <div key={nome} className={css.exemplo} data-tom={tom}>
                <QuadroDeIcone icone={icone} tom={tom} tamanho={40} desenho={22} />
                <span className={css.exemploNome}>
                  <b>{nome}</b>
                  <span>{resultado}</span>
                </span>
                <span className={css.exemploValor}>{valor}</span>
              </div>
            );
          })}
        </div>
      </div>
      <p className={css.frase}>De olho em cada boleto antes de você pagar.</p>
    </aside>
  );
}
