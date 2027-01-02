import type { Boleto } from '../../api/types';
import { mesCurto } from '../../lib/datas';
import { formatarReais, formatarReaisCurto } from '../../lib/dinheiro';
import css from './GraficoDeValores.module.css';

const ALTURA = 110;
/** A partir daqui a diferença merece ser dita em reais. */
const ACIMA_DA_MEDIA = 1.15;

export function GraficoDeValores({ boleto }: { boleto: Boleto }) {
  const { pagamentosAnteriores, valorCentavos, mediaCentavos, verificacoes } = boleto;
  if (!pagamentosAnteriores.length || !mediaCentavos) return null;
  const maior = Math.max(valorCentavos, ...pagamentosAnteriores.map((p) => p.valorCentavos));
  const situacao = verificacoes.find((v) => v.tipo === 'valor')?.situacao;
  const tom = situacao === 'problema' ? 'nao-pagar' : situacao === 'atencao' ? 'confirmar' : undefined;
  const barras = [
    ...pagamentosAnteriores.map((p) => ({ nome: mesCurto(p.mes), valor: p.valorCentavos, este: false })),
    { nome: 'Este boleto', valor: valorCentavos, este: true },
  ];

  return (
    <figure className={css.grafico} data-tom={tom}>
      <figcaption>
        {valorCentavos > mediaCentavos * ACIMA_DA_MEDIA
          ? `Este boleto está ${formatarReais(valorCentavos - mediaCentavos)} acima da média`
          : `Este boleto está perto da média de ${formatarReaisCurto(mediaCentavos)}`}
      </figcaption>
      <ol className={css.barras}>
        {barras.map(({ nome, valor, este }) => (
          <li key={nome} className={este ? css.este : ''}>
            <span className={css.valor}>{formatarReaisCurto(valor)}</span>
            <span className={css.barra} style={{ height: (valor / maior) * ALTURA }} />
            <span className={css.nome}>{nome}</span>
          </li>
        ))}
        <li aria-hidden="true" className={css.media} style={{ bottom: `calc(var(--rotulos) + ${(mediaCentavos / maior) * ALTURA}px)` }} />
      </ol>
      <span className={css.legenda}>Média dos últimos {pagamentosAnteriores.length} meses: {formatarReaisCurto(mediaCentavos)}</span>
    </figure>
  );
}
