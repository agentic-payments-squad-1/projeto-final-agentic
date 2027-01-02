import { describe, expect, it } from 'vitest';
import { AnalyzeBoletoRequestSchema } from '../src/schemas/analyze-boleto';
import { BASE_LINE, KNOWN_CNPJ } from './helpers/harness';

const validRequest = {
  source: 'ERP',
  linhaDigitavel: BASE_LINE,
  beneficiarioNome: 'Fornecedor Exemplo Ltda',
  beneficiarioCnpj: KNOWN_CNPJ,
  bancoCodigo: '341',
  valorCentavos: 100_000,
  vencimento: '2027-01-15',
  categoriaServico: 'servicos',
};

describe('AnalyzeBoletoRequestSchema', () => {
  it('aceita a requisição normalizada e normaliza CNPJ formatado', () => {
    const parsed = AnalyzeBoletoRequestSchema.parse({
      ...validRequest,
      beneficiarioCnpj: '12.345.678/0001-99',
    });

    expect(parsed.beneficiarioCnpj).toBe(KNOWN_CNPJ);
    expect(parsed.valorCentavos).toBe(100_000);
  });

  it('aceita os campos de conferência opcionais e categoria nula', () => {
    const { bancoCodigo: _banco, valorCentavos: _valor, vencimento: _venc, ...required } =
      validRequest;
    const parsed = AnalyzeBoletoRequestSchema.parse({
      ...required,
      categoriaServico: null,
    });
    expect(parsed.categoriaServico).toBeNull();
  });

  it.each([
    { name: 'valor fracionado', patch: { valorCentavos: 100.5 } },
    { name: 'valor em string', patch: { valorCentavos: '100000' } },
    { name: 'valor zero', patch: { valorCentavos: 0 } },
    { name: 'valor negativo', patch: { valorCentavos: -1 } },
    { name: 'valor não seguro', patch: { valorCentavos: Number.MAX_SAFE_INTEGER + 1 } },
    { name: 'CNPJ com menos de 14 dígitos', patch: { beneficiarioCnpj: '1234567800019' } },
    { name: 'CNPJ com letras', patch: { beneficiarioCnpj: '12.345.678/0001-9A' } },
    { name: 'banco fora do formato', patch: { bancoCodigo: '34' } },
    { name: 'banco não numérico', patch: { bancoCodigo: 'ABC' } },
    { name: 'vencimento em formato inválido', patch: { vencimento: '15/01/2027' } },
    { name: 'vencimento inexistente', patch: { vencimento: '2027-02-30' } },
    { name: 'source vazio', patch: { source: '   ' } },
    { name: 'linha digitável vazia', patch: { linhaDigitavel: '   ' } },
    { name: 'nome vazio', patch: { beneficiarioNome: '' } },
    { name: 'categoria vazia', patch: { categoriaServico: '' } },
  ])('rejeita $name', ({ patch }) => {
    const result = AnalyzeBoletoRequestSchema.safeParse({ ...validRequest, ...patch });
    expect(result.success).toBe(false);
  });

  it.each([
    { name: 'cnpjQueRecebe', patch: { cnpjQueRecebe: KNOWN_CNPJ } },
    {
      name: 'dossiê pronto',
      patch: { dossier: { cnpj: KNOWN_CNPJ, riskLevel: 'low' } },
    },
    { name: 'preço informado pelo usuário/LLM', patch: { precoCentavos: 1 } },
    { name: 'limite mensal informado pelo usuário/LLM', patch: { tetoMensalCentavos: 999999 } },
    { name: 'teto por consulta informado pelo usuário/LLM', patch: { tetoPorConsultaCentavos: 1 } },
    { name: 'campo desconhecido', patch: { extra: true } },
  ])('rejeita campo extra proibido: $name', ({ patch }) => {
    const result = AnalyzeBoletoRequestSchema.safeParse({ ...validRequest, ...patch });
    expect(result.success).toBe(false);
  });

  it('rejeita campos obrigatórios ausentes', () => {
    const { source: _source, ...withoutSource } = validRequest;
    const result = AnalyzeBoletoRequestSchema.safeParse(withoutSource);
    expect(result.success).toBe(false);
  });
});
