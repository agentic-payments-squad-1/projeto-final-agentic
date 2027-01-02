import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib';
import type { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import type { Construct } from 'constructs';
import { fileURLToPath } from 'node:url';
import { Api } from './api.js';
import { criarFuncao, resolverEmpacotamento } from './funcao.js';
import { Login } from './login.js';
import { ROTA_DE_SAUDE, ROTAS_DO_BUYER } from './rotas.js';
import { Segredos } from './segredos.js';
import { Site } from './site.js';
import { Tabela } from './tabela.js';

/** O frontend rodando no computador de quem desenvolve. */
const SITE_LOCAL = 'http://localhost:5173';
const RAIZ_DO_BUYER = fileURLToPath(new URL('../../apps/buyer-core', import.meta.url));
const EMPACOTAMENTO_DO_BUYER = { raizDoProjeto: RAIZ_DO_BUYER };
export const CAMINHOS_DO_BUYER = resolverEmpacotamento('src/lambda.ts', EMPACOTAMENTO_DO_BUYER);

/** Quem compra a verificação: site, login, API, dados e segredos. */
export class BuyerStack extends Stack {
  readonly funcao: NodejsFunction;

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const site = new Site(this, 'Site');
    const login = new Login(this, 'Login', site.endereco);
    const dados = new Tabela(this, 'Dados');
    const segredos = new Segredos(this, 'Segredos');

    this.funcao = criarFuncao(
      this,
      'ApiBuyer',
      'src/lambda.ts',
      {
        SERVICO: 'buyer',
        // Com "production", o Buyer Core recusa o segredo de exemplo que está no código.
        NODE_ENV: 'production',
        BUYER_STORAGE: 'dynamodb',
        BUYER_DYNAMODB_TABLE: dados.tabela.tableName,
        // Só o endereço do segredo. O valor é lido na hora, nunca fica na configuração.
        BUYER_MANDATE_SIGNING_SECRET_ARN: segredos.mandato.secretArn,
        BUYER_MANDATE_SIGNING_KEY_ID: 'confere-hs256-1',
        COGNITO_USER_POOL_ID: login.pessoas.userPoolId,
        COGNITO_CLIENT_ID: login.site.userPoolClientId,
      },
      EMPACOTAMENTO_DO_BUYER,
    );
    dados.permitirUso(this.funcao);
    segredos.mandato.grantRead(this.funcao);

    const api = new Api(this, 'Api', { funcao: this.funcao, origens: [site.endereco, SITE_LOCAL] });
    api.publica(ROTA_DE_SAUDE, 'Só diz se o serviço está no ar.');
    api.comLogin(ROTAS_DO_BUYER, login.autorizador);

    new CfnOutput(this, 'EnderecoDoSite', { value: site.endereco });
    new CfnOutput(this, 'AmplifyAppId', { value: site.app.attrAppId });
    new CfnOutput(this, 'EnderecoDaApi', { value: api.http.apiEndpoint });
    new CfnOutput(this, 'CognitoUserPoolId', { value: login.pessoas.userPoolId });
    new CfnOutput(this, 'CognitoClientId', { value: login.site.userPoolClientId });
    new CfnOutput(this, 'Tabela', { value: dados.tabela.tableName });
    new CfnOutput(this, 'SegredoDaCarteira', { value: segredos.carteira.ref });
  }
}
