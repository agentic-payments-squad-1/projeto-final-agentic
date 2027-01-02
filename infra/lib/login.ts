import { Duration, RemovalPolicy, Stack, Validations } from 'aws-cdk-lib';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { Construct } from 'constructs';

/** Mesmos nomes que o Buyer Core usa nos dados de exemplo (PR #36). */
export const EMPRESAS = ['empresa-alpha', 'empresa-beta'] as const;
export const GRUPO_ADMIN = 'admin';

/** Login só por convite. Os grupos vão no token e dizem a empresa e o perfil da pessoa. */
export class Login extends Construct {
  readonly pessoas: cognito.UserPool;
  readonly site: cognito.UserPoolClient;
  readonly autorizador: HttpJwtAuthorizer;

  constructor(scope: Construct, id: string, enderecoDoSite: string) {
    super(scope, id);
    this.pessoas = new cognito.UserPool(this, 'Pessoas', {
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      autoVerify: { email: true },
      // Atributos obrigatórios não mudam depois de criado.
      standardAttributes: {
        fullname: { required: true, mutable: true },
        email: { required: true, mutable: true },
      },
      userInvitation: {
        emailSubject: 'Seu acesso ao Confere',
        emailBody:
          `<p>Você recebeu acesso ao Confere.</p><p>E-mail: {username}<br>Senha provisória: <b>{####}</b></p>` +
          `<p>Entre em <a href="${enderecoDoSite}">${enderecoDoSite}</a> e crie a sua senha. A provisória vale por 3 dias.</p>`,
      },
      userVerification: {
        emailStyle: cognito.VerificationEmailStyle.CODE,
        emailSubject: 'Seu código do Confere',
        emailBody: '<p>Use este código para criar outra senha: <b>{####}</b></p><p>Se você não pediu, ignore este e-mail.</p>',
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
        tempPasswordValidity: Duration.days(3),
      },
      mfa: cognito.Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.site = this.pessoas.addClient('Site', {
      generateSecret: false, // um site não consegue guardar segredo
      authFlows: { userSrp: true },
      disableOAuth: true,
      preventUserExistenceErrors: true,
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(1),
    });

    for (const nome of [...EMPRESAS, GRUPO_ADMIN])
      new cognito.CfnUserPoolGroup(this, `Grupo-${nome}`, { userPoolId: this.pessoas.userPoolId, groupName: nome });

    this.autorizador = new HttpJwtAuthorizer(
      'Login',
      `https://cognito-idp.${Stack.of(this).region}.amazonaws.com/${this.pessoas.userPoolId}`,
      { jwtAudience: [this.site.userPoolClientId] },
    );

    const planoPago = 'Exige o plano Plus do Cognito, cobrado por pessoa. O acesso já é só por convite, com senha forte.';
    Validations.of(this.pessoas).acknowledge(
      { id: 'AwsSolutions-COG2', reason: 'A verificação em duas etapas é opcional, para não travar a demonstração.' },
      { id: 'AwsSolutions-COG3', reason: planoPago },
      { id: 'AwsSolutions-COG8', reason: planoPago },
    );
  }
}
