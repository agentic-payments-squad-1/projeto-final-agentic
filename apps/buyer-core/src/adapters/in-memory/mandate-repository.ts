import { ConflictError, NotFoundError } from '../../domain/errors';
import type { Mandate } from '../../domain/mandate';
import type { MandateRepository } from '../../ports/mandate-repository';
import { clone } from './keyed-mutex';

const mandateKey = (companyId: string, mandateId: string): string => `${companyId}\u0000${mandateId}`;

export class InMemoryMandateRepository implements MandateRepository {
  private readonly items = new Map<string, Mandate>();

  async create(mandate: Mandate): Promise<void> {
    const key = mandateKey(mandate.companyId, mandate.id);
    if (this.items.has(key)) {
      throw new ConflictError('MANDATE_ALREADY_EXISTS', 'Mandato já existe.');
    }
    this.items.set(key, clone(mandate));
  }

  async get(companyId: string, mandateId: string): Promise<Mandate | undefined> {
    const mandate = this.items.get(mandateKey(companyId, mandateId));
    return mandate ? clone(mandate) : undefined;
  }

  async list(companyId: string): Promise<Mandate[]> {
    return Array.from(this.items.values())
      .filter((mandate) => mandate.companyId === companyId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((mandate) => clone(mandate));
  }

  async save(mandate: Mandate): Promise<void> {
    const key = mandateKey(mandate.companyId, mandate.id);
    const existing = this.items.get(key);
    if (!existing) {
      throw new NotFoundError('MANDATE_NOT_FOUND', 'Mandato não encontrado.');
    }
    if (existing.version !== mandate.version - 1) {
      throw new ConflictError(
        'MANDATE_VERSION_CONFLICT',
        'Mandato foi alterado concorrentemente; recarregue o estado.',
      );
    }
    this.items.set(key, clone(mandate));
  }
}
