import { Router, type Request, type Response } from 'express';
import type { BuyerCore } from '../../core';
import { asyncHandler, parseWithSchema } from '../validation';
import { getTenant } from '../../tenant/tenant-context';
import { auditQuerySchema } from '../schemas';

export const createAuditRouter = (core: BuyerCore): Router => {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const query = parseWithSchema(auditQuerySchema, {
        mandateId: typeof req.query.mandateId === 'string' ? req.query.mandateId : undefined,
        taskId: typeof req.query.taskId === 'string' ? req.query.taskId : undefined,
        toolUseId: typeof req.query.toolUseId === 'string' ? req.query.toolUseId : undefined,
        type: typeof req.query.type === 'string' ? req.query.type : undefined,
      });
      const events = await core.auditRepository.list(tenant.companyId, query);
      res.status(200).json({ events });
    }),
  );

  return router;
};
