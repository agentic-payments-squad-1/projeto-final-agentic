import { describe, expect, it } from 'vitest';
import {
  analyzeBoleto,
  BUSINESS_RULES,
  DECISIONS,
  type PaidDossierResult,
  type PaidVerificationResult,
} from '../src/triage/index';
import {
  BASE_NOW,
  DAY_MS,
  KNOWN_CNPJ,
  OTHER_TENANT,
  TENANT,
  createHarness,
  createMatchedHarness,
  historyFor,
  makeBoleto,
  supplierFor,
} from './helpers/harness';

const lowRisk = (cnpj = KNOWN_CNPJ): PaidDossierResult => ({
  cnpj,
  riskLevel: 'low',
});

const highRisk = (cnpj = KNOWN_CNPJ): PaidDossierResult => ({
  cnpj,
  riskLevel: 'high',
});

describe('RF11 - cache de dossiê por CNPJ por 30 dias', () => {
  it('reaproveita dossiê 1 ms antes de completar 30 dias sem nova cobrança', async () => {
    const boleto = makeBoleto({ valorCentavos: 1_000_000 });
    const cachedAt = new Date(
      BASE_NOW.getTime() - (BUSINESS_RULES.dossierCacheTtlMs - 1),
    ).toISOString();
    const harness = createMatchedHarness(boleto, {
      now: BASE_NOW,
      cached: [
        {
          tenantId: TENANT,
          cnpj: KNOWN_CNPJ,
          dossier: lowRisk(),
          cachedAt,
        },
      ],
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await analyzeBoleto(TENANT, boleto, harness.deps);

    expect(result.decisao).toBe(DECISIONS.podePagar);
    expect(result.verificacaoPaga.necessaria).toBe(true);
    expect(result.verificacaoPaga.deveComprar).toBe(false);
    expect(result.verificacaoPaga.cache.consultado).toBe(true);
    expect(result.verificacaoPaga.cache.utilizado).toBe(true);
    expect(result.verificacaoPaga.dossie).toEqual({
      utilizado: true,
      origem: 'cache',
      risco: 'low',
    });
    expect(result.verificacaoPaga.motivoNaoComprar).toMatch(/cache por 30 dias/i);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
    expect(harness.state.cacheSetCalls).toHaveLength(0);
  });

  it('expira exatamente ao completar 30 dias e aciona nova verificação paga', async () => {
    const boleto = makeBoleto({ valorCentavos: 1_000_000 });
    const cachedAt = new Date(
      BASE_NOW.getTime() - BUSINESS_RULES.dossierCacheTtlMs,
    ).toISOString();
    const harness = createMatchedHarness(boleto, {
      now: BASE_NOW,
      cached: [
        {
          tenantId: TENANT,
          cnpj: KNOWN_CNPJ,
          dossier: lowRisk(),
          cachedAt,
        },
      ],
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await analyzeBoleto(TENANT, boleto, harness.deps);

    expect(result.decisao).toBe(DECISIONS.naoPagar);
    expect(result.verificacaoPaga.cache.consultado).toBe(true);
    expect(result.verificacaoPaga.cache.utilizado).toBe(false);
    expect(result.verificacaoPaga.cache.idadeDias).toBe(30);
    expect(result.verificacaoPaga.dossie).toEqual({
      utilizado: true,
      origem: 'consulta',
      risco: 'high',
    });
    expect(result.verificacaoPaga.custoCentavos).toBe(1500);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
    expect(harness.state.cacheSetCalls).toHaveLength(1);
  });

  it('grava o dossiê comprado no cache e reaproveita na análise seguinte', async () => {
    const boleto = makeBoleto({ valorCentavos: 1_000_000 });
    const harness = createMatchedHarness(boleto, {
      now: BASE_NOW,
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    const first = await analyzeBoleto(TENANT, boleto, harness.deps);
    expect(first.decisao).toBe(DECISIONS.podePagar);
    expect(first.verificacaoPaga.cache.utilizado).toBe(false);
    expect(first.verificacaoPaga.dossie.origem).toBe('consulta');
    expect(first.verificacaoPaga.custoCentavos).toBe(1500);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
    expect(harness.state.cacheSetCalls).toHaveLength(1);

    harness.clock.advance(10 * DAY_MS);

    const second = await analyzeBoleto(TENANT, boleto, harness.deps);
    expect(second.decisao).toBe(DECISIONS.podePagar);
    expect(second.verificacaoPaga.cache.utilizado).toBe(true);
    expect(second.verificacaoPaga.dossie.origem).toBe('cache');
    expect(second.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
    expect(harness.state.cacheSetCalls).toHaveLength(1);
  });

  it('cache de risco baixo em divergência evita nova cobrança', async () => {
    const boleto = makeBoleto({ bancoCodigo: '001' });
    const harness = createHarness({
      now: BASE_NOW,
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
      cached: [
        {
          tenantId: TENANT,
          cnpj: KNOWN_CNPJ,
          dossier: lowRisk(),
          cachedAt: new Date(BASE_NOW.getTime() - 5 * DAY_MS).toISOString(),
        },
      ],
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await analyzeBoleto(TENANT, boleto, harness.deps);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.motivo).toMatch(/sem risco alto no dossiê/i);
    expect(result.verificacaoPaga.cache.utilizado).toBe(true);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });

  it('não reaproveita dossiê em cache de outro tenant', async () => {
    const boleto = makeBoleto({ bancoCodigo: '001' });
    const harness = createHarness({
      now: BASE_NOW,
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [
        {
          tenantId: TENANT,
          supplier: supplierFor(boleto, { bancoCodigo: '341' }),
        },
        {
          tenantId: OTHER_TENANT,
          supplier: supplierFor(boleto, { bancoCodigo: '341' }),
        },
      ],
      histories: [
        {
          tenantId: TENANT,
          history: historyFor(boleto, { bancoCodigos: ['341'] }),
        },
        {
          tenantId: OTHER_TENANT,
          history: historyFor(boleto, { bancoCodigos: ['341'] }),
        },
      ],
      cached: [
        {
          tenantId: TENANT,
          cnpj: KNOWN_CNPJ,
          dossier: highRisk(),
          cachedAt: new Date(BASE_NOW.getTime() - DAY_MS).toISOString(),
        },
      ],
      paidVerification: { dossier: lowRisk(), costCentavos: 200 },
    });

    const resultA = await analyzeBoleto(TENANT, boleto, harness.deps);
    expect(resultA.decisao).toBe(DECISIONS.naoPagar);
    expect(resultA.verificacaoPaga.cache.utilizado).toBe(true);
    expect(resultA.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);

    const resultB = await analyzeBoleto(OTHER_TENANT, boleto, harness.deps);
    expect(resultB.decisao).toBe(DECISIONS.confirmarAntes);
    expect(resultB.verificacaoPaga.cache.utilizado).toBe(false);
    expect(resultB.verificacaoPaga.custoCentavos).toBe(200);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
    expect(harness.state.paidVerificationCalls[0]?.tenantId).toBe(OTHER_TENANT);
    expect(harness.state.cacheSetCalls).toHaveLength(1);
    expect(harness.state.cacheSetCalls[0]?.tenantId).toBe(OTHER_TENANT);
  });

  it('não usa cache nem compra verificação para CNPJ de destinatário inválido', async () => {
    const boleto = makeBoleto();
    const harness = createMatchedHarness(boleto, {
      now: BASE_NOW,
      recipients: { [boleto.linhaDigitavel]: '123' },
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    const result = await analyzeBoleto(TENANT, boleto, harness.deps);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.comparacao.cnpjQueRecebe).toBeNull();
    expect(result.verificacaoPaga.necessaria).toBe(false);
    expect(result.verificacaoPaga.cache.consultado).toBe(false);
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.cacheGetCalls).toHaveLength(0);
    expect(harness.state.cacheSetCalls).toHaveLength(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });

  it('grava no cache o tipo da consulta feita', async () => {
    const boleto = makeBoleto({ valorCentavos: 1_000_000 });
    const harness = createMatchedHarness(boleto, {
      now: BASE_NOW,
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    await analyzeBoleto(TENANT, boleto, harness.deps);

    expect(harness.state.cacheSetCalls).toHaveLength(1);
    expect(harness.state.cacheSetCalls[0]?.entry.queryType).toBe('full');
  });

  it('não reaproveita consulta básica em boleto de valor alto que exige dossiê completo', async () => {
    const boleto = makeBoleto({ valorCentavos: 1_000_000 });
    const harness = createMatchedHarness(boleto, {
      now: BASE_NOW,
      cached: [
        {
          tenantId: TENANT,
          cnpj: KNOWN_CNPJ,
          dossier: lowRisk(),
          cachedAt: new Date(BASE_NOW.getTime() - DAY_MS).toISOString(),
          queryType: 'basic',
        },
      ],
      paidVerification: { dossier: lowRisk(), costCentavos: 1500 },
    });

    const result = await analyzeBoleto(TENANT, boleto, harness.deps);

    expect(result.decisao).toBe(DECISIONS.podePagar);
    expect(result.verificacaoPaga.cache.consultado).toBe(true);
    expect(result.verificacaoPaga.cache.utilizado).toBe(false);
    expect(result.verificacaoPaga.dossie.origem).toBe('consulta');
    expect(result.verificacaoPaga.custoCentavos).toBe(1500);
    expect(harness.state.paidVerificationCalls).toHaveLength(1);
    expect(harness.state.paidVerificationCalls[0]?.queryType).toBe('full');
    expect(harness.state.cacheSetCalls).toHaveLength(1);
    expect(harness.state.cacheSetCalls[0]?.entry.queryType).toBe('full');
  });

  it('reaproveita consulta básica em boleto de valor normal', async () => {
    const boleto = makeBoleto();
    const harness = createHarness({
      now: BASE_NOW,
      recipients: { [boleto.linhaDigitavel]: KNOWN_CNPJ },
      suppliers: [],
      histories: [],
      cached: [
        {
          tenantId: TENANT,
          cnpj: KNOWN_CNPJ,
          dossier: lowRisk(),
          cachedAt: new Date(BASE_NOW.getTime() - DAY_MS).toISOString(),
          queryType: 'basic',
        },
      ],
      paidVerification: { dossier: highRisk(), costCentavos: 1500 },
    });

    const result = await analyzeBoleto(TENANT, boleto, harness.deps);

    expect(result.decisao).toBe(DECISIONS.confirmarAntes);
    expect(result.verificacaoPaga.cache.utilizado).toBe(true);
    expect(result.verificacaoPaga.dossie.origem).toBe('cache');
    expect(result.verificacaoPaga.custoCentavos).toBe(0);
    expect(harness.state.paidVerificationCalls).toHaveLength(0);
  });
});

describe('NF - compra única em andamento por empresa e CNPJ', () => {
  it('reaproveita uma compra em andamento para o mesmo tenant e CNPJ', async () => {
    const boleto = makeBoleto({ valorCentavos: 1_000_000 });
    let resolveVerify!: (result: PaidVerificationResult) => void;
    const pending = new Promise<PaidVerificationResult>((resolve) => {
      resolveVerify = resolve;
    });
    const harness = createMatchedHarness(boleto, {
      now: BASE_NOW,
      paidVerification: () => pending,
    });

    const analyses = Promise.all([
      analyzeBoleto(TENANT, boleto, harness.deps),
      analyzeBoleto(TENANT, boleto, harness.deps),
      analyzeBoleto(TENANT, boleto, harness.deps),
    ]);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(harness.state.paidVerificationCalls).toHaveLength(1);

    resolveVerify({ dossier: lowRisk(), costCentavos: 1500 });
    const results = await analyses;

    expect(harness.state.paidVerificationCalls).toHaveLength(1);
    expect(harness.state.cacheSetCalls).toHaveLength(1);
    expect(results.map((result) => result.decisao)).toEqual([
      DECISIONS.podePagar,
      DECISIONS.podePagar,
      DECISIONS.podePagar,
    ]);
    expect(
      results.reduce((total, result) => total + result.verificacaoPaga.custoCentavos, 0),
    ).toBe(1500);
  });
});
