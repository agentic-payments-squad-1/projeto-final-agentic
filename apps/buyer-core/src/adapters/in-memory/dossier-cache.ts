import type { DossierCache } from '../../triage/ports';
import type { CachedDossier } from '../../triage/types';

const normalizeCnpj = (value: string): string => value.replace(/\D/g, '');
const cacheKey = (tenantId: string, cnpj: string): string =>
  `${tenantId}\u0000${normalizeCnpj(cnpj)}`;

export class InMemoryDossierCache implements DossierCache {
  private readonly entries = new Map<string, CachedDossier>();

  async get(tenantId: string, cnpj: string): Promise<CachedDossier | null> {
    const entry = this.entries.get(cacheKey(tenantId, cnpj));
    return entry
      ? {
          dossier: { ...entry.dossier },
          cachedAt: entry.cachedAt,
          queryType: entry.queryType,
        }
      : null;
  }

  async set(tenantId: string, cnpj: string, entry: CachedDossier): Promise<void> {
    this.entries.set(cacheKey(tenantId, cnpj), {
      dossier: { ...entry.dossier },
      cachedAt: entry.cachedAt,
      queryType: entry.queryType,
    });
  }
}
