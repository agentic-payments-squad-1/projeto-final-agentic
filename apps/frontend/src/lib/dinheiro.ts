/** Todo valor circula em centavos inteiros e só vira texto na tela. */
export function formatarReais(centavos: number): string {
  const [inteiro, decimal] = (Math.abs(centavos) / 100).toFixed(2).split('.');
  const milhar = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${centavos < 0 ? '-' : ''}R$\u00a0${milhar},${decimal}`;
}

/** Sem centavos, para gráficos: R$ 8.740 */
export const formatarReaisCurto = (centavos: number): string =>
  formatarReais(Math.round(centavos / 100) * 100).replace(/,00$/, '');
