import { buildLinhaDigitavel } from '../parser/febraban';
import type {
  PaidBoletoRecord,
  PayableBoleto,
  PaymentHistoryEntry,
  RecipientLookupEntry,
  Supplier,
} from '../ports/buyer-repository';
import type { BuyerSeedData } from '../repositories/in-memory-buyer-repository';

export const TENANT_ALPHA = 'empresa-alpha';
export const TENANT_BETA = 'empresa-beta';

const ALPHA_SUPPLIER_1_CNPJ = '11222333000181';
const ALPHA_SUPPLIER_2_CNPJ = '22333444000181';
const BETA_SUPPLIER_1_CNPJ = '33444555000181';

function campoLivre(prefix: number, sequence: number): string {
  return `${prefix}${String(sequence).padStart(24, '0')}`;
}

function line(
  bancoCodigo: string,
  campoLivreValue: string,
  fatorVencimento: number,
  valorCentavos: number,
): string {
  return buildLinhaDigitavel({
    bancoCodigo,
    campoLivre: campoLivreValue,
    fatorVencimento,
    valorCentavos,
  });
}

const ALPHA_PAID_LINE = line('001', campoLivre(1, 1), 1626, 160000);
const ALPHA_OPEN_LINE_1 = line('001', campoLivre(2, 1), 1692, 160000);
const ALPHA_OPEN_LINE_2 = line('237', campoLivre(2, 2), 1661, 85000);
const BETA_PAID_LINE = line('237', campoLivre(3, 1), 1605, 450000);
const BETA_OPEN_LINE_1 = line('341', campoLivre(3, 2), 1736, 300000);

const ALPHA_HISTORY_LINES = [
  line('001', campoLivre(9, 1), 1500, 150000),
  line('001', campoLivre(9, 2), 1530, 160000),
  line('001', campoLivre(9, 3), 1560, 170000),
];

const ALPHA_SUPPLIER_2_HISTORY_LINES = [
  line('237', campoLivre(8, 1), 1480, 80000),
  line('237', campoLivre(8, 2), 1510, 90000),
];

const BETA_HISTORY_LINES = [
  line('237', campoLivre(7, 1), 1470, 400000),
  line('237', campoLivre(7, 2), 1500, 500000),
];

/**
 * Seed fictício (RNF09) com dois tenants para provar isolamento (RNF02).
 * Todos os valores/CNPJs são fictícios e não há acesso a AWS/rede.
 */
export function createSeedData(): BuyerSeedData {
  const suppliers: Supplier[] = [
    {
      tenantId: TENANT_ALPHA,
      nome: 'Distribuidora Alfa Ltda',
      cnpj: ALPHA_SUPPLIER_1_CNPJ,
      bancoCodigo: '001',
    },
    {
      tenantId: TENANT_ALPHA,
      nome: 'Serviços Beta Ltda',
      cnpj: ALPHA_SUPPLIER_2_CNPJ,
      bancoCodigo: '237',
    },
    {
      tenantId: TENANT_BETA,
      nome: 'Construtora Gama Ltda',
      cnpj: BETA_SUPPLIER_1_CNPJ,
      bancoCodigo: '237',
    },
  ];

  const paymentHistory: PaymentHistoryEntry[] = [
    ...ALPHA_HISTORY_LINES.map((linhaDigitavel, index) => ({
      tenantId: TENANT_ALPHA,
      paymentId: `pag-alpha-00${index + 1}`,
      supplierCnpj: ALPHA_SUPPLIER_1_CNPJ,
      linhaDigitavel,
      valorCentavos: [150000, 160000, 170000][index],
      paidAt: ['2026-08-10T12:00:00.000Z', '2026-09-10T12:00:00.000Z', '2026-10-10T12:00:00.000Z'][
        index
      ],
    })),
    ...ALPHA_SUPPLIER_2_HISTORY_LINES.map((linhaDigitavel, index) => ({
      tenantId: TENANT_ALPHA,
      paymentId: `pag-alpha-10${index + 1}`,
      supplierCnpj: ALPHA_SUPPLIER_2_CNPJ,
      linhaDigitavel,
      valorCentavos: [80000, 90000][index],
      paidAt: ['2026-09-20T12:00:00.000Z', '2026-10-20T12:00:00.000Z'][index],
    })),
    ...BETA_HISTORY_LINES.map((linhaDigitavel, index) => ({
      tenantId: TENANT_BETA,
      paymentId: `pag-beta-00${index + 1}`,
      supplierCnpj: BETA_SUPPLIER_1_CNPJ,
      linhaDigitavel,
      valorCentavos: [400000, 500000][index],
      paidAt: ['2026-09-05T12:00:00.000Z', '2026-10-05T12:00:00.000Z'][index],
    })),
  ];

  const payableBoletos: PayableBoleto[] = [
    {
      tenantId: TENANT_ALPHA,
      linhaDigitavel: ALPHA_OPEN_LINE_1,
      supplierCnpj: ALPHA_SUPPLIER_1_CNPJ,
      beneficiarioNome: 'Distribuidora Alfa Ltda',
      valorCentavos: 160000,
      vencimento: '2027-01-15',
      categoriaServico: 'insumos',
    },
    {
      tenantId: TENANT_ALPHA,
      linhaDigitavel: ALPHA_OPEN_LINE_2,
      supplierCnpj: ALPHA_SUPPLIER_2_CNPJ,
      beneficiarioNome: 'Serviços Beta Ltda',
      valorCentavos: 85000,
      vencimento: '2026-12-15',
      categoriaServico: 'servicos',
    },
    {
      tenantId: TENANT_BETA,
      linhaDigitavel: BETA_OPEN_LINE_1,
      supplierCnpj: BETA_SUPPLIER_1_CNPJ,
      beneficiarioNome: 'Construtora Gama Ltda',
      valorCentavos: 300000,
      vencimento: '2027-02-28',
      categoriaServico: 'obras',
    },
  ];

  const paidBoletos: PaidBoletoRecord[] = [
    {
      tenantId: TENANT_ALPHA,
      linhaDigitavel: ALPHA_PAID_LINE,
      paymentId: 'pag-alpha-001',
      paidAt: '2026-11-10T15:30:00.000Z',
      valorCentavos: 160000,
    },
    {
      tenantId: TENANT_BETA,
      linhaDigitavel: BETA_PAID_LINE,
      paymentId: 'pag-beta-001',
      paidAt: '2026-10-20T09:15:00.000Z',
      valorCentavos: 450000,
    },
  ];

  const recipients: RecipientLookupEntry[] = [
    { linhaDigitavel: ALPHA_PAID_LINE, cnpjQueRecebe: ALPHA_SUPPLIER_1_CNPJ },
    { linhaDigitavel: ALPHA_OPEN_LINE_1, cnpjQueRecebe: ALPHA_SUPPLIER_1_CNPJ },
    { linhaDigitavel: ALPHA_OPEN_LINE_2, cnpjQueRecebe: ALPHA_SUPPLIER_2_CNPJ },
    { linhaDigitavel: BETA_PAID_LINE, cnpjQueRecebe: BETA_SUPPLIER_1_CNPJ },
    { linhaDigitavel: BETA_OPEN_LINE_1, cnpjQueRecebe: BETA_SUPPLIER_1_CNPJ },
  ];

  return { suppliers, paymentHistory, payableBoletos, paidBoletos, recipients };
}

export const seedLines = {
  ALPHA_PAID_LINE,
  ALPHA_OPEN_LINE_1,
  ALPHA_OPEN_LINE_2,
  BETA_PAID_LINE,
  BETA_OPEN_LINE_1,
};
