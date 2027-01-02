/**
 * Unidade monetaria do Buyer Core: centavos inteiros de BRL (1 BRL = 100 centavos).
 * Todos os campos de dinheiro em contratos, servicos e persistencia usam este tipo.
 */
export type Centavos = number;

/** RN04 (docs/REQUISITOS.md): teto por consulta = R$ 15,00. */
export const DEFAULT_MAX_PER_QUERY_CENTAVOS: Centavos = 1_500;

/** RN05 (docs/REQUISITOS.md): teto mensal = R$ 500,00. */
export const DEFAULT_MONTHLY_CAP_CENTAVOS: Centavos = 50_000;

export const isCentavos = (value: number): boolean => Number.isSafeInteger(value) && value >= 0;

export const isPositiveCentavos = (value: number): boolean => Number.isSafeInteger(value) && value > 0;
