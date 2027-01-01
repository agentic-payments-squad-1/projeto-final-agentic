import type { Request, Response } from 'express';
import type { BuyerCore } from '../../core';
import { parseWithSchema, asyncHandler } from '../validation';
import { getTenant } from '../../tenant/tenant-context';
import {
  createMandateSchema,
  ledgerQuerySchema,
  revokeMandateSchema,
} from '../schemas';
import { Router } from 'express';

export const createMandatesRouter = (core: BuyerCore): Router => {
  const router = Router();

  router.post(
    '/',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const body = parseWithSchema(createMandateSchema, req.body ?? {});
      const mandate = await core.mandateService.create(tenant, body);
      res.status(201).json(mandate);
    }),
  );

  router.get(
    '/',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const mandates = await core.mandateService.list(tenant);
      res.status(200).json({ mandates });
    }),
  );

  router.get(
    '/:mandateId',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const mandate = await core.mandateService.get(tenant, req.params.mandateId);
      res.status(200).json(mandate);
    }),
  );

  router.get(
    '/:mandateId/ledger',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const query = parseWithSchema(ledgerQuerySchema, req.query);
      const usage = await core.ledgerService.getUsage(tenant, req.params.mandateId, query.month);
      res.status(200).json(usage);
    }),
  );

  router.post(
    '/:mandateId/sign',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const mandate = await core.mandateService.sign(tenant, req.params.mandateId);
      res.status(200).json(mandate);
    }),
  );

  router.post(
    '/:mandateId/revoke',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const body = parseWithSchema(revokeMandateSchema, req.body ?? {});
      const mandate = await core.mandateService.revoke(
        tenant,
        req.params.mandateId,
        body.reason,
      );
      res.status(200).json(mandate);
    }),
  );

  return router;
};
