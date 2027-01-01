import type { Express } from 'express';
import { criarAplicacao } from './composition';
import { loadConfig, resolveSigningSecret, type BuyerConfig } from './config';

export interface Servidor {
  app: Express;
  config: BuyerConfig;
}

export async function criarServidor(env: NodeJS.ProcessEnv = process.env): Promise<Servidor> {
  const config = loadConfig(env);
  const signingSecret = await resolveSigningSecret(config, { env });
  const app = criarAplicacao({ config, signingSecret });
  return { app, config };
}

export async function iniciarServidor(env: NodeJS.ProcessEnv = process.env): Promise<Express> {
  const { app, config } = await criarServidor(env);
  app.listen(config.port, () => {
    // eslint-disable-next-line no-console
    console.log(`Confere Buyer Core listening on port ${config.port}`);
  });
  return app;
}

if (require.main === module) {
  void iniciarServidor();
}
