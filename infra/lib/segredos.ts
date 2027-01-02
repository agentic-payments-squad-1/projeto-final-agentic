import { RemovalPolicy, Validations } from 'aws-cdk-lib';
import * as sm from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export class Segredos extends Construct {
  /** Assina os mandatos. A AWS sorteia o valor, e ninguém precisa vê-lo. */
  readonly mandato: sm.Secret;
  /** Nasce vazio. A chave de testnet é gravada à mão, e só o pagamento vai poder ler. */
  readonly carteira: sm.CfnSecret;

  constructor(scope: Construct, id: string) {
    super(scope, id);
    this.mandato = new sm.Secret(this, 'Mandato', {
      description: 'Confere: segredo que assina os mandatos do Buyer.',
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
      removalPolicy: RemovalPolicy.RETAIN,
    });
    this.carteira = new sm.CfnSecret(this, 'Carteira', {
      description: 'Confere: chave da carteira do Buyer, só de testnet (Base Sepolia).',
    });
    this.carteira.applyRemovalPolicy(RemovalPolicy.RETAIN);

    Validations.of(this.mandato).acknowledge({
      id: 'AwsSolutions-SMG4',
      reason: 'Trocar o segredo sozinho invalidaria os mandatos já assinados.',
    });
    Validations.of(this.carteira).acknowledge({
      id: 'AwsSolutions-SMG4',
      reason: 'A chave é a própria carteira: trocá-la é criar outra carteira.',
    });
  }
}
