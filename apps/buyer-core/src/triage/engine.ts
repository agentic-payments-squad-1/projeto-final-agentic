import {
  BUSINESS_RULES,
  DECISIONS,
  type CachedDossier,
  type Comparison,
  type Divergence,
  type DossierQueryType,
  type ExpectedBilling,
  type NormalizedBoleto,
  type PaidDossierResult,
  type SupplierHistory,
  type SupplierRecord,
  type TriageOptions,
  type TriageResult,
  type VerificationInfo,
} from './types';
import type { TriageDependencies } from './ports';

const DAY_MS = 24 * 60 * 60 * 1000;

export const normalizeCnpj = (value: string): string => value.replace(/\D/g, '');

const normalizeBankCode = (value: string): string => value.trim();

const normalizeCategory = (value: string): string => value.trim().toLowerCase();

const roundTwo = (value: number): number => Math.round(value * 100) / 100;

const isValidCnpj = (value: string): boolean => /^\d{14}$/.test(value);

export const dossierQueryTypeFor = (valorAlto: boolean): DossierQueryType =>
  valorAlto ? 'full' : 'basic';

const cachedDossierSatisfies = (
  entry: CachedDossier,
  required: DossierQueryType,
): boolean => entry.queryType === 'full' || entry.queryType === required;

const buildBaseComparison = (boleto: NormalizedBoleto): Comparison => ({
  cnpjImpresso: normalizeCnpj(boleto.beneficiarioCnpj),
  cnpjQueRecebe: null,
  cnpjConfere: null,
  fornecedor: {
    conhecido: false,
    nome: null,
  },
  banco: {
    informado: normalizeBankCode(boleto.bancoCodigo),
    esperados: [],
    confere: null,
  },
  valor: {
    informadoCentavos: boleto.valorCentavos,
    mediaCentavos: null,
    variacaoPercentual: null,
    limitePercentual: BUSINESS_RULES.maxValueVariationPercent,
    dentroDoLimite: null,
    valorAlto: boleto.valorCentavos >= BUSINESS_RULES.highValueThresholdCentavos,
  },
  cobrancaEsperada: {
    esperadas: [],
    confere: null,
  },
  divergencias: [],
});

const buildBaseVerification = (boleto: NormalizedBoleto): VerificationInfo => ({
  necessaria: false,
  deveComprar: false,
  motivo: '',
  motivoNaoComprar: null,
  contexto: {
    fornecedorDesconhecido: false,
    divergente: false,
    valorAlto: boleto.valorCentavos >= BUSINESS_RULES.highValueThresholdCentavos,
  },
  cache: {
    consultado: false,
    utilizado: false,
    idadeDias: null,
  },
  dossie: {
    utilizado: false,
    origem: null,
    risco: null,
  },
  custoCentavos: 0,
});

const billingMatches = (expected: ExpectedBilling, boleto: NormalizedBoleto): boolean => {
  if (expected.valorCentavos !== boleto.valorCentavos) {
    return false;
  }
  if (
    expected.categoriaServico !== undefined &&
    boleto.categoriaServico.trim() !== '' &&
    normalizeCategory(expected.categoriaServico) !== normalizeCategory(boleto.categoriaServico)
  ) {
    return false;
  }
  if (
    expected.vencimento !== undefined &&
    boleto.vencimento.trim() !== '' &&
    expected.vencimento !== boleto.vencimento
  ) {
    return false;
  }
  return true;
};

const evaluateCache = (
  entry: CachedDossier | null,
  now: Date,
): { valid: boolean; idadeDias: number | null } => {
  if (!entry) {
    return { valid: false, idadeDias: null };
  }
  const cachedAtMs = Date.parse(entry.cachedAt);
  if (Number.isNaN(cachedAtMs)) {
    return { valid: false, idadeDias: null };
  }
  const ageMs = now.getTime() - cachedAtMs;
  if (ageMs < 0) {
    return { valid: false, idadeDias: null };
  }
  return {
    valid: ageMs < BUSINESS_RULES.dossierCacheTtlMs,
    idadeDias: Math.floor((ageMs / DAY_MS) * 100) / 100,
  };
};

const describeVerificationNeed = (context: {
  fornecedorDesconhecido: boolean;
  divergences: Divergence[];
  valorAlto: boolean;
}): string => {
  const reasons: string[] = [];
  if (context.fornecedorDesconhecido) {
    reasons.push('fornecedor desconhecido');
  }
  for (const divergence of context.divergences) {
    if (divergence.campo === 'fornecedor') {
      continue;
    }
    if (divergence.campo === 'banco') {
      reasons.push('banco divergente');
    } else if (divergence.campo === 'valor') {
      reasons.push(`valor divergente (limite de ${BUSINESS_RULES.maxValueVariationPercent}%)`);
    } else if (divergence.campo === 'cobrancaEsperada') {
      reasons.push('cobrança esperada divergente');
    }
  }
  if (context.valorAlto) {
    reasons.push('valor alto (a partir de R$ 10.000)');
  }
  return `verificação paga necessária: ${reasons.join(', ')}`;
};

export const triageBoleto = async (
  tenantId: string,
  boleto: NormalizedBoleto,
  deps: TriageDependencies,
  options: TriageOptions = {},
): Promise<TriageResult> => {
  const comparison = buildBaseComparison(boleto);
  const verification = buildBaseVerification(boleto);

  const finish = (decisao: TriageResult['decisao'], motivo: string): TriageResult => ({
    decisao,
    motivo,
    comparacao: comparison,
    verificacaoPaga: verification,
  });

  if (!deps.lineValidator.isValid(boleto.linhaDigitavel)) {
    verification.motivo = 'linha digitável inválida';
    verification.motivoNaoComprar = 'resultado definido pela conferência gratuita (linha inválida)';
    return finish(DECISIONS.naoPagar, 'Linha digitável inválida');
  }

  const alreadyPaid = await deps.paidBoletoLookup.isPaid(tenantId, boleto.linhaDigitavel);
  if (alreadyPaid) {
    verification.motivo = 'boleto já pago';
    verification.motivoNaoComprar = 'resultado definido pela conferência gratuita (boleto já pago)';
    return finish(DECISIONS.naoPagar, 'Boleto já foi pago');
  }

  const recipientRaw = await deps.recipientLookup.findByLinhaDigitavel(boleto.linhaDigitavel);
  const recipient = recipientRaw ? normalizeCnpj(recipientRaw) : null;
  if (!recipient || !isValidCnpj(recipient)) {
    verification.motivo = 'não foi possível identificar quem recebe';
    verification.motivoNaoComprar = 'resultado definido pela conferência gratuita (destinatário desconhecido)';
    return finish(DECISIONS.confirmarAntes, 'Não foi possível saber quem recebe o valor');
  }
  comparison.cnpjQueRecebe = recipient;

  if (comparison.cnpjImpresso !== recipient) {
    comparison.cnpjConfere = false;
    verification.motivo = 'CNPJ impresso difere do CNPJ de quem recebe';
    verification.motivoNaoComprar = 'resultado definido pela conferência gratuita (divergência de CNPJ)';
    return finish(DECISIONS.naoPagar, 'CNPJ impresso no boleto é diferente do CNPJ de quem recebe');
  }
  comparison.cnpjConfere = true;

  const [supplierResult, historyResult] = await Promise.all([
    deps.supplierLookup.findByCnpj(tenantId, recipient),
    deps.historyLookup.findByCnpj(tenantId, recipient),
  ]);

  const supplier: SupplierRecord | null =
    supplierResult && normalizeCnpj(supplierResult.cnpj) === recipient ? supplierResult : null;
  const history: SupplierHistory | null =
    historyResult && normalizeCnpj(historyResult.cnpj) === recipient ? historyResult : null;

  comparison.fornecedor = {
    conhecido: supplier !== null,
    nome: supplier?.nome ?? null,
  };

  const expectedBillings: ExpectedBilling[] = [];
  if (supplier?.expectedBilling) {
    expectedBillings.push(supplier.expectedBilling);
  }
  if (history?.expectedBillings) {
    expectedBillings.push(...history.expectedBillings);
  }
  const uniqueExpectedBillings = expectedBillings.filter(
    (expected, index) =>
      expectedBillings.findIndex(
        (other) =>
          other.valorCentavos === expected.valorCentavos &&
          other.categoriaServico === expected.categoriaServico &&
          other.vencimento === expected.vencimento,
      ) === index,
  );
  comparison.cobrancaEsperada = {
    esperadas: uniqueExpectedBillings,
    confere:
      uniqueExpectedBillings.length === 0
        ? null
        : uniqueExpectedBillings.some((expected) => billingMatches(expected, boleto)),
  };

  const expectedBanksSet = new Set<string>();
  if (supplier?.bancoCodigo) {
    expectedBanksSet.add(normalizeBankCode(supplier.bancoCodigo));
  }
  for (const bankCode of history?.bancoCodigos ?? []) {
    expectedBanksSet.add(normalizeBankCode(bankCode));
  }
  const expectedBanks = Array.from(expectedBanksSet).filter(Boolean).sort();
  comparison.banco = {
    informado: normalizeBankCode(boleto.bancoCodigo),
    esperados: expectedBanks,
    confere:
      expectedBanks.length === 0
        ? null
        : expectedBanks.includes(normalizeBankCode(boleto.bancoCodigo)),
  };

  const average = history?.averageAmountCentavos;
  if (typeof average === 'number' && Number.isInteger(average) && average > 0) {
    const difference = Math.abs(boleto.valorCentavos - average);
    const withinLimit =
      difference * 100 <= average * BUSINESS_RULES.maxValueVariationPercent;
    comparison.valor = {
      informadoCentavos: boleto.valorCentavos,
      mediaCentavos: average,
      variacaoPercentual: roundTwo((difference * 100) / average),
      limitePercentual: BUSINESS_RULES.maxValueVariationPercent,
      dentroDoLimite: withinLimit,
      valorAlto: comparison.valor.valorAlto,
    };
  }

  const divergences: Divergence[] = [];
  if (!supplier) {
    divergences.push({
      campo: 'fornecedor',
      descricao: 'Fornecedor não encontrado no cadastro',
      valorBoleto: recipient,
      valorEsperado: null,
    });
  }
  if (comparison.banco.confere === false) {
    divergences.push({
      campo: 'banco',
      descricao: 'Banco do boleto não corresponde ao cadastro/histórico do fornecedor',
      valorBoleto: comparison.banco.informado,
      valorEsperado: comparison.banco.esperados.join(', ') || null,
    });
  }
  if (comparison.valor.dentroDoLimite === false) {
    divergences.push({
      campo: 'valor',
      descricao: `Variação de valor acima de ${BUSINESS_RULES.maxValueVariationPercent}% da média do fornecedor`,
      valorBoleto: boleto.valorCentavos,
      valorEsperado: comparison.valor.mediaCentavos,
    });
  }
  if (comparison.cobrancaEsperada.confere === false) {
    divergences.push({
      campo: 'cobrancaEsperada',
      descricao: 'Cobrança não corresponde às cobranças esperadas para o fornecedor',
      valorBoleto: boleto.valorCentavos,
      valorEsperado:
        comparison.cobrancaEsperada.esperadas.map((expected) => expected.valorCentavos).join(', ') || null,
    });
  }
  comparison.divergencias = divergences;

  const fornecedorDesconhecido = supplier === null;
  const divergente = divergences.some((divergence) => divergence.campo !== 'fornecedor');
  const valorAlto = comparison.valor.valorAlto;
  const semReferenciaValor =
    comparison.valor.mediaCentavos === null &&
    comparison.cobrancaEsperada.esperadas.length === 0;
  const necessaria = fornecedorDesconhecido || divergente || valorAlto;

  verification.contexto = {
    fornecedorDesconhecido,
    divergente,
    valorAlto,
  };

  if (!necessaria) {
    verification.necessaria = false;
    verification.deveComprar = false;
    if (semReferenciaValor) {
      verification.motivo =
        'não há histórico de pagamentos nem cobrança prevista para comparar o valor';
      verification.motivoNaoComprar =
        'resultado definido pela conferência gratuita (sem referência de valor)';
      return finish(
        DECISIONS.confirmarAntes,
        'Não há histórico de pagamentos nem cobrança prevista para comparar o valor',
      );
    }
    verification.motivo = 'conferência gratuita concluída sem necessidade de verificação paga';
    return finish(
      DECISIONS.podePagar,
      'Todos os dados conferem com o cadastro/histórico e o valor não é alto',
    );
  }

  verification.necessaria = true;
  verification.cache.consultado = true;

  const queryType = dossierQueryTypeFor(valorAlto);
  const cached = await deps.dossierCache.get(tenantId, recipient);
  const cacheEvaluation = evaluateCache(cached, deps.clock.now());
  verification.cache.idadeDias = cacheEvaluation.idadeDias;

  let dossier: PaidDossierResult | null = null;
  let dossierOrigin: 'cache' | 'consulta' | null = null;
  let costCentavos = 0;

  if (
    cacheEvaluation.valid &&
    cached &&
    normalizeCnpj(cached.dossier.cnpj) === recipient &&
    cachedDossierSatisfies(cached, queryType)
  ) {
    dossier = cached.dossier;
    dossierOrigin = 'cache';
    verification.cache.utilizado = true;
  } else if (options.paidVerification) {
    const provided = options.paidVerification;
    if (normalizeCnpj(provided.dossier.cnpj) === recipient) {
      dossier = provided.dossier;
      dossierOrigin = 'consulta';
      costCentavos =
        Number.isInteger(provided.costCentavos) && provided.costCentavos >= 0
          ? provided.costCentavos
          : 0;
      await deps.dossierCache.set(tenantId, recipient, {
        dossier,
        cachedAt: deps.clock.now().toISOString(),
        queryType,
      });
    }
  }

  if (!dossier) {
    const belowMinimum =
      boleto.valorCentavos < BUSINESS_RULES.minValueForPaidVerificationCentavos;
    verification.deveComprar = !belowMinimum;
    verification.motivo = describeVerificationNeed({
      fornecedorDesconhecido,
      divergences,
      valorAlto,
    });
    if (belowMinimum) {
      verification.motivoNaoComprar =
        'valor do boleto abaixo do mínimo de R$ 140 para comprar verificação';
      return finish(
        DECISIONS.confirmarAntes,
        'A verificação paga era necessária, mas não foi comprada porque o valor do boleto é inferior a R$ 140',
      );
    }
    return finish(
      DECISIONS.confirmarAntes,
      'A verificação paga era necessária e não foi comprada',
    );
  }

  verification.deveComprar = false;
  verification.dossie = {
    utilizado: true,
    origem: dossierOrigin,
    risco: dossier.riskLevel,
  };
  verification.custoCentavos = costCentavos;

  if (dossierOrigin === 'cache') {
    verification.motivoNaoComprar = 'dossiê válido em cache por 30 dias, sem nova cobrança';
  }

  if (dossier.riskLevel === 'high') {
    verification.motivo = 'dossiê indica risco alto';
    return finish(DECISIONS.naoPagar, 'Dossiê indica risco alto para o CNPJ destinatário');
  }

  if (fornecedorDesconhecido || divergente) {
    verification.motivo =
      'dossiê indica risco baixo, mas há divergência ou fornecedor desconhecido';
    return finish(
      DECISIONS.confirmarAntes,
      'Há divergência ou fornecedor desconhecido, sem risco alto no dossiê',
    );
  }

  if (semReferenciaValor) {
    verification.motivo =
      'dossiê indica risco baixo, mas não há referência para comparar o valor';
    return finish(
      DECISIONS.confirmarAntes,
      'Não há histórico de pagamentos nem cobrança prevista para comparar o valor',
    );
  }

  verification.motivo = 'dossiê indica risco baixo para boleto de valor alto com dados conferidos';
  return finish(
    DECISIONS.podePagar,
    'Todos os dados conferem, o valor é alto e o dossiê indica risco baixo',
  );
};
