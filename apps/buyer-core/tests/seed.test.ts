import { describe, expect, it } from 'vitest';
import { parseLinhaDigitavel } from '../src/parser/febraban';
import { InMemoryBuyerRepository } from '../src/repositories/in-memory-buyer-repository';
import { InMemoryRecipientLookup } from '../src/repositories/in-memory-recipient-lookup';
import {
  createSeedData,
  seedLines,
  TENANT_ALPHA,
  TENANT_BETA,
} from '../src/seed/seed-data';

describe('seed isolado por tenant (RF01/RNF02)', () => {
  const seed = createSeedData();
  const repository = new InMemoryBuyerRepository(seed);
  const recipients = new InMemoryRecipientLookup(seed.recipients);

  it('isola fornecedores cadastrados por empresa', () => {
    const alphaSuppliers = repository.listSuppliers(TENANT_ALPHA);
    const betaSuppliers = repository.listSuppliers(TENANT_BETA);

    expect(alphaSuppliers).toHaveLength(2);
    expect(betaSuppliers).toHaveLength(1);
    expect(alphaSuppliers.map((s) => s.cnpj)).not.toContain(betaSuppliers[0].cnpj);
    expect(repository.findSupplierByCnpj(TENANT_ALPHA, betaSuppliers[0].cnpj)).toBeUndefined();
    expect(repository.findSupplierByCnpj(TENANT_BETA, alphaSuppliers[0].cnpj)).toBeUndefined();
  });

  it('isola histórico de pagamentos e calcula a média por fornecedor', () => {
    const alphaHistory = repository.listPaymentHistory(TENANT_ALPHA);
    const betaHistory = repository.listPaymentHistory(TENANT_BETA);

    expect(alphaHistory).toHaveLength(5);
    expect(betaHistory).toHaveLength(2);
    expect(alphaHistory.every((entry) => entry.tenantId === TENANT_ALPHA)).toBe(true);
    expect(betaHistory.every((entry) => entry.tenantId === TENANT_BETA)).toBe(true);

    expect(repository.getAveragePaymentValueCentavos(TENANT_ALPHA, '11222333000181')).toBe(160000);
    expect(repository.getAveragePaymentValueCentavos(TENANT_ALPHA, '22333444000181')).toBe(85000);
    expect(repository.getAveragePaymentValueCentavos(TENANT_BETA, '33444555000181')).toBe(450000);

    expect(repository.getAveragePaymentValueCentavos(TENANT_ALPHA, '33444555000181')).toBeNull();
    expect(repository.getAveragePaymentValueCentavos(TENANT_BETA, '11222333000181')).toBeNull();
    expect(repository.getAveragePaymentValueCentavos(TENANT_ALPHA, '00000000000000')).toBeNull();
  });

  it('isola boletos a pagar (ERP simulado) por empresa', () => {
    const alphaPayables = repository.listPayableBoletos(TENANT_ALPHA);
    const betaPayables = repository.listPayableBoletos(TENANT_BETA);

    expect(alphaPayables).toHaveLength(2);
    expect(betaPayables).toHaveLength(1);
    expect(alphaPayables.map((b) => b.linhaDigitavel)).toContain(seedLines.ALPHA_OPEN_LINE_1);
    expect(alphaPayables.map((b) => b.linhaDigitavel)).not.toContain(seedLines.BETA_OPEN_LINE_1);
    expect(betaPayables.map((b) => b.linhaDigitavel)).toContain(seedLines.BETA_OPEN_LINE_1);
  });

  it('isola a detecção de boleto já pago por empresa', () => {
    expect(repository.findPaidBoleto(TENANT_ALPHA, seedLines.ALPHA_PAID_LINE)?.paymentId).toBe(
      'pag-alpha-001',
    );
    expect(repository.findPaidBoleto(TENANT_ALPHA, seedLines.BETA_PAID_LINE)).toBeUndefined();
    expect(repository.findPaidBoleto(TENANT_BETA, seedLines.BETA_PAID_LINE)?.paymentId).toBe(
      'pag-beta-001',
    );
    expect(repository.findPaidBoleto(TENANT_BETA, seedLines.ALPHA_PAID_LINE)).toBeUndefined();
  });

  it('consulta cnpjQueRecebe pela linha digitável na base simulada', () => {
    expect(recipients.findCnpjQueRecebe(seedLines.ALPHA_OPEN_LINE_1)).toBe('11222333000181');
    expect(recipients.findCnpjQueRecebe(seedLines.ALPHA_OPEN_LINE_2)).toBe('22333444000181');
    expect(recipients.findCnpjQueRecebe(seedLines.BETA_OPEN_LINE_1)).toBe('33444555000181');
    expect(recipients.findCnpjQueRecebe('9'.repeat(47))).toBeNull();
    expect(recipients.listRecipients()).toHaveLength(5);
  });

  it('todas as linhas do seed são válidas e decodificam o vencimento esperado', () => {
    const expectedDates: Array<[string, string]> = [
      [seedLines.ALPHA_PAID_LINE, '2026-11-10'],
      [seedLines.ALPHA_OPEN_LINE_1, '2027-01-15'],
      [seedLines.ALPHA_OPEN_LINE_2, '2026-12-15'],
      [seedLines.BETA_PAID_LINE, '2026-10-20'],
      [seedLines.BETA_OPEN_LINE_1, '2027-02-28'],
    ];

    for (const [linha, expectedDate] of expectedDates) {
      const parsed = parseLinhaDigitavel(linha, { referenceDate: '2026-12-30' });
      expect(parsed.valid).toBe(true);
      expect(parsed.vencimento).toBe(expectedDate);
    }
  });
});
