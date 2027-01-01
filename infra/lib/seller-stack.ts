import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib';
import { HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import type { Construct } from 'constructs';
import { Api } from './api.js';
import { criarFuncao } from './funcao.js';
import { Tabela } from './tabela.js';

/** Quem vende o dossiê. Não conhece o Buyer: os dois só conversam pela internet. */
export class SellerStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const dados = new Tabela(this, 'Dados');
    const funcao = criarFuncao(this, 'ApiSeller', 'lambdas/provisoria.ts', {
      SERVICO: 'seller',
      NODE_ENV: 'production',
      SELLER_DYNAMODB_TABLE: dados.tabela.tableName,
    });
    dados.permitirUso(funcao);

    // Sem CORS: quem compra é outro servidor, não um navegador.
    const api = new Api(this, 'Api', { funcao });
    api.publica(
      { metodo: HttpMethod.ANY, caminho: '/{proxy+}' },
      'Aberta por definição: quem protege o dossiê é o pagamento x402, não o login.',
    );

    new CfnOutput(this, 'EnderecoDaApi', { value: api.http.apiEndpoint });
    new CfnOutput(this, 'Tabela', { value: dados.tabela.tableName });
  }
}
