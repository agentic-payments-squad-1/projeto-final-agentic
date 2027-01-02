import { Duration, RemovalPolicy, Validations } from 'aws-cdk-lib';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import type { IFunction } from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import type { Rota } from './rotas.js';

export interface ApiProps {
  funcao: IFunction;
  /** Sites que podem chamar a API pelo navegador. Sem lista, nenhum pode. */
  origens?: string[];
}

/** Porta de entrada HTTPS, com limite de pedidos e registro de acesso por 30 dias. */
export class Api extends Construct {
  readonly http: apigw.HttpApi;
  private readonly integracao: HttpLambdaIntegration;

  constructor(scope: Construct, id: string, { funcao, origens }: ApiProps) {
    super(scope, id);
    this.http = new apigw.HttpApi(this, 'Http', {
      createDefaultStage: false,
      ...(origens && {
        corsPreflight: {
          allowOrigins: origens,
          allowMethods: [apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.POST],
          allowHeaders: ['authorization', 'content-type', 'idempotency-key'],
          maxAge: Duration.hours(1),
        },
      }),
    });
    const acessos = new logs.LogGroup(this, 'Acessos', {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    this.http.addStage('Padrao', {
      stageName: '$default',
      autoDeploy: true,
      accessLogSettings: { destination: new apigw.LogGroupLogDestination(acessos) },
      throttle: { rateLimit: 20, burstLimit: 40 },
    });
    this.integracao = new HttpLambdaIntegration('Funcao', funcao);
  }

  /** Só passa quem tem um token válido do login. */
  comLogin(rotas: readonly Rota[], autorizador: apigw.IHttpRouteAuthorizer): void {
    for (const { metodo, caminho } of rotas)
      this.http.addRoutes({ path: caminho, methods: [metodo], integration: this.integracao, authorizer: autorizador });
  }

  publica({ metodo, caminho }: Rota, motivo: string): void {
    for (const rota of this.http.addRoutes({ path: caminho, methods: [metodo], integration: this.integracao }))
      Validations.of(rota).acknowledge({ id: 'AwsSolutions-APIG4', reason: motivo });
  }
}
