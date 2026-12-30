import { randomUUID } from 'node:crypto';
import { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ConflictError } from '../../domain/errors';
import {
  CLOSED_MANDATE_TTL_MS,
  emptyMonthUsage,
  toMonthUsage,
  type LedgerBucket,
  type MonthUsage,
  type Reservation,
} from '../../domain/ledger';
import type {
  LedgerRepository,
  MutateReservationInput,
  ReleaseLedgerResult,
  ReleaseReservationInput,
  ReservationFilter,
  ReserveLedgerInput,
  ReserveLedgerResult,
  SettleLedgerResult,
} from '../../ports/ledger-repository';
import {
  cancellationReasons,
  companyPk,
  isConditionalCheckFailed,
  isTransactionCanceled,
  ledgerSk,
  reasonFailed,
  reservationSk,
  STRIP_UNDEFINED,
  type DocumentClientLike,
} from './keys';

const toReservationItem = (reservation: Reservation): Record<string, unknown> => ({
  pk: companyPk(reservation.companyId),
  sk: reservationSk(reservation.taskId, reservation.toolUseId),
  entityType: 'RESERVATION',
  ...STRIP_UNDEFINED(reservation as unknown as Record<string, unknown>),
});

const reservationFromItem = (item: Record<string, unknown>): Reservation => {
  const { pk: _pk, sk: _sk, entityType: _entityType, ...reservation } = item;
  return reservation as unknown as Reservation;
};

const bucketFromItem = (item: Record<string, unknown>): LedgerBucket => ({
  companyId: String(item.companyId),
  month: String(item.month),
  monthlyCapCentavos: Number(item.monthlyCapCentavos),
  reservedCentavos: Number(item.reservedCentavos ?? 0),
  settledCentavos: Number(item.settledCentavos ?? 0),
  remainingCentavos: Number(item.remainingCentavos),
  updatedAt: String(item.updatedAt),
});

const sameTerms = (reservation: Reservation, input: ReserveLedgerInput): boolean =>
  reservation.mandateId === input.mandateId &&
  reservation.providerId === input.providerId &&
  reservation.amountCentavos === input.amountCentavos;

export class DynamoLedgerRepository implements LedgerRepository {
  constructor(
    private readonly client: DocumentClientLike,
    private readonly tableName: string,
  ) {}

  async reserve(input: ReserveLedgerInput): Promise<ReserveLedgerResult> {
    const existing = await this.getReservation(input.companyId, input.taskId, input.toolUseId);
    if (existing) {
      if (!sameTerms(existing, input)) {
        return {
          outcome: 'blocked',
          reason: 'IDEMPOTENCY_CONFLICT',
          existing,
        };
      }
      if (existing.state === 'RESERVED' || existing.state === 'SETTLED') {
        return { outcome: 'idempotent', reservation: existing };
      }
    }

    const nowIso = input.now.toISOString();
    const reservation: Reservation = {
      id: existing?.id ?? randomUUID(),
      companyId: input.companyId,
      mandateId: input.mandateId,
      taskId: input.taskId,
      toolUseId: input.toolUseId,
      providerId: input.providerId,
      amountCentavos: input.amountCentavos,
      month: input.month,
      state: 'RESERVED',
      attempts: existing ? existing.attempts + 1 : 1,
      expiresAt: new Date(input.now.getTime() + CLOSED_MANDATE_TTL_MS).toISOString(),
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    const putItem: Record<string, unknown> = {
      TableName: this.tableName,
      Item: toReservationItem(reservation),
    };
    if (existing) {
      putItem.ConditionExpression =
        '#state = :released AND mandateId = :mandateId AND providerId = :providerId AND amountCentavos = :amount';
      putItem.ExpressionAttributeNames = { '#state': 'state' };
      putItem.ExpressionAttributeValues = {
        ':released': 'RELEASED',
        ':mandateId': input.mandateId,
        ':providerId': input.providerId,
        ':amount': input.amountCentavos,
      };
    } else {
      putItem.ConditionExpression = 'attribute_not_exists(pk)';
    }

    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            { Put: putItem as any },
            { Update: this.buildReserveLedgerUpdate(input, nowIso) as any },
          ],
        }),
      );
      return { outcome: 'reserved', reservation };
    } catch (error) {
      if (isTransactionCanceled(error)) {
        const reasons = cancellationReasons(error);
        if (reasonFailed(reasons, 0)) {
          const concurrent = await this.getReservation(
            input.companyId,
            input.taskId,
            input.toolUseId,
          );
          if (concurrent && !sameTerms(concurrent, input)) {
            return {
              outcome: 'blocked',
              reason: 'IDEMPOTENCY_CONFLICT',
              existing: concurrent,
            };
          }
          if (
            concurrent &&
            (concurrent.state === 'RESERVED' || concurrent.state === 'SETTLED')
          ) {
            return { outcome: 'idempotent', reservation: concurrent };
          }
        }
        if (reasonFailed(reasons, 1)) {
          return { outcome: 'blocked', reason: 'MONTHLY_CAP_EXCEEDED' };
        }
      }
      if (isConditionalCheckFailed(error)) {
        return { outcome: 'blocked', reason: 'MONTHLY_CAP_EXCEEDED' };
      }
      throw error;
    }
  }

  async settle(input: MutateReservationInput): Promise<SettleLedgerResult> {
    const existing = await this.getReservation(input.companyId, input.taskId, input.toolUseId);
    if (!existing) {
      return { outcome: 'blocked', reason: 'RESERVATION_NOT_FOUND' };
    }
    if (existing.state === 'SETTLED') {
      return { outcome: 'already_settled', reservation: existing };
    }
    if (existing.state === 'RELEASED') {
      return { outcome: 'blocked', reason: 'RESERVATION_RELEASED', reservation: existing };
    }

    const nowIso = input.now.toISOString();
    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: {
                  pk: companyPk(input.companyId),
                  sk: reservationSk(input.taskId, input.toolUseId),
                },
                UpdateExpression: 'SET #state = :settled, settledAt = :now, updatedAt = :now',
                ConditionExpression: '#state = :reserved',
                ExpressionAttributeNames: { '#state': 'state' },
                ExpressionAttributeValues: {
                  ':settled': 'SETTLED',
                  ':reserved': 'RESERVED',
                  ':now': nowIso,
                },
              },
            },
            { Update: this.buildSettleLedgerUpdate(existing, nowIso) as any },
          ],
        }),
      );
    } catch (error) {
      if (isTransactionCanceled(error) && reasonFailed(cancellationReasons(error), 0)) {
        return this.reconcileSettle(input);
      }
      throw error;
    }

    return {
      outcome: 'settled',
      reservation: {
        ...existing,
        state: 'SETTLED',
        settledAt: nowIso,
        updatedAt: nowIso,
      },
    };
  }

  async release(input: ReleaseReservationInput): Promise<ReleaseLedgerResult> {
    const existing = await this.getReservation(input.companyId, input.taskId, input.toolUseId);
    if (!existing) {
      return { outcome: 'blocked', reason: 'RESERVATION_NOT_FOUND' };
    }
    if (existing.state === 'RELEASED') {
      return { outcome: 'already_released', reservation: existing };
    }
    if (existing.state === 'SETTLED') {
      return {
        outcome: 'blocked',
        reason: 'RESERVATION_ALREADY_SETTLED',
        reservation: existing,
      };
    }

    const nowIso = input.now.toISOString();
    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: {
                  pk: companyPk(input.companyId),
                  sk: reservationSk(input.taskId, input.toolUseId),
                },
                UpdateExpression:
                  'SET #state = :released, releasedAt = :now, releaseReason = :reason, updatedAt = :now',
                ConditionExpression: '#state = :reserved',
                ExpressionAttributeNames: { '#state': 'state' },
                ExpressionAttributeValues: {
                  ':released': 'RELEASED',
                  ':reserved': 'RESERVED',
                  ':now': nowIso,
                  ':reason': input.reason,
                },
              },
            },
            { Update: this.buildReleaseLedgerUpdate(existing, nowIso) as any },
          ],
        }),
      );
    } catch (error) {
      if (isTransactionCanceled(error) && reasonFailed(cancellationReasons(error), 0)) {
        return this.reconcileRelease(input);
      }
      throw error;
    }

    return {
      outcome: 'released',
      reservation: {
        ...existing,
        state: 'RELEASED',
        releasedAt: nowIso,
        releaseReason: input.reason,
        updatedAt: nowIso,
      },
    };
  }

  async getReservation(
    companyId: string,
    taskId: string,
    toolUseId: string,
  ): Promise<Reservation | undefined> {
    const result = (await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: {
          pk: companyPk(companyId),
          sk: reservationSk(taskId, toolUseId),
        },
      }),
    )) as { Item?: Record<string, unknown> };
    return result.Item ? reservationFromItem(result.Item) : undefined;
  }

  async listReservations(
    companyId: string,
    filter: ReservationFilter = {},
  ): Promise<Reservation[]> {
    const reservations: Reservation[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const result = (await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: {
            ':pk': companyPk(companyId),
            ':prefix': 'RESERVATION#',
          },
          ExclusiveStartKey: exclusiveStartKey,
        }),
      )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
      for (const item of result.Items ?? []) {
        reservations.push(reservationFromItem(item));
      }
      exclusiveStartKey = result.LastEvaluatedKey;
    } while (exclusiveStartKey);

    return reservations
      .filter((reservation) =>
        filter.mandateId ? reservation.mandateId === filter.mandateId : true,
      )
      .filter((reservation) => (filter.month ? reservation.month === filter.month : true))
      .filter((reservation) => (filter.state ? reservation.state === filter.state : true))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }

  async getUsage(
    companyId: string,
    month: string,
    monthlyCapCentavos: number,
  ): Promise<MonthUsage> {
    const result = (await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: {
          pk: companyPk(companyId),
          sk: ledgerSk(month),
        },
      }),
    )) as { Item?: Record<string, unknown> };
    if (!result.Item) {
      return emptyMonthUsage(companyId, month, monthlyCapCentavos);
    }
    return toMonthUsage(bucketFromItem(result.Item));
  }

  async applyMonthlyCap(
    companyId: string,
    month: string,
    monthlyCapCentavos: number,
    now: Date,
  ): Promise<void> {
    const key = { pk: companyPk(companyId), sk: ledgerSk(month) };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = (await this.client.send(
        new GetCommand({
          TableName: this.tableName,
          Key: key,
          ConsistentRead: true,
        }),
      )) as { Item?: Record<string, unknown> };
      if (!result.Item) {
        return;
      }

      const bucket = bucketFromItem(result.Item);
      const remainingCentavos = Math.max(
        0,
        monthlyCapCentavos - bucket.reservedCentavos - bucket.settledCentavos,
      );

      try {
        await this.client.send(
          new UpdateCommand({
            TableName: this.tableName,
            Key: key,
            UpdateExpression:
              'SET monthlyCapCentavos = :cap, remainingCentavos = :remaining, updatedAt = :now',
            ConditionExpression:
              'attribute_exists(pk) AND reservedCentavos = :reserved AND settledCentavos = :settled',
            ExpressionAttributeValues: {
              ':cap': monthlyCapCentavos,
              ':remaining': remainingCentavos,
              ':now': now.toISOString(),
              ':reserved': bucket.reservedCentavos,
              ':settled': bucket.settledCentavos,
            },
          }),
        );
        return;
      } catch (error) {
        if (!isConditionalCheckFailed(error)) {
          throw error;
        }
        continue;
      }
    }
    throw new ConflictError(
      'LEDGER_VERSION_CONFLICT',
      'Ledger foi alterado concorrentemente; tente novamente.',
    );
  }

  private async reconcileSettle(
    input: MutateReservationInput,
  ): Promise<SettleLedgerResult> {
    const current = await this.getReservation(input.companyId, input.taskId, input.toolUseId);
    if (!current) {
      return { outcome: 'blocked', reason: 'RESERVATION_NOT_FOUND' };
    }
    if (current.state === 'SETTLED') {
      return { outcome: 'already_settled', reservation: current };
    }
    if (current.state === 'RELEASED') {
      return { outcome: 'blocked', reason: 'RESERVATION_RELEASED', reservation: current };
    }
    throw new Error('Settle transaction canceled without a recognizable reservation state.');
  }

  private async reconcileRelease(
    input: ReleaseReservationInput,
  ): Promise<ReleaseLedgerResult> {
    const current = await this.getReservation(input.companyId, input.taskId, input.toolUseId);
    if (!current) {
      return { outcome: 'blocked', reason: 'RESERVATION_NOT_FOUND' };
    }
    if (current.state === 'RELEASED') {
      return { outcome: 'already_released', reservation: current };
    }
    if (current.state === 'SETTLED') {
      return {
        outcome: 'blocked',
        reason: 'RESERVATION_ALREADY_SETTLED',
        reservation: current,
      };
    }
    throw new Error('Release transaction canceled without a recognizable reservation state.');
  }

  private buildReserveLedgerUpdate(
    input: ReserveLedgerInput,
    nowIso: string,
  ): Record<string, unknown> {
    return {
      TableName: this.tableName,
      Key: {
        pk: companyPk(input.companyId),
        sk: ledgerSk(input.month),
      },
      UpdateExpression:
        'SET remainingCentavos = if_not_exists(remainingCentavos, :cap) - :amount, ' +
        'reservedCentavos = if_not_exists(reservedCentavos, :zero) + :amount, ' +
        'settledCentavos = if_not_exists(settledCentavos, :zero), ' +
        'monthlyCapCentavos = if_not_exists(monthlyCapCentavos, :cap), ' +
        'updatedAt = :now, companyId = :companyId, ' +
        '#month = :month, entityType = :ledger',
      ConditionExpression: 'attribute_not_exists(#remaining) OR #remaining >= :amount',
      ExpressionAttributeNames: {
        '#remaining': 'remainingCentavos',
        '#month': 'month',
      },
      ExpressionAttributeValues: {
        ':cap': input.monthlyCapCentavos,
        ':amount': input.amountCentavos,
        ':zero': 0,
        ':now': nowIso,
        ':companyId': input.companyId,
        ':month': input.month,
        ':ledger': 'LEDGER',
      },
    };
  }

  private buildSettleLedgerUpdate(
    reservation: Reservation,
    nowIso: string,
  ): Record<string, unknown> {
    return {
      TableName: this.tableName,
      Key: {
        pk: companyPk(reservation.companyId),
        sk: ledgerSk(reservation.month),
      },
      UpdateExpression:
        'SET reservedCentavos = reservedCentavos - :amount, ' +
        'settledCentavos = settledCentavos + :amount, updatedAt = :now',
      ConditionExpression: 'attribute_exists(pk) AND reservedCentavos >= :amount',
      ExpressionAttributeValues: {
        ':amount': reservation.amountCentavos,
        ':now': nowIso,
      },
    };
  }

  private buildReleaseLedgerUpdate(
    reservation: Reservation,
    nowIso: string,
  ): Record<string, unknown> {
    return {
      TableName: this.tableName,
      Key: {
        pk: companyPk(reservation.companyId),
        sk: ledgerSk(reservation.month),
      },
      UpdateExpression:
        'SET reservedCentavos = reservedCentavos - :amount, ' +
        'remainingCentavos = remainingCentavos + :amount, updatedAt = :now',
      ConditionExpression: 'attribute_exists(pk) AND reservedCentavos >= :amount',
      ExpressionAttributeValues: {
        ':amount': reservation.amountCentavos,
        ':now': nowIso,
      },
    };
  }
}
