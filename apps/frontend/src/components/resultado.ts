import type { Resultado } from '../api/types';
import type { NomeDoIcone } from './Icone';

export type Tom = 'nao-pagar' | 'confirmar' | 'pode-pagar' | 'neutro';

export const APARENCIA: Record<Resultado, { tom: Tom; icone: NomeDoIcone }> = {
  'Não pagar': { tom: 'nao-pagar', icone: 'perigo' },
  'Confirmar antes': { tom: 'confirmar', icone: 'alerta' },
  'Pode pagar': { tom: 'pode-pagar', icone: 'certo' },
};
