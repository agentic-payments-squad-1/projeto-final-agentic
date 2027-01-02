import { CfnOutput, CfnParameter, Stack, type StackProps } from 'aws-cdk-lib';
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
    const payTo = new CfnParameter(this, 'SellerPayTo', {
      type: 'String',
      minLength: 1,
      allowedPattern: '^0x[0-9a-fA-F]{40}$',
      description: 'Carteira pública que recebe pagamentos do Seller na Base Sepolia.',
    });
    const asset = new CfnParameter(this, 'SellerAsset', {
      type: 'String',
      minLength: 1,
      allowedPattern: '^0x[0-9a-fA-F]{40}$',
      description: 'Endereço do contrato USDC na Base Sepolia.',
    });
    const basicAmount = new CfnParameter(this, 'SellerBasicAmount', {
      type: 'String',
      allowedPattern: '^[1-9][0-9]*$',
      description: 'Preço da consulta básica em unidades atômicas do token.',
    });
    const fullAmount = new CfnParameter(this, 'SellerFullAmount', {
      type: 'String',
      allowedPattern: '^[1-9][0-9]*$',
      description: 'Preço do dossiê completo em unidades atômicas do token.',
    });
    const funcao = criarFuncao(this, 'ApiSeller', 'lambdas/seller.ts', {
      SERVICO: 'seller',
      NODE_ENV: 'production',
      SELLER_DYNAMODB_TABLE: dados.tabela.tableName,
      SELLER_PAY_TO: payTo.valueAsString,
      SELLER_ASSET: asset.valueAsString,
      SELLER_BASIC_AMOUNT: basicAmount.valueAsString,
      SELLER_FULL_AMOUNT: fullAmount.valueAsString,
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
