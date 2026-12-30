import type { NextFunction, Request, Response } from 'express';

export type UserRole = 'ADMIN' | 'ANALYST';

export interface TenantContext {
  companyId: string;
  actorId?: string;
  role?: UserRole;
}

/**
 * Seam de tenant do servidor. Em produção será substituído por um resolver
 * baseado no token do Cognito (claim do usuário/empresa); nunca deve ler o
 * companyId do corpo do boleto.
 */
export type TenantResolver = (
  req: Request,
) => TenantContext | null | Promise<TenantContext | null>;

export function createTenantMiddleware(resolver: TenantResolver) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenant = await resolver(req);
      const companyId = tenant?.companyId?.trim();

      if (!companyId) {
        res.status(401).json({ error: 'TENANT_NAO_IDENTIFICADO' });
        return;
      }

      const actorId = tenant?.actorId?.trim();
      const role = tenant?.role;
      res.locals.tenant = {
        companyId,
        ...(actorId ? { actorId } : {}),
        ...(role ? { role } : {}),
      } satisfies TenantContext;
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Resolver TEMPORÁRIO para desenvolvimento local/testes: lê o tenant dos
 * cabeçalhos `x-company-id` (ou BUYER_TENANT_HEADER) e `x-actor-id` (ou
 * BUYER_ACTOR_HEADER). Deve ser trocado pelo middleware de autenticação
 * Cognito da Frente 5 antes de produção.
 */
export function createHeaderTenantResolver(
  headerName = 'x-company-id',
  actorHeaderName = 'x-actor-id',
): TenantResolver {
  return (req: Request) => {
    const raw = req.header(headerName);
    const companyId = raw?.trim();
    if (!companyId) {
      return null;
    }
    const actorId = req.header(actorHeaderName)?.trim();
    const rawRole = req.header('x-actor-role')?.trim().toUpperCase();
    const role: UserRole = rawRole === 'ADMIN' ? 'ADMIN' : 'ANALYST';
    return {
      companyId,
      ...(actorId ? { actorId } : {}),
      ...(role ? { role } : {}),
    };
  };
}

export function getTenant(res: Response): TenantContext {
  return res.locals.tenant as TenantContext;
}
