import { RemovalPolicy } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import type { IGrantable } from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

/**
 * Uma tabela por aplicação, com as chaves `pk` e `sk` que o Buyer Core já usa (PR #37).
 * Um item com `expiraEm` (segundos desde 1970) some sozinho nessa data: serve para o cache de dossiê.
 */
export class Tabela extends Construct {
  readonly tabela: dynamodb.Table;

  constructor(scope: Construct, id: string) {
    super(scope, id);
    this.tabela = new dynamodb.Table(this, 'Tabela', {
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      timeToLiveAttribute: 'expiraEm',
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });
  }

  /** Lê e grava, mas não apaga nem varre a tabela inteira: a auditoria só cresce. */
  permitirUso(quem: IGrantable): void {
    this.tabela.grant(quem, 'dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem', 'dynamodb:UpdateItem');
  }
}
