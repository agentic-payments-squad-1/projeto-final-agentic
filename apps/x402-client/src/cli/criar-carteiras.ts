import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { criarCarteira, PAPEIS } from '../carteiras';
import { criarCofreAws } from '../cofre';

const main = async (): Promise<void> => {
  const cofre = criarCofreAws(new SecretsManagerClient({ region: 'us-east-1' }));
  for (const papel of PAPEIS) {
    const { endereco, nova } = await criarCarteira(papel, cofre);
    console.log(`${papel}: ${endereco} (${nova ? 'criada agora' : 'já existia'})`);
  }
};

main().catch((erro: unknown) => {
  console.error('Não foi possível criar as carteiras:', erro instanceof Error ? erro.message : erro);
  process.exitCode = 1;
});
