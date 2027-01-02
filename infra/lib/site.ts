import * as amplify from 'aws-cdk-lib/aws-amplify';
import { Construct } from 'constructs';

const BRANCH = 'main';

/** Hospedagem do frontend no Amplify, sem ligação com o GitHub: o envio dos arquivos é manual. */
export class Site extends Construct {
  readonly app: amplify.CfnApp;
  readonly endereco: string;

  constructor(scope: Construct, id: string) {
    super(scope, id);
    this.app = new amplify.CfnApp(this, 'App', {
      name: 'confere',
      platform: 'WEB',
      customHeaders: [
        'customHeaders:',
        "  - pattern: '**'",
        '    headers:',
        '      - key: Strict-Transport-Security',
        '        value: max-age=31536000',
        '      - key: X-Content-Type-Options',
        '        value: nosniff',
        '      - key: X-Frame-Options',
        '        value: DENY',
        '      - key: Referrer-Policy',
        '        value: strict-origin-when-cross-origin',
        '',
      ].join('\n'),
      // As rotas são do React: um caminho desconhecido abre o index.html.
      customRules: [{ source: '/<*>', target: '/index.html', status: '404-200' }],
    });
    new amplify.CfnBranch(this, 'Branch', {
      appId: this.app.attrAppId,
      branchName: BRANCH,
      stage: 'PRODUCTION',
      enableAutoBuild: false,
    });
    this.endereco = `https://${BRANCH}.${this.app.attrDefaultDomain}`;
  }
}
