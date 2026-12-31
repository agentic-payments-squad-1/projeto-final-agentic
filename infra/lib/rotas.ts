import { HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';

export interface Rota {
  metodo: HttpMethod;
  caminho: string;
}

const get = (caminho: string): Rota => ({ metodo: HttpMethod.GET, caminho });
const post = (caminho: string): Rota => ({ metodo: HttpMethod.POST, caminho });

export const ROTA_DE_SAUDE = get('/health');

/**
 * Tudo que o site pode chamar no Buyer, sempre com login. Rota nova no Buyer Core precisa entrar aqui.
 *
 * Ficam de fora, de propósito, `/v1/ledger/authorize`, `/reserve`, `/settle` e `/release`: elas mexem no
 * controle de gastos, e só o pagamento pode usá-las, por dentro da AWS.
 */
export const ROTAS_DO_BUYER: readonly Rota[] = [
  post('/v1/boletos/analyze'),
  post('/v1/boletos'),
  get('/v1/boletos'),
  get('/v1/boletos/{linhaDigitavel}'),

  get('/v1/mandates'),
  post('/v1/mandates'),
  get('/v1/mandates/{mandateId}'),
  get('/v1/mandates/{mandateId}/ledger'),
  post('/v1/mandates/{mandateId}/sign'),
  post('/v1/mandates/{mandateId}/revoke'),

  get('/v1/ledger/reservations'),
  get('/v1/audit'),

  post('/v1/decisions/batch-release'),
  get('/v1/decisions'),
  get('/v1/decisions/{linhaDigitavel}'),
  get('/v1/decisions/{linhaDigitavel}/audit'),
  post('/v1/decisions/{linhaDigitavel}/release'),
  post('/v1/decisions/{linhaDigitavel}/hold'),
  post('/v1/decisions/{linhaDigitavel}/undo'),

  get('/v1/spending'),
];
