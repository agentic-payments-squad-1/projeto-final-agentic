import { Router, type Request, type Response } from 'express';
import type { BuyerCore } from '../../core';
import type { BlockReason } from '../../domain/block-reasons';
import { asyncHandler, parseWithSchema } from '../validation';
import { getTenant } from '../../tenant/tenant-context';
import {
  authorizeOrReserveSchema,
  ledgerQuerySchema,
  releaseReservationSchema,
  settleReservationSchema,
} from '../schemas';

const blockedStatus = (reason: BlockReason): number => {
  if (reason === 'MANDATE_NOT_FOUND' || reason === 'RESERVATION_NOT_FOUND') {
    return 404;
  }
  if (
    reason === 'IDEMPOTENCY_CONFLICT' ||
    reason === 'RESERVATION_RELEASED' ||
    reason === 'RESERVATION_ALREADY_SETTLED'
  ) {
    return 409;
  }
  return 403;
};

export const createLedgerRouter = (core: BuyerCore): Router => {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const query = parseWithSchema(ledgerQuerySchema, req.query);
      const usage = await core.ledgerService.getCompanyUsage(tenant, query.month);
      res.status(200).json(usage);
    }),
  );

  router.post(
    '/authorize',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const body = parseWithSchema(authorizeOrReserveSchema, req.body ?? {});
      const result = await core.ledgerService.authorize(tenant, body);
      res.status(200).json(result);
    }),
  );

  router.post(
    '/reserve',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const body = parseWithSchema(authorizeOrReserveSchema, req.body ?? {});
      const result = await core.ledgerService.reserve(tenant, body);
      if (result.status === 'blocked') {
        res.status(blockedStatus(result.reason)).json(result);
        return;
      }
      res.status(result.status === 'reserved' ? 201 : 200).json(result);
    }),
  );

  router.post(
    '/settle',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const body = parseWithSchema(settleReservationSchema, req.body ?? {});
      const result = await core.ledgerService.settle(tenant, body);
      if (result.status === 'blocked') {
        res.status(blockedStatus(result.reason)).json(result);
        return;
      }
      res.status(200).json(result);
    }),
  );

  router.post(
    '/release',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const body = parseWithSchema(releaseReservationSchema, req.body ?? {});
      const result = await core.ledgerService.release(tenant, {
        taskId: body.taskId,
        toolUseId: body.toolUseId,
        reason: body.reason as Parameters<typeof core.ledgerService.release>[1]['reason'],
      });
      if (result.status === 'blocked') {
        res.status(blockedStatus(result.reason)).json(result);
        return;
      }
      res.status(200).json(result);
    }),
  );

  router.get(
    '/reservations',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const mandateId =
        typeof req.query.mandateId === 'string' && req.query.mandateId.length > 0
          ? req.query.mandateId
          : undefined;
      const month =
        typeof req.query.month === 'string' && req.query.month.length > 0
          ? req.query.month
          : undefined;
      const reservations = await core.ledgerService.listReservations(tenant, {
        mandateId,
        month,
      });
      res.status(200).json({ reservations });
    }),
  );

  return router;
};
