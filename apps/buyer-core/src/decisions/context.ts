import type { Response } from 'express';
import { getTenant } from '../tenant/tenant-context';
import { contextRequiredError } from './errors';
import type { DecisionContext } from './types';

/**
 * Lê o contexto de decisão apenas do seam de tenant do servidor
 * (`res.locals.tenant`), preenchido pelo middleware único `x-company-id` +
 * `x-actor-id` em desenvolvimento local. Nunca lê empresa/usuário do corpo.
 */
export function resolveDecisionContext(res: Response): DecisionContext {
  let tenant;
  try {
    tenant = getTenant(res);
  } catch {
    throw contextRequiredError();
  }
  const companyId = tenant?.companyId?.trim();
  const actorId = tenant?.actorId?.trim();
  if (!companyId || !actorId) {
    throw contextRequiredError();
  }
  return { companyId, actorId };
}

export type DecisionContextResolver = (res: Response) => DecisionContext;
