import { describe, expect, it } from 'vitest';
import {
  analyzeBoleto,
  BUSINESS_RULES,
  DECISIONS,
  triageBoleto,
  type NormalizedBoleto,
  type PaidDossierResult,
  type TriageDecision,
  type TriageResult,
} from '../src/triage/index';
import {
  KNOWN_CNPJ,
  OTHER_CNPJ,
  OTHER_TENANT,
  TENANT,
  createHarness,
  createMatchedHarness,
  historyFor,
  makeBoleto,
  supplierFor,
  type Harness,
  type HarnessOptions,
} from './helpers/harness';

const lowRisk = (cnpj = KNOWN_CNPJ): PaidDossierResult => ({
  cnpj,
  riskLevel: 'low',
});

const highRisk = (cnpj = KNOWN_CNPJ): PaidDossierResult => ({
  cnpj,
  riskLevel: 'high',
});

const run = (
  boleto: ReturnType<typeof makeBoleto>,
  harness: Harness,
  tenantId = TENANT,
): Promise<TriageResult> => analyzeBoleto(tenantId, boleto, harness.deps);

describe('§6 tabela de resultado', () => {
  it('linha digitável inválida -> Não pagar sem compra', async () => {
    const boleto = makeBoleto();
    const harness = createMatchedHarness(boleto, {
      lineValidator: () => false,
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.naoPagar);
    expect(result.motivo).toMatch(/linha digitável inválida/i);
    expect(result.verificacaoPaga.necessaria).toBe(false);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidLookupCalls).toHaveLength(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });

  it('boleto já pago -> Não pagar sem compra', async () => {
    const boleto = makeBoleto();
    const harness = createMatchedHarness(boleto, {
      paidLines: [{ tenantId: TENANT, linhaDigitavel: boleto.linhaDigitavel }],
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.naoPagar);
    expect(result.motivo).toMatch(/já foi pago/i);
    expect(result.verificacaoPaga.necessaria).toBe(false);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });

  it('não foi possível saber quem recebe -> Confirmar antes sem compra', async () => {
    const boleto = makeBoleto();
    const harness = createMatchedHarness(boleto, {
      recipients: { [boleto.linhaDigitavel]: null },
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.motivo).toMatch(/não foi possível saber quem recebe/i);
    expect(result.comparacao.cnpjQueRecebe).toBeNull();
    expect(result.comparacao.cnpjConfere).toBeNull();
    expect(result.verificacaoPaga.necessaria).toBe(false);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });

  it('CNPJ impresso diferente do CNPJ de quem recebe -> Não pagar sem compra', async () => {
    const boleto = makeBoleto();
    const harness = createMatchedHarness(boleto, {
      recipients: { [boleto.linhaDigitavel]: OTHER_CNPJ },
      paidVerification: { dossier: lowRisk(OTHER_CNPJ), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.naoPagar);
    expect(result.motivo).toMatch(/CNPJ impresso.*diferente/i);
    expect(result.comparacao.cnpjQueRecebe).toBe(OTHER_CNPJ);
    expect(result.comparacao.cnpjConfere).toBe(false);
    expect(result.verificacaoPaga.necessaria).toBe(false);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });

  it('tudo bate e o valor não é alto -> Pode pagar com custo zero', async () => {
    const boleto = makeBoleto();
    const harness = createMatchedHarness(boleto, {
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.podePagar);
    expect(result.motivo).toMatch(/Todos os dados conferem/i);
    expect(result.verificacaoPaga.necessaria).toBe(false);
    expect(result.verificacaoPaga.cache.consultado).toBe(false);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(result.comparacao.fornecedor.conhecido).toBe(true);
    expect(result.comparacao.banco.confere).toBe(true);
    expect(result.comparacao.valor.dentroDoLimite).toBe(true);
    expect(result.comparacao.valor.valorAlto).toBe(false);
    expect(result.comparacao.cobrancaEsperada.confere).toBe(true);
    expect(result.comparacao.divergencias).toHaveLength(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });

  it('tudo bate, valor alto e dossiê de risco baixo -> Pode pagar', async () => {
    const boleto = makeBoleto({ valorCentavos: 1_000_000 });
    const harness = createMatchedHarness(boleto, {
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.podePagar);
    expect(result.motivo).toMatch(/valor é alto e o dossiê indica risco baixo/i);
    expect(result.verificacaoPaga.necessaria).toBe(true);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(result.verificacaoPaga.contexto.valorAlto).toBe(true);
    expect(result.verificacaoPaga.dossie).toEqual({
      utilizado: true,
      origem: 'consulta',
      risco: 'low',
    });
    expect(result.verificacaoPaga.custoCentavos).toBe(1500);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
    expect(harness.state.paidVerificationCalls[0]?.queryType).toBe('full');
    expect(harness.state.cacheSetCalls).toHaveLength(1);
  });

  it('há divergência e o dossiê não indica risco alto -> Confirmar antes', async () => {
    const boleto = makeBoleto({ bancoCodigo: '001' });
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [
        {
          tenantId: TENANT,
          supplier: supplierFor(boleto, { bancoCodigo: '341' }),
        },
      ],
      histories: [
        {
          tenantId: TENANT,
          history: historyFor(boleto, { bancoCodigos: ['341'] }),
        },
      ],
      paidVerification: { dossier: lowRisk(), costCentavos: 200 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.motivo).toMatch(/divergência.*sem risco alto no dossiê/i);
    expect(result.verificacaoPaga.necessaria).toBe(true);
    expect(result.verificacaoPaga.contexto.divergente).toBe(true);
    expect(result.verificacaoPaga.dossie.risco).toBe('low');
    expect(result.verificacaoPaga.custoCentavos).toBe(200);
    expect(result.comparacao.divergencias.map((item) => item.campo)).toContain('banco');
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
  });

  it('fornecedor desconhecido com dossiê de risco baixo -> Confirmar antes', async () => {
    const boleto = makeBoleto();
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [],
      histories: [],
      paidVerification: { dossier: lowRisk(), costCentavos: 200 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.motivo).toMatch(/fornecedor desconhecido, sem risco alto no dossiê/i);
    expect(result.verificacaoPaga.contexto.fornecedorDesconhecido).toBe(true);
    expect(result.verificacaoPaga.contexto.divergente).toBe(false);
    expect(result.verificacaoPaga.dossie.risco).toBe('low');
    expect(result.verificacaoPaga.custoCentavos).toBe(200);
    expect(result.comparacao.fornecedor.conhecido).toBe(false);
    expect(result.comparacao.divergencias[0]?.campo).toBe('fornecedor');
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
    expect(harness.state.paidVerificationCalls[0]?.queryType).toBe('basic');
  });

  it('o dossiê indica risco alto -> Não pagar', async () => {
    const boleto = makeBoleto({ bancoCodigo: '001' });
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [
        {
          tenantId: TENANT,
          supplier: supplierFor(boleto, { bancoCodigo: '341' }),
        },
      ],
      histories: [
        {
          tenantId: TENANT,
          history: historyFor(boleto, { bancoCodigos: ['341'] }),
        },
      ],
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.naoPagar);
    expect(result.motivo).toMatch(/risco alto/i);
    expect(result.verificacaoPaga.dossie.risco).toBe('high');
    expect(result.verificacaoPaga.custoCentavos).toBe(1500);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
  });

  it('o dossiê indica risco alto com valor alto e dados conferidos -> Não pagar', async () => {
    const boleto = makeBoleto({ valorCentavos: 1_000_000 });
    const harness = createMatchedHarness(boleto, {
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.naoPagar);
    expect(result.motivo).toMatch(/risco alto/i);
    expect(result.verificacaoPaga.dossie.risco).toBe('high');
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
  });

  it('verificação necessária e não comprada -> Confirmar antes', async () => {
    const boleto = makeBoleto();
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [],
      histories: [],
    });

    const result = await triageBoleto(TENANT, boleto, harness.deps);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.motivo).toMatch(/verificação paga era necessária e não foi comprada/i);
    expect(result.verificacaoPaga.necessaria).toBe(true);
    expect(result.verificacaoPaga.deveComprar).toBe(true);
    expect(result.verificacaoPaga.dossie.utilizado).toBe(false);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
  });

  it('verificação paga indisponível no serviço -> Confirmar antes sem custo', async () => {
    const boleto = makeBoleto();
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [],
      histories: [],
      paidVerification: null,
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.verificacaoPaga.necessaria).toBe(true);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(result.verificacaoPaga.motivoNaoComprar).toMatch(/não foi possível obter a verificação paga/i);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
  });

  it('falha na verificação paga -> Confirmar antes sem custo', async () => {
    const boleto = makeBoleto();
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [],
      histories: [],
      paidVerification: () => {
        throw new Error('falha simulada');
      },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
  });

  it('dossiê pago de outro CNPJ é ignorado', async () => {
    const boleto = makeBoleto({ valorCentavos: 1_000_000 });
    const harness = createMatchedHarness(boleto, {
      paidVerification: { dossier: lowRisk(OTHER_CNPJ), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.verificacaoPaga.dossie.utilizado).toBe(false);
    expect(result.verificacaoPaga.motivoNaoComprar).toMatch(/dossiê incompatível/i);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.cacheSetCalls).toHaveLength(0);
  });

  it.each([
    { nome: 'valor zero', valorCentavos: 0 },
    { nome: 'R$ 9.999,99', valorCentavos: 999_999 },
  ])(
    'fornecedor conhecido sem histórico nem cobrança prevista ($nome) -> Confirmar antes sem compra',
    async ({ valorCentavos }) => {
      const boleto = makeBoleto({ valorCentavos });
      const harness = createHarness({
        recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
        suppliers: [
          {
            tenantId: TENANT,
            supplier: supplierFor(boleto, { expectedBilling: null }),
          },
        ],
        histories: [],
        paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
      });

      const result = await run(boleto, harness);

      expect(result.decisao).toBe(DECISIONS.confirmarAntes);
      expect(result.motivo).toMatch(/comparar o valor/i);
      expect(result.comparacao.valor.mediaCentavos).toBeNull();
      expect(result.comparacao.cobrancaEsperada.esperadas).toHaveLength(0);
      expect(result.verificacaoPaga.necessaria).toBe(false);
      expect(result.verificacaoPaga.deveComprar).toBe(false);
      expect(result.verificacaoPaga.custoCentavos).toBe(0);
      expect(harness.state.paidVerificationCalls).toHaveLength(0);
    },
  );

  it('valor alto sem histórico nem cobrança prevista -> Confirmar antes mesmo com dossiê de risco baixo', async () => {
    const boleto = makeBoleto({ valorCentavos: 1_000_000 });
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [
        {
          tenantId: TENANT,
          supplier: supplierFor(boleto, { expectedBilling: null }),
        },
      ],
      histories: [
        {
          tenantId: TENANT,
          history: historyFor(boleto, { averageAmountCentavos: null, expectedBillings: [] }),
        },
      ],
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.motivo).toMatch(/comparar o valor/i);
    expect(result.verificacaoPaga.necessaria).toBe(true);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(result.verificacaoPaga.custoCentavos).toBe(1500);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
    expect(harness.state.paidVerificationCalls[0]?.queryType).toBe('full');
  });
});

describe('RN01 - variação de valor sobre a média', () => {
  it.each([
    { valorCentavos: 85_000, dentroDoLimite: true, variacaoPercentual: 15 },
    { valorCentavos: 84_990, dentroDoLimite: false, variacaoPercentual: 15.01 },
    { valorCentavos: 115_000, dentroDoLimite: true, variacaoPercentual: 15 },
    { valorCentavos: 115_010, dentroDoLimite: false, variacaoPercentual: 15.01 },
  ])(
    'valor $valorCentavos contra média 100000: dentro do limite = $dentroDoLimite',
    async ({ valorCentavos, dentroDoLimite, variacaoPercentual }) => {
      const boleto = makeBoleto({ valorCentavos });
      const harness = createHarness({
        recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
        suppliers: [
          {
            tenantId: TENANT,
            supplier: supplierFor(boleto, { expectedBilling: null }),
          },
        ],
        histories: [
          {
            tenantId: TENANT,
            history: historyFor(boleto, {
              averageAmountCentavos: 100_000,
              expectedBillings: [],
            }),
          },
        ],
        paidVerification: { dossier: lowRisk(), costCentavos: 200 },
      });

      const result = await run(boleto, harness);

      expect(result.comparacao.valor.mediaCentavos).toBe(100_000);
      expect(result.comparacao.valor.dentroDoLimite).toBe(dentroDoLimite);
      expect(result.comparacao.valor.variacaoPercentual).toBe(variacaoPercentual);
      expect(result.comparacao.valor.limitePercentual).toBe(
        BUSINESS_RULES.maxValueVariationPercent,
      );

      if (dentroDoLimite) {
        expect(result.decisao).toBe(DECISIONS.podePagar);
        expect(result.verificacaoPaga.necessaria).toBe(false);
        expect(harness.state.paidVerificationCalls).toHaveLength(0);
      } else {
        expect(result.decisao).toBe(DECISIONS.confirmarAntes);
        expect(result.verificacaoPaga.necessaria).toBe(true);
        expect(result.comparacao.divergencias.map((item) => item.campo)).toContain('valor');
        expect(harness.state.paidVerificationCalls).toHaveLength(1);
      }
    },
  );
});

describe('RN02 - valor alto', () => {
  it('valor exatamente R$ 10.000 exige verificação mesmo com tudo conferindo', async () => {
    const boleto = makeBoleto({
      valorCentavos: BUSINESS_RULES.highValueThresholdCentavos,
    });
    const harness = createMatchedHarness(boleto, {
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.verificacaoPaga.contexto.valorAlto).toBe(true);
    expect(result.verificacaoPaga.necessaria).toBe(true);
    expect(result.decisao).toBe(DECISIONS.podePagar);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
  });

  it('valor abaixo de R$ 10.000 com tudo conferindo não exige verificação', async () => {
    const boleto = makeBoleto({
      valorCentavos: BUSINESS_RULES.highValueThresholdCentavos - 1,
    });
    const harness = createMatchedHarness(boleto, {
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.verificacaoPaga.contexto.valorAlto).toBe(false);
    expect(result.verificacaoPaga.necessaria).toBe(false);
    expect(result.decisao).toBe(DECISIONS.podePagar);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });
});

describe('RN03 - valor mínimo para comprar verificação', () => {
  it('não compra abaixo de R$ 140 e permanece Confirmar antes', async () => {
    const boleto = makeBoleto({
      valorCentavos: BUSINESS_RULES.minValueForPaidVerificationCentavos - 1,
    });
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [],
      histories: [],
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.verificacaoPaga.necessaria).toBe(true);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(result.verificacaoPaga.motivoNaoComprar).toMatch(/R\$ 140/);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });

  it('não compra um boleto de R$ 100 (o limiar é R$ 140, não R$ 100)', async () => {
    const boleto = makeBoleto({ valorCentavos: 10_000 });
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [],
      histories: [],
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });

  it('compra a partir de R$ 140 e aplica o resultado do dossiê', async () => {
    const boleto = makeBoleto({
      valorCentavos: BUSINESS_RULES.minValueForPaidVerificationCentavos,
    });
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [],
      histories: [],
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.naoPagar);
    expect(result.motivo).toMatch(/risco alto/i);
    expect(result.verificacaoPaga.necessaria).toBe(true);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(result.verificacaoPaga.custoCentavos).toBe(1500);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
  });
});

describe('RF12 - não comprar quando a resposta já está definida', () => {
  const terminalScenarios: Array<{
    name: string;
    setup: (boleto: NormalizedBoleto) => HarnessOptions;
    expectedDecision: TriageDecision;
  }> = [
    {
      name: 'CNPJ divergente',
      setup: (boleto) => ({
        recipients: { [boleto.linhaDigitavel]: OTHER_CNPJ },
      }),
      expectedDecision: DECISIONS.naoPagar,
    },
    {
      name: 'destinatário desconhecido',
      setup: (boleto) => ({
        recipients: { [boleto.linhaDigitavel]: null },
      }),
      expectedDecision: DECISIONS.confirmarAntes,
    },
    {
      name: 'boleto já pago',
      setup: (boleto) => ({
        paidLines: [{ tenantId: TENANT, linhaDigitavel: boleto.linhaDigitavel }],
      }),
      expectedDecision: DECISIONS.naoPagar,
    },
    {
      name: 'linha inválida',
      setup: () => ({ lineValidator: () => false }),
      expectedDecision: DECISIONS.naoPagar,
    },
  ];

  it.each(terminalScenarios)(
    'não aciona verificação paga para $name',
    async ({ setup, expectedDecision }) => {
      const boleto = makeBoleto();
      const harness = createMatchedHarness(boleto, {
        ...setup(boleto),
        paidVerification: { dossier: highRisk(), costCentavos: 1500 },
      });

      const result = await run(boleto, harness);

      expect(result.decisao).toBe(expectedDecision);
      expect(result.verificacaoPaga.custoCentavos).toBe(0);
      expect(harness.state.paidVerificationCalls).toHaveLength(0);
    },
  );

  it('não aciona verificação paga quando tudo confere e o valor não é alto', async () => {
    const boleto = makeBoleto();
    const harness = createMatchedHarness(boleto, {
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.podePagar);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(result.verificacaoPaga.cache.consultado).toBe(false);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });
});

describe('RF14 - resultado explicável', () => {
  it('mostra motivo e comparação completa entre boleto e cadastro/histórico', async () => {
    const boleto = makeBoleto({
      bancoCodigo: '001',
      valorCentavos: 200_000,
      categoriaServico: 'outro',
    });
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [
        {
          tenantId: TENANT,
          supplier: supplierFor(boleto, {
            bancoCodigo: '341',
            expectedBilling: {
              valorCentavos: 100_000,
              categoriaServico: 'servicos',
              vencimento: boleto.vencimento,
            },
          }),
        },
      ],
      histories: [
        {
          tenantId: TENANT,
          history: historyFor(boleto, {
            averageAmountCentavos: 100_000,
            bancoCodigos: ['341'],
            expectedBillings: [
              {
                valorCentavos: 100_000,
                categoriaServico: 'servicos',
                vencimento: boleto.vencimento,
              },
            ],
          }),
        },
      ],
      paidVerification: { dossier: lowRisk(), costCentavos: 200 },
    });

    const result = await run(boleto, harness);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.motivo.length).toBeGreaterThan(0);
    expect(result.comparacao).toMatchObject({
      cnpjImpresso: KNOWN_CNPJ,
      cnpjQueRecebe: KNOWN_CNPJ,
      cnpjConfere: true,
      fornecedor: {
        conhecido: true,
        nome: boleto.beneficiarioNome,
      },
      banco: {
        informado: '001',
        esperados: ['341'],
        confere: false,
      },
      valor: {
        informadoCentavos: 200_000,
        mediaCentavos: 100_000,
        variacaoPercentual: 100,
        limitePercentual: 15,
        dentroDoLimite: false,
        valorAlto: false,
      },
      cobrancaEsperada: {
        confere: false,
      },
    });
    expect(result.comparacao.cobrancaEsperada.esperadas).toHaveLength(1);
    expect(result.comparacao.divergencias.map((item) => item.campo)).toEqual([
      'banco',
      'valor',
      'cobrancaEsperada',
    ]);
    for (const divergence of result.comparacao.divergencias) {
      expect(divergence.descricao.length).toBeGreaterThan(0);
    }
    expect(result.verificacaoPaga.motivo.length).toBeGreaterThan(0);
    expect(result.verificacaoPaga.contexto).toEqual({
      fornecedorDesconhecido: false,
      divergente: true,
      valorAlto: false,
    });
  });
});

describe('isolamento por tenant', () => {
  it('não reaproveita cadastro/histórico de outro tenant', async () => {
    const boleto = makeBoleto();
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [{ tenantId: TENANT, supplier: supplierFor(boleto) }],
      histories: [{ tenantId: TENANT, history: historyFor(boleto) }],
      paidVerification: { dossier: lowRisk(), costCentavos: 200 },
    });

    const resultA = await run(boleto, harness, TENANT);
    expect(resultA.decisao).toBe(DECISIONS.podePagar);
    expect(resultA.comparacao.fornecedor.conhecido).toBe(true);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);

    const resultB = await run(boleto, harness, OTHER_TENANT);
    expect(resultB.decisao).toBe(DECISIONS.confirmarAntes);
    expect(resultB.comparacao.fornecedor.conhecido).toBe(false);
    expect(resultB.verificacaoPaga.contexto.fornecedorDesconhecido).toBe(true);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
    expect(harness.state.paidVerificationCalls[0]?.tenantId).toBe(OTHER_TENANT);
  });

  it('não considera boleto pago de outro tenant', async () => {
    const boleto = makeBoleto();
    const harness = createHarness({
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      paidLines: [{ tenantId: TENANT, linhaDigitavel: boleto.linhaDigitavel }],
      suppliers: [
        { tenantId: TENANT, supplier: supplierFor(boleto) },
        { tenantId: OTHER_TENANT, supplier: supplierFor(boleto) },
      ],
      histories: [
        { tenantId: TENANT, history: historyFor(boleto) },
        { tenantId: OTHER_TENANT, history: historyFor(boleto) },
      ],
    });

    const resultA = await run(boleto, harness, TENANT);
    expect(resultA.decisao).toBe(DECISIONS.naoPagar);

    const resultB = await run(boleto, harness, OTHER_TENANT);
    expect(resultB.decisao).toBe(DECISIONS.podePagar);
  });
});
