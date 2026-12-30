export type BlockReason =
  | 'MANDATE_NOT_FOUND'
  | 'MANDATE_REVOKED'
  | 'MANDATE_NOT_SIGNED'
  | 'MANDATE_EXPIRED'
  | 'MANDATE_SIGNATURE_INVALID'
  | 'PROVIDER_NOT_ALLOWED'
  | 'INVALID_AMOUNT'
  | 'OVER_PER_QUERY_CAP'
  | 'MONTHLY_CAP_EXCEEDED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'RESERVATION_NOT_FOUND'
  | 'RESERVATION_RELEASED'
  | 'RESERVATION_ALREADY_SETTLED';

export const BLOCK_MESSAGES: Record<BlockReason, string> = {
  MANDATE_NOT_FOUND: 'Mandato não encontrado para esta empresa.',
  MANDATE_REVOKED: 'Mandato revogado; novas autorizações estão bloqueadas.',
  MANDATE_NOT_SIGNED: 'Mandato ainda não assinado como mandato AP2.',
  MANDATE_EXPIRED: 'Mandato expirado.',
  MANDATE_SIGNATURE_INVALID: 'Assinatura AP2 do mandato inválida.',
  PROVIDER_NOT_ALLOWED: 'Fornecedor não permitido pelo mandato.',
  INVALID_AMOUNT: 'Valor da consulta deve ser um inteiro positivo em centavos.',
  OVER_PER_QUERY_CAP: 'Valor acima do teto por consulta do mandato.',
  MONTHLY_CAP_EXCEEDED: 'Teto mensal de gastos do mandato excedido.',
  IDEMPOTENCY_CONFLICT:
    'Já existe reserva para esta tarefa e ferramenta com parâmetros diferentes.',
  RESERVATION_NOT_FOUND: 'Reserva não encontrada para esta tarefa e ferramenta.',
  RESERVATION_RELEASED: 'Reserva já foi liberada e não pode ser confirmada.',
  RESERVATION_ALREADY_SETTLED: 'Reserva já foi confirmada e não pode ser liberada.',
};
