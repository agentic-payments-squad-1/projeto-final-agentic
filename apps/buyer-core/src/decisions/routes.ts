import { Router, type NextFunction, type Request, type Response } from 'express';
import type { DecisionService } from './service';
import type { DecisionContextResolver } from './context';
import { resolveDecisionContext } from './context';
import {
  DecisionHistoryQuerySchema,
  HoldBodySchema,
  ReleaseBatchBodySchema,
  ReleaseBodySchema,
  UndoBodySchema,
  parseBodySchema,
  parseLinhaDigitavelParam,
} from './schemas';
import { validationError } from './errors';
import type { DecisionContext } from './types';

export interface DecisionsRouterDependencies {
  decisionService: DecisionService;
  resolveContext?: DecisionContextResolver;
}

type AsyncRoute = (req: Request, res: Response, next: NextFunction) => Promise<void>;

const asyncHandler = (handler: AsyncRoute) => (req: Request, res: Response, next: NextFunction): void => {
  void handler(req, res, next).catch(next);
};

const resolveIdempotencyKey = (
  req: Request,
  bodyKey: string | undefined,
): string | undefined => {
  const rawHeader = req.header('idempotency-key');
  const headerKey = rawHeader === undefined ? undefined : rawHeader.trim();
  if (headerKey !== undefined && (headerKey.length === 0 || headerKey.length > 200)) {
    throw validationError('idempotency-key deve ter entre 1 e 200 caracteres');
  }
  if (bodyKey !== undefined && headerKey !== undefined && bodyKey !== headerKey) {
    throw validationError('idempotencyKey divergente entre corpo e cabeçalho');
  }
  return bodyKey ?? headerKey;
};

const getContext = (res: Response): DecisionContext =>
  res.locals.decisionContext as DecisionContext;

export const createDecisionsRouter = ({
  decisionService,
  resolveContext = resolveDecisionContext,
}: DecisionsRouterDependencies): Router => {
  const router = Router();

  router.use((_req, res, next) => {
    try {
      res.locals.decisionContext = resolveContext(res);
      next();
    } catch (error) {
      next(error);
    }
  });

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const query = parseBodySchema(DecisionHistoryQuerySchema, req.query ?? {});
      const history = await decisionService.listHistory(getContext(res), query);
      res.status(200).json(history);
    }),
  );

  router.post(
    '/batch-release',
    asyncHandler(async (req, res) => {
      const body = parseBodySchema(ReleaseBatchBodySchema, req.body ?? {});
      const idempotencyKey = resolveIdempotencyKey(req, body.idempotencyKey);
      const result = await decisionService.releaseBatch(getContext(res), {
        linhasDigitaveis: body.linhasDigitaveis,
        scope: body.scope,
        idempotencyKey,
      });
      res.status(200).json(result);
    }),
  );

  router.post(
    '/:linhaDigitavel/release',
    asyncHandler(async (req, res) => {
      const linhaDigitavel = parseLinhaDigitavelParam(req.params.linhaDigitavel);
      const body = parseBodySchema(ReleaseBodySchema, req.body ?? {});
      const idempotencyKey = resolveIdempotencyKey(req, body.idempotencyKey);
      const result = await decisionService.release(getContext(res), linhaDigitavel, {
        justification: body.justification,
        idempotencyKey,
      });
      res.status(200).json(result);
    }),
  );

  router.post(
    '/:linhaDigitavel/hold',
    asyncHandler(async (req, res) => {
      const linhaDigitavel = parseLinhaDigitavelParam(req.params.linhaDigitavel);
      const body = parseBodySchema(HoldBodySchema, req.body ?? {});
      const idempotencyKey = resolveIdempotencyKey(req, body.idempotencyKey);
      const result = await decisionService.hold(getContext(res), linhaDigitavel, {
        reason: body.reason,
        idempotencyKey,
      });
      res.status(200).json(result);
    }),
  );

  router.post(
    '/:linhaDigitavel/undo',
    asyncHandler(async (req, res) => {
      const linhaDigitavel = parseLinhaDigitavelParam(req.params.linhaDigitavel);
      const body = parseBodySchema(UndoBodySchema, req.body ?? {});
      const idempotencyKey = resolveIdempotencyKey(req, body.idempotencyKey);
      const result = await decisionService.undo(getContext(res), linhaDigitavel, {
        reason: body.reason,
        idempotencyKey,
      });
      res.status(200).json(result);
    }),
  );

  router.get(
    '/:linhaDigitavel/audit',
    asyncHandler(async (req, res) => {
      const linhaDigitavel = parseLinhaDigitavelParam(req.params.linhaDigitavel);
      const audit = await decisionService.getAudit(getContext(res), linhaDigitavel);
      res.status(200).json(audit);
    }),
  );

  router.get(
    '/:linhaDigitavel',
    asyncHandler(async (req, res) => {
      const linhaDigitavel = parseLinhaDigitavelParam(req.params.linhaDigitavel);
      const decision = await decisionService.getDecision(getContext(res), linhaDigitavel);
      res.status(200).json(decision);
    }),
  );

  return router;
};
