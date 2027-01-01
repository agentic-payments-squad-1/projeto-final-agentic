import { DomainError } from '../domain/errors';

export class DecisionError extends DomainError {
  readonly details?: unknown;

  constructor(code: string, status: number, message: string, details?: unknown) {
    super(code, message, status);
    this.name = 'DecisionError';
    this.details = details;
  }

  get httpStatus(): number {
    return this.status;
  }
}

export const validationError = (message: string, details?: unknown): DecisionError =>
  new DecisionError('VALIDATION_ERROR', 400, message, details);

export const contextRequiredError = (): DecisionError =>
  new DecisionError(
    'CONTEXT_REQUIRED',
    401,
    'Contexto autenticado da empresa e do usuário é obrigatório',
  );

export const boletoNotFoundError = (linhaDigitavel: string): DecisionError =>
  new DecisionError(
    'BOLETO_NOT_FOUND',
    404,
    `Boleto ${linhaDigitavel} não encontrado`,
    { linhaDigitavel },
  );

export const justificationRequiredError = (linhaDigitavel: string): DecisionError =>
  new DecisionError(
    'JUSTIFICATION_REQUIRED',
    422,
    'Justificativa em texto é obrigatória para liberar boleto em Confirmar antes, Não pagar ou boleto segurado',
    { linhaDigitavel },
  );

export const nothingToUndoError = (linhaDigitavel: string): DecisionError =>
  new DecisionError(
    'NOTHING_TO_UNDO',
    409,
    `Não há decisão para desfazer no boleto ${linhaDigitavel}`,
    { linhaDigitavel },
  );

export const idempotencyConflictError = (key: string): DecisionError =>
  new DecisionError(
    'IDEMPOTENCY_CONFLICT',
    409,
    'A chave de idempotência já foi usada com outro comando',
    { idempotencyKey: key },
  );

export const invalidTriageStatusError = (
  linhaDigitavel: string,
  status: unknown,
): DecisionError =>
  new DecisionError(
    'INVALID_TRIAGE_STATUS',
    422,
    `Resultado de triagem inválido para o boleto ${linhaDigitavel}`,
    { linhaDigitavel, status },
  );
