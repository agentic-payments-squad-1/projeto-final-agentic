import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import type { AutorizacaoAssinada, RepositorioDeAutorizacoes } from './autorizacao';

/** Região e credenciais vêm do ambiente: na AWS, da própria Lambda. */
export const criarClienteDynamo = (): DynamoDBDocumentClient =>
  DynamoDBDocumentClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  });

const chave = (companyId: string, taskId: string, toolUseId: string) => ({
  // Mesmo formato de chaves do Buyer Core, na mesma tabela.
  pk: `COMPANY#${companyId}`,
  sk: `PAYMENT#${encodeURIComponent(taskId)}#${encodeURIComponent(toolUseId)}`,
});

const paraItem = (companyId: string, registro: AutorizacaoAssinada): Record<string, unknown> => ({
  ...registro,
  ...chave(companyId, registro.taskId, registro.toolUseId),
  entityType: 'PAYMENT',
  companyId,
  // Em texto: o conteúdo vem do vendedor e não deve esbarrar nas regras de tipos do banco.
  relatorio: registro.relatorio && JSON.stringify(registro.relatorio),
});

const deItem = (item: Record<string, unknown>): AutorizacaoAssinada => {
  const { pk: _pk, sk: _sk, entityType: _tipo, companyId: _empresa, relatorio, ...resto } = item;
  return {
    ...resto,
    ...(typeof relatorio === 'string' && { relatorio: JSON.parse(relatorio) }),
  } as AutorizacaoAssinada;
};

const condicaoFalhou = (erro: unknown): boolean =>
  erro instanceof Error && erro.name === 'ConditionalCheckFailedException';

/** Guarda as autorizações de uma empresa. O `companyId` deve vir do login, nunca do pedido (RNF02). */
export const criarRepositorioDynamo = (
  cliente: Pick<DynamoDBDocumentClient, 'send'>,
  tabela: string,
  companyId: string,
): RepositorioDeAutorizacoes => {
  if (!companyId.trim()) throw new Error('Empresa não informada.');

  const gravarSe = async (comando: PutCommand): Promise<boolean> => {
    try {
      await cliente.send(comando);
      return true;
    } catch (erro) {
      if (condicaoFalhou(erro)) return false;
      throw erro;
    }
  };

  return {
    async buscar(taskId, toolUseId) {
      const { Item } = await cliente.send(
        new GetCommand({
          TableName: tabela,
          Key: chave(companyId, taskId, toolUseId),
          // Uma leitura atrasada poderia esconder um pagamento que acabou de ser gravado.
          ConsistentRead: true,
        }),
      );
      return Item && deItem(Item);
    },

    criar: (registro) =>
      gravarSe(
        new PutCommand({
          TableName: tabela,
          Item: paraItem(companyId, registro),
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      ),

    atualizar: (registro, versaoEsperada) =>
      gravarSe(
        new PutCommand({
          TableName: tabela,
          Item: paraItem(companyId, registro),
          ConditionExpression: 'versao = :esperada',
          ExpressionAttributeValues: { ':esperada': versaoEsperada },
        }),
      ),
  };
};
