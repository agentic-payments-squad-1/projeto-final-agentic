import { Router, type Request, type Response } from 'express';
import { ValidationError } from '../domain/errors';
import { asyncHandler, parseWithSchema } from '../http/validation';
import { normalizeLinhaDigitavel } from '../parser/febraban';
import { getTenant } from '../tenant/tenant-context';
import {
  BoletoListQuerySchema,
  IngestBoletoRequestSchema,
} from './schemas';
import type { BoletosService } from './service';

const parseParam = (raw: string | undefined): string => {
  if (typeof raw !== 'string') {
    throw new ValidationError('VALIDATION_ERROR', 'linhaDigitavel é obrigatória');
  }
  const normalized = normalizeLinhaDigitavel(raw.trim());
  if (!normalized || normalized.length > 100) {
    throw new ValidationError('VALIDATION_ERROR', 'linhaDigitavel inválida');
  }
  return normalized;
};

export const createBoletosRouter = (boletosService: BoletosService): Router => {
  const router = Router();

  router.post(
    '/',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const body = parseWithSchema(IngestBoletoRequestSchema, req.body ?? {});
      const result = await boletosService.ingest(tenant, body);
      res.status(201).json(result);
    }),
  );

  router.get(
    '/',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const query = parseWithSchema(BoletoListQuerySchema, req.query ?? {});
      const lote = await boletosService.list(tenant.companyId, query);
      res.status(200).json(lote);
    }),
  );

  router.get(
    '/:linhaDigitavel',
    asyncHandler(async (req: Request, res: Response) => {
      const tenant = getTenant(res);
      const linhaDigitavel = parseParam(req.params.linhaDigitavel);
      const boleto = await boletosService.get(tenant.companyId, linhaDigitavel);
      res.status(200).json({ boleto });
    }),
  );

  return router;
};
