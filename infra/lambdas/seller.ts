interface Pedido {
  rawPath: string;
  body?: string | null;
  isBase64Encoded?: boolean;
  requestContext?: {
    http?: {
      method?: string;
    };
  };
}

interface ConfiguracaoSeller {
  payTo: string;
  asset: string;
  basicAmount: string;
  fullAmount: string;
}

const configuracao = (): ConfiguracaoSeller => {
  const config = {
    payTo: process.env.SELLER_PAY_TO ?? '',
    asset: process.env.SELLER_ASSET ?? '',
    basicAmount: process.env.SELLER_BASIC_AMOUNT ?? '',
    fullAmount: process.env.SELLER_FULL_AMOUNT ?? '',
  };
  const ausentes = Object.entries(config)
    .filter(([, valor]) => valor.length === 0)
    .map(([nome]) => nome);

  if (ausentes.length > 0) {
    throw new Error(`Configuração obrigatória do Seller ausente: ${ausentes.join(', ')}`);
  }

  if (!/^0x[0-9a-fA-F]{40}$/.test(config.payTo)) {
    throw new Error('SELLER_PAY_TO deve ser um endereço EVM válido.');
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(config.asset)) {
    throw new Error('SELLER_ASSET deve ser um endereço de contrato EVM válido.');
  }

  const valoresValidos = [config.basicAmount, config.fullAmount].every((valor) => /^[1-9]\d*$/.test(valor));
  if (!valoresValidos) {
    throw new Error('SELLER_BASIC_AMOUNT e SELLER_FULL_AMOUNT devem ser inteiros positivos em unidades atômicas.');
  }
  if (BigInt(config.basicAmount) >= BigInt(config.fullAmount)) {
    throw new Error('SELLER_FULL_AMOUNT deve ser maior que SELLER_BASIC_AMOUNT.');
  }

  return config;
};

const resposta = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const manifesto = (config: ConfiguracaoSeller) => ({
  x402Version: 2,
  name: 'Confere Seller',
  network: 'eip155:84532',
  payTo: config.payTo,
  services: [
    {
      offerId: 'consulta-basica',
      precoReferenciaCentavos: 36,
      name: 'Consulta básica',
      method: 'POST',
      path: '/v1/risk-dossier',
      description: 'Consulta antifraude básica do beneficiário de um boleto.',
      conditions: ['Retorna a idade da empresa e a situação cadastral do CNPJ.'],
      payment: {
        scheme: 'exact',
        network: 'eip155:84532',
        asset: config.asset,
        payTo: config.payTo,
        amount: config.basicAmount,
      },
    },
    {
      offerId: 'dossie-completo',
      precoReferenciaCentavos: 1403,
      name: 'Dossiê completo',
      method: 'POST',
      path: '/v1/risk-dossier',
      description: 'Dossiê antifraude completo do beneficiário de um boleto.',
      conditions: [
        'Inclui idade da empresa e situação cadastral do CNPJ.',
        'Inclui mudanças de sócios, ramo de atividade e denúncias.',
      ],
      payment: {
        scheme: 'exact',
        network: 'eip155:84532',
        asset: config.asset,
        payTo: config.payTo,
        amount: config.fullAmount,
      },
    },
  ],
});

interface DesafioPagamento {
  x402Version: 2;
  error: 'PAYMENT_REQUIRED';
  accepts: Array<{
    scheme: 'exact';
    network: 'eip155:84532';
    asset: string;
    payTo: string;
    amount: string;
  }>;
  expiresAt: string;
}

const desafioPagamento = (
  config: ConfiguracaoSeller,
  ofertaId: 'consulta-basica' | 'dossie-completo',
  now = new Date(),
): DesafioPagamento => {
  const amount = ofertaId === 'consulta-basica' ? config.basicAmount : config.fullAmount;
  return {
    x402Version: 2,
    error: 'PAYMENT_REQUIRED',
    accepts: [{
      scheme: 'exact',
      network: 'eip155:84532',
      asset: config.asset,
      payTo: config.payTo,
      amount,
    }],
    expiresAt: new Date(now.getTime() + 15 * 60 * 1000).toISOString(),
  };
};

const uuidValido = (value: unknown): value is string =>
  typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const receberRiskDossier = (pedido: Pedido, config: ConfiguracaoSeller) => {
  let body: unknown;
  try {
    const texto = pedido.isBase64Encoded && pedido.body
      ? Buffer.from(pedido.body, 'base64').toString('utf8')
      : pedido.body;
    body = texto ? JSON.parse(texto) : undefined;
  } catch {
    return resposta(400, { error: 'INVALID_REQUEST', message: 'JSON inválido' });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return resposta(400, { error: 'INVALID_REQUEST', message: 'Corpo da requisição inválido' });
  }

  const campos = body as Record<string, unknown>;
  const camposPermitidos = ['ofertaId', 'cnpj', 'idempotencyKey'];
  if (Object.keys(campos).some((campo) => !camposPermitidos.includes(campo))) {
    return resposta(400, { error: 'INVALID_REQUEST', message: 'Campos extras não são permitidos' });
  }

  if (campos.ofertaId !== 'consulta-basica' && campos.ofertaId !== 'dossie-completo') {
    return resposta(400, { error: 'INVALID_REQUEST', message: 'ofertaId inválido' });
  }
  if (typeof campos.cnpj !== 'string' || campos.cnpj.replace(/\D/g, '').length !== 14) {
    return resposta(400, { error: 'INVALID_REQUEST', message: 'cnpj deve conter 14 dígitos' });
  }
  if (!uuidValido(campos.idempotencyKey)) {
    return resposta(400, { error: 'INVALID_REQUEST', message: 'idempotencyKey deve ser um UUID válido' });
  }

  return resposta(402, desafioPagamento(config, campos.ofertaId));
};

export const handler = async (pedido: Pedido) => {
  const { rawPath } = pedido;
  if (rawPath === '/health') {
    return resposta(200, { status: 'ok', servico: 'seller' });
  }

  if (rawPath === '/.well-known/x402' || rawPath === '/.well-known/x402.json') {
    return resposta(200, manifesto(configuracao()));
  }

  if (rawPath === '/v1/risk-dossier') {
    const method = pedido.requestContext?.http?.method ?? 'POST';
    if (method !== 'POST') {
      return resposta(405, { error: 'METHOD_NOT_ALLOWED' });
    }
    return receberRiskDossier(pedido, configuracao());
  }

  return resposta(501, { error: 'ROTA_AINDA_NAO_PUBLICADA' });
};
