import { Router, type Request, type Response } from 'express';
import type { BuyerCore } from '../../core';
import { getTenant } from '../../tenant/tenant-context';
import { asyncHandler, parseWithSchema } from '../validation';
import { spendingQuerySchema } from '../schemas';

export const createSpendingRouter = (core: BuyerCore): Router => {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const query = parseWithSchema(spendingQuerySchema, req.query ?? {});
      const view = await core.spendingService.view(tenant, query);
      res.status(200).json(view);
    }),
  );

  return router;
};
