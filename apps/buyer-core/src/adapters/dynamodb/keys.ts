export interface DocumentClientLike {
  send(command: any): Promise<any>;
}

export const companyPk = (companyId: string): string => `COMPANY#${companyId}`;

export const mandateSk = (mandateId: string): string => `MANDATE#${mandateId}`;

export const ledgerSk = (month: string): string => `LEDGER#${month}`;

export const reservationSk = (taskId: string, toolUseId: string): string =>
  `RESERVATION#${encodeURIComponent(taskId)}#${encodeURIComponent(toolUseId)}`;

export const auditSk = (createdAt: string, id: string): string => `AUDIT#${createdAt}#${id}`;

export const boletoSk = (linhaDigitavel: string): string =>
  `BOLETO#${encodeURIComponent(linhaDigitavel)}`;

export const triageSk = (linhaDigitavel: string): string =>
  `TRIAGE#${encodeURIComponent(linhaDigitavel)}`;

export const decisionSk = (linhaDigitavel: string): string =>
  `DECISION#${encodeURIComponent(linhaDigitavel)}`;

export const decisionAuditSk = (
  linhaDigitavel: string,
  occurredAt: string,
  id: string,
): string =>
  `DECISION_AUDIT#${encodeURIComponent(linhaDigitavel)}#${occurredAt}#${id}`;

export const idempotencySk = (key: string): string =>
  `IDEMPOTENCY#${encodeURIComponent(key)}`;

export const STRIP_UNDEFINED = (value: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));

export const errorName = (error: unknown): string | undefined => {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string') {
      return name;
    }
  }
  return undefined;
};

export const isConditionalCheckFailed = (error: unknown): boolean =>
  errorName(error) === 'ConditionalCheckFailedException';

export const isTransactionCanceled = (error: unknown): boolean =>
  errorName(error) === 'TransactionCanceledException';

export const cancellationReasons = (error: unknown): unknown[] => {
  if (typeof error === 'object' && error !== null && 'CancellationReasons' in error) {
    const reasons = (error as { CancellationReasons?: unknown }).CancellationReasons;
    if (Array.isArray(reasons)) {
      return reasons;
    }
  }
  return [];
};

export const reasonFailed = (reasons: unknown[], index: number): boolean => {
  const reason = reasons[index];
  return (
    typeof reason === 'object' &&
    reason !== null &&
    (reason as { Code?: unknown }).Code === 'ConditionalCheckFailed'
  );
};
