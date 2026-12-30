import { App } from 'aws-cdk-lib';
import { readFileSync } from 'node:fs';
import { montarConfere } from '../lib/confere.js';

// Pelo `cdk`, o contexto do cdk.json já vem pronto. Pelo `npm run synth`, que não fala com a AWS, é lido aqui.
const pelaCli = process.env.CDK_OUTDIR !== undefined;
const { context } = JSON.parse(readFileSync(new URL('../cdk.json', import.meta.url), 'utf8'));
const app = pelaCli ? new App() : new App({ outdir: 'cdk.out', context });

montarConfere(app);
app.synth();
