import type { Request, Response } from 'express';
import { AnalyzeBoletoRequestSchema } from '../schemas/analyze-boleto';
import {
  BoletoInputMismatchError,
  type AnalyzeBoletoService,
} from '../services/analyze-boleto';
import type { TenantContext } from '../tenant/tenant-context';

export function analyzeBoletoRoute(service: AnalyzeBoletoService) {
  return (req: Request, res: Response): void => {
    const body = AnalyzeBoletoRequestSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({
        error: 'VALIDACAO_INVALIDA',
        details: body.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
          code: issue.code,
        })),
      });
      return;
    }

    const tenant = res.locals.tenant as TenantContext;

    try {
      const result = service(tenant.companyId, body.data);
      res.status(200).json(result);
    } catch (error) {
      if (error instanceof BoletoInputMismatchError) {
        res.status(422).json({
          error: 'DADOS_DIVERGENTES_DA_LINHA',
          details: error.mismatches,
        });
        return;
      }
      throw error;
    }
  };
}
