import {
  CreateSecretCommand,
  DescribeSecretCommand,
  GetSecretValueCommand,
  ResourceExistsException,
  type SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';

export interface Cofre {
  /** Cria o segredo. Nunca sobrescreve: devolve false se ele já existir. */
  criar(nome: string, valor: string, descricao: string): Promise<boolean>;
  ler(nome: string): Promise<string>;
  /** Consulta a descrição sem ler o valor do segredo. */
  descricao(nome: string): Promise<string | undefined>;
}

export const criarCofreAws = (cliente: Pick<SecretsManagerClient, 'send'>): Cofre => ({
  async criar(nome, valor, descricao) {
    try {
      await cliente.send(
        new CreateSecretCommand({ Name: nome, SecretString: valor, Description: descricao }),
      );
      return true;
    } catch (erro) {
      if (erro instanceof ResourceExistsException) return false;
      throw erro;
    }
  },
  async ler(nome) {
    const { SecretString } = await cliente.send(new GetSecretValueCommand({ SecretId: nome }));
    if (!SecretString) throw new Error(`Segredo ${nome} está vazio.`);
    return SecretString;
  },
  async descricao(nome) {
    const { Description } = await cliente.send(new DescribeSecretCommand({ SecretId: nome }));
    return Description;
  },
});
