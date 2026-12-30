import type { Mandate } from '../domain/mandate';

export interface MandateRepository {
  create(mandate: Mandate): Promise<void>;
  get(companyId: string, mandateId: string): Promise<Mandate | undefined>;
  list(companyId: string): Promise<Mandate[]>;
  save(mandate: Mandate): Promise<void>;
}
