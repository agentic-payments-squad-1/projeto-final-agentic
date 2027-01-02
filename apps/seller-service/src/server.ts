import express from 'express';
import { health } from './routes/health';
import { createDiscoveryHandler } from './routes/discovery';
import { loadConfig } from './config';
import { buildDiscoveryManifest } from './offer';
import { createRiskDossierHandler } from './routes/risk-dossier';

const app = express();
const PORT = Number(process.env.PORT ?? 3000);
const config = loadConfig();
const discovery = createDiscoveryHandler(buildDiscoveryManifest(config));
const riskDossier = createRiskDossierHandler(config);

app.set('strict routing', true);
app.use(express.json());

app.get('/health', health);
app.get('/.well-known/x402', discovery);
app.get('/.well-known/x402.json', discovery);
app.post('/v1/risk-dossier', riskDossier);
app.all('/v1/risk-dossier', (_req, res) => {
  res.setHeader('Allow', 'POST');
  res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
});

app.use((error: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (error instanceof SyntaxError) {
    res.status(400).json({ error: 'INVALID_REQUEST', message: 'JSON inválido' });
    return;
  }
  next(error);
});

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Confere Seller listening on port ${PORT}`);
});

export default app;
