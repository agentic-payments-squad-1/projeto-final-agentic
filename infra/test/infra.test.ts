import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as iam from 'aws-cdk-lib/aws-iam';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { handler } from '../lambdas/provisoria.js';
import { montarConfere } from '../lib/confere.js';
import { ROTAS_DO_BUYER } from '../lib/rotas.js';

const { context } = JSON.parse(readFileSync(new URL('../cdk.json', import.meta.url), 'utf8'));
// Sem empacotar as Lambdas: aqui importa o que seria criado, não o código delas.
const montar = () => {
  const app = new App({ context: { ...context, 'aws:cdk:bundling-stacks': [] } });
  return { app, ...montarConfere(app) };
};

let buyer: Template;
let seller: Template;
beforeAll(() => {
  const stacks = montar();
  buyer = Template.fromStack(stacks.buyer);
  seller = Template.fromStack(stacks.seller);
});

const props = (t: Template, tipo: string) => Object.values(t.findResources(tipo)).map((r) => r.Properties);
const acoes = (t: Template): string[] =>
  props(t, 'AWS::IAM::Policy').flatMap((p) => p.PolicyDocument.Statement.flatMap((s: { Action: string | string[] }) => s.Action));

describe('login', () => {
  it('não deixa ninguém se cadastrar sozinho', () => {
    buyer.hasResourceProperties('AWS::Cognito::UserPool', { AdminCreateUserConfig: { AllowAdminCreateUserOnly: true } });
  });

  it('o site entra sem segredo e só com senha protegida (SRP)', () => {
    buyer.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      GenerateSecret: false,
      ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH'],
      PreventUserExistenceErrors: 'ENABLED',
    });
  });

  it('tem um grupo por empresa, com os nomes do Buyer Core, e o de administradores', () => {
    expect(props(buyer, 'AWS::Cognito::UserPoolGroup').map((g) => g.GroupName).sort()).toEqual(['admin', 'empresa-alpha', 'empresa-beta']);
  });
});

describe('API do Buyer', () => {
  const rotas = () => props(buyer, 'AWS::ApiGatewayV2::Route');

  it('exige login em tudo, menos em /health', () => {
    const abertas = rotas().filter((r) => r.AuthorizationType !== 'JWT').map((r) => r.RouteKey);
    expect(abertas).toEqual(['GET /health']);
    expect(rotas()).toHaveLength(ROTAS_DO_BUYER.length + 1);
  });

  it.each([
    'POST /v1/boletos',
    'GET /v1/boletos',
    'GET /v1/boletos/{linhaDigitavel}',
    'GET /v1/decisions',
    'GET /v1/spending',
  ])('publica %s com autenticação JWT', (routeKey) => {
    const route = rotas().find((candidate) => candidate.RouteKey === routeKey);
    expect(route).toBeDefined();
    expect(route?.AuthorizationType).toBe('JWT');
  });

  it('não publica as rotas que mexem no controle de gastos', () => {
    const publicadas = rotas().map((r) => r.RouteKey as string);
    expect(publicadas.filter((r) => r.includes('/v1/ledger/'))).toEqual(['GET /v1/ledger/reservations']);
    expect(publicadas.some((r) => r.includes('{proxy+}') || r === '$default')).toBe(false);
  });

  it('só aceita o navegador vindo do site e do computador de quem desenvolve', () => {
    const [api] = props(buyer, 'AWS::ApiGatewayV2::Api');
    expect(api?.CorsConfiguration.AllowOrigins).toHaveLength(2);
    expect(api?.CorsConfiguration.AllowOrigins).toContain('http://localhost:5173');
  });
});

describe('dados e segredos', () => {
  it.each(['buyer', 'seller'])('%s tem uma tabela só, protegida contra exclusão', (qual) => {
    const t = qual === 'buyer' ? buyer : seller;
    t.resourceCountIs('AWS::DynamoDB::Table', 1);
    t.hasResource('AWS::DynamoDB::Table', {
      DeletionPolicy: 'Retain',
      Properties: {
        KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }],
        DeletionProtectionEnabled: true,
      },
    });
  });

  it('as APIs não apagam nem varrem as tabelas', () => {
    for (const t of [buyer, seller]) {
      const doBanco = acoes(t).filter((a) => a.startsWith('dynamodb:')).sort();
      expect(doBanco).toEqual(['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query', 'dynamodb:UpdateItem']);
    }
  });

  it('a chave da carteira nasce vazia, e nenhuma Lambda pode ler', () => {
    const segredos = buyer.findResources('AWS::SecretsManager::Secret');
    const carteira = Object.keys(segredos).find((id) => id.includes('Carteira'))!;
    expect(segredos[carteira]?.Properties).not.toHaveProperty('SecretString');
    expect(segredos[carteira]?.Properties).not.toHaveProperty('GenerateSecretString');
    expect(JSON.stringify(props(buyer, 'AWS::IAM::Policy'))).not.toContain(carteira);
    expect(JSON.stringify(props(buyer, 'AWS::Lambda::Function'))).not.toContain(carteira);
  });

  it('o Buyer roda como produção e recebe só o endereço do segredo', () => {
    buyer.hasResourceProperties('AWS::Lambda::Function', {
      Environment: {
        Variables: Match.objectLike({
          NODE_ENV: 'production',
          BUYER_STORAGE: 'dynamodb',
          BUYER_MANDATE_SIGNING_SECRET_ARN: Match.anyValue(),
          BUYER_MANDATE_SIGNING_SECRET: Match.absent(),
        }),
      },
    });
  });
});

describe('separação', () => {
  it('Buyer e Seller não dependem um do outro', () => {
    for (const t of [buyer, seller]) expect(JSON.stringify(t.toJSON())).not.toMatch(/Fn::ImportValue|Fn::GetStackOutput/);
  });

  it('o Seller não tem login nem segredos', () => {
    seller.resourceCountIs('AWS::Cognito::UserPool', 0);
    seller.resourceCountIs('AWS::SecretsManager::Secret', 0);
  });
});

describe('revisão de segurança (cdk-nag)', () => {
  it('passa sem achados', () => {
    expect(() => montar().app.synth()).not.toThrow();
  });

  it('barra uma permissão ampla demais', () => {
    const { app, buyer: stack } = montar();
    stack.funcao.addToRolePolicy(new iam.PolicyStatement({ actions: ['s3:GetObject'], resources: ['*'] }));
    expect(() => app.synth()).toThrow(/AwsSolutions-IAM5/);
  });
});

describe('Lambda provisória', () => {
  it('responde /health e avisa que o resto ainda não existe', async () => {
    expect((await handler({ rawPath: '/health' })).statusCode).toBe(200);
    expect((await handler({ rawPath: '/v1/audit' })).statusCode).toBe(501);
  });
});
