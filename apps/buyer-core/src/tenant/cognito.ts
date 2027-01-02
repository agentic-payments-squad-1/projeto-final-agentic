import type { Request } from 'express';
import type { TenantContext, TenantResolver, UserRole } from './tenant-context';

const COMPANY_GROUP_PREFIX = 'empresa-';
const ADMIN_GROUP = 'admin';
const TENANT_REQUEST_PROPERTY = Symbol('confereTenant');

export type CognitoClaims = Record<string, unknown>;

const parseGroups = (raw: unknown): string[] => {
  if (Array.isArray(raw)) {
    return raw
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.trim())
      .filter(Boolean);
  }
  if (typeof raw !== 'string') {
    return [];
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return [];
  }
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .filter((value): value is string => typeof value === 'string')
          .map((value) => value.trim())
          .filter(Boolean);
      }
    } catch {
      // Cai no separador por vírgula/espaço abaixo.
    }
  }
  const withoutBrackets =
    trimmed.startsWith('[') && trimmed.endsWith(']')
      ? trimmed.slice(1, -1)
      : trimmed;
  return withoutBrackets
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter(Boolean);
};

const firstNonEmptyString = (...values: unknown[]): string | undefined => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  return undefined;
};

/**
 * Converte os claims do token Cognito no mesmo contexto de tenant usado pelo
 * restante do Buyer Core. A empresa vem de exatamente um grupo `empresa-*`;
 * `admin` define o perfil e `sub` (ou fallback) identifica o ator.
 */
export const mapCognitoClaimsToTenant = (
  claims: CognitoClaims | null | undefined,
): TenantContext | null => {
  if (!claims) {
    return null;
  }
  const groups = parseGroups(claims['cognito:groups']);
  const companies = Array.from(
    new Set(
      groups.filter(
        (group) =>
          group.startsWith(COMPANY_GROUP_PREFIX) && group.length > COMPANY_GROUP_PREFIX.length,
      ),
    ),
  );
  if (companies.length !== 1) {
    return null;
  }
  const companyId = companies[0]!;
  const actorId = firstNonEmptyString(
    claims.sub,
    claims['cognito:username'],
    claims.username,
    claims.email,
  );
  const role: UserRole = groups.some((group) => group.toLowerCase() === ADMIN_GROUP)
    ? 'ADMIN'
    : 'ANALYST';

  return {
    companyId,
    ...(actorId ? { actorId } : {}),
    role,
  };
};

export const attachTenantToRequest = (
  req: Request,
  tenant: TenantContext | null,
): void => {
  (req as Request & { [TENANT_REQUEST_PROPERTY]?: TenantContext | null })[
    TENANT_REQUEST_PROPERTY
  ] = tenant;
};

export const createCognitoTenantResolver = (): TenantResolver => (req) =>
  (req as Request & { [TENANT_REQUEST_PROPERTY]?: TenantContext | null })[
    TENANT_REQUEST_PROPERTY
  ] ?? null;
