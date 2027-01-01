import { describe, expect, it } from 'vitest';
import { mapCognitoClaimsToTenant } from '../src/tenant/cognito';

describe('mapeamento de claims Cognito para tenant', () => {
  it('extrai empresa, ator e perfil dos grupos do token', () => {
    expect(
      mapCognitoClaimsToTenant({
        sub: 'user-123',
        'cognito:groups': ['empresa-alpha', 'admin'],
      }),
    ).toEqual({
      companyId: 'empresa-alpha',
      actorId: 'user-123',
      role: 'ADMIN',
    });
  });

  it('usa ANALYST quando não há grupo admin e aceita grupos serializados', () => {
    expect(
      mapCognitoClaimsToTenant({
        sub: 'user-456',
        'cognito:groups': '["empresa-beta"]',
      }),
    ).toEqual({
      companyId: 'empresa-beta',
      actorId: 'user-456',
      role: 'ANALYST',
    });

    expect(
      mapCognitoClaimsToTenant({
        username: 'user-789',
        'cognito:groups': 'empresa-alpha,admin',
      }),
    ).toEqual({
      companyId: 'empresa-alpha',
      actorId: 'user-789',
      role: 'ADMIN',
    });
  });

  it('recusa token sem exatamente uma empresa', () => {
    expect(mapCognitoClaimsToTenant({ sub: 'user-1', 'cognito:groups': [] })).toBeNull();
    expect(
      mapCognitoClaimsToTenant({ sub: 'user-1', 'cognito:groups': ['admin'] }),
    ).toBeNull();
    expect(
      mapCognitoClaimsToTenant({
        sub: 'user-1',
        'cognito:groups': ['empresa-alpha', 'empresa-beta'],
      }),
    ).toBeNull();
    expect(mapCognitoClaimsToTenant({ sub: 'user-1' })).toBeNull();
    expect(mapCognitoClaimsToTenant(null)).toBeNull();
  });

  it('não exige ator para montar o contexto, mantendo compatibilidade com o tenant', () => {
    expect(
      mapCognitoClaimsToTenant({ 'cognito:groups': ['empresa-alpha'] }),
    ).toEqual({
      companyId: 'empresa-alpha',
      role: 'ANALYST',
    });
  });
});
