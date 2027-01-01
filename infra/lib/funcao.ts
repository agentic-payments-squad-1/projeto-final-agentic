import { Duration, RemovalPolicy, Validations } from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const daInfra = (caminho: string) => fileURLToPath(new URL(`../${caminho}`, import.meta.url));

export interface FuncaoPackaging {
  /** Raiz do projeto que contém package.json e lockfile. Padrão: `infra/`. */
  raizDoProjeto?: string;
  /** Caminho absoluto do lockfile. Padrão: `package-lock.json` da raiz. */
  lockfile?: string;
}

export interface EmpacotamentoDaFuncao {
  entry: string;
  projectRoot: string;
  depsLockFilePath: string;
}

export function resolverEmpacotamento(
  entrada: string,
  empacotamento: FuncaoPackaging = {},
): EmpacotamentoDaFuncao {
  const projectRoot = empacotamento.raizDoProjeto ?? daInfra('.');
  return {
    entry: path.resolve(projectRoot, entrada),
    projectRoot,
    depsLockFilePath: empacotamento.lockfile ?? path.join(projectRoot, 'package-lock.json'),
  };
}

/** Uma Lambda em TypeScript, com logs de 30 dias. O código entra em `entrada`, relativo à raiz do projeto. */
export function criarFuncao(
  escopo: Construct,
  id: string,
  entrada: string,
  ambiente: Record<string, string>,
  empacotamento: FuncaoPackaging = {},
): NodejsFunction {
  const caminhos = resolverEmpacotamento(entrada, empacotamento);
  const funcao = new NodejsFunction(escopo, id, {
    entry: caminhos.entry,
    projectRoot: caminhos.projectRoot,
    depsLockFilePath: caminhos.depsLockFilePath,
    runtime: lambda.Runtime.NODEJS_24_X,
    architecture: lambda.Architecture.ARM_64,
    memorySize: 256,
    // O API Gateway desiste em 30 segundos: a Lambda precisa responder antes.
    timeout: Duration.seconds(28),
    environment: ambiente,
    loggingFormat: lambda.LoggingFormat.JSON,
    logGroup: new logs.LogGroup(escopo, `${id}Logs`, {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    }),
    bundling: { format: OutputFormat.ESM, target: 'node24', minify: true, sourceMap: true },
  });
  Validations.of(funcao).acknowledge(
    { id: 'AwsSolutions-L1', reason: 'Node 24 (LTS) fixo, para a versão mudar só quando o time quiser.' },
    {
      id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole]',
      reason: 'Política mínima da AWS para a Lambda escrever os próprios logs.',
    },
  );
  return funcao;
}
