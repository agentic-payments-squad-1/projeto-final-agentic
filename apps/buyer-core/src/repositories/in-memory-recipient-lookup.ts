import type { RecipientLookup, RecipientLookupEntry } from '../ports/buyer-repository';

export class InMemoryRecipientLookup implements RecipientLookup {
  private readonly byLine = new Map<string, string>();

  constructor(entries: RecipientLookupEntry[]) {
    for (const entry of entries) {
      this.byLine.set(entry.linhaDigitavel.replace(/[\s.-]/g, ''), entry.cnpjQueRecebe);
    }
  }

  findCnpjQueRecebe(linhaDigitavel: string): string | null {
    return this.byLine.get(linhaDigitavel.replace(/[\s.-]/g, '')) ?? null;
  }

  listRecipients(): RecipientLookupEntry[] {
    return [...this.byLine.entries()].map(([linhaDigitavel, cnpjQueRecebe]) => ({
      linhaDigitavel,
      cnpjQueRecebe,
    }));
  }
}
