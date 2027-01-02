import { DomainError } from '../domain/errors';

export class BoletoError extends DomainError {
  readonly details?: unknown;

  constructor(code: string, status: number, message: string, details?: unknown) {
    super(code, message, status);
    this.name = 'BoletoError';
    this.details = details;
  }
}

export const invalidLinhaDigitavelError = (errors: string[]): BoletoError =>
  new BoletoError(
    'LINHA_DIGITAVEL_INVALIDA',
    422,
    'A linha digitável informada não é válida',
    { errors },
  );

export const boletoAlreadyExistsError = (linhaDigitavel: string): BoletoError =>
  new BoletoError(
    'BOLETO_ALREADY_EXISTS',
    409,
    `Boleto ${linhaDigitavel} já está no lote`,
    { linhaDigitavel },
  );

export const boletoNotFoundError = (linhaDigitavel: string): BoletoError =>
  new BoletoError(
    'BOLETO_NOT_FOUND',
    404,
    `Boleto ${linhaDigitavel} não encontrado`,
    { linhaDigitavel },
  );
