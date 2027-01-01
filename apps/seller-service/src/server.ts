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

app.use(express.json());

app.get('/health', health);
app.get('/.well-known/x402', discovery);
app.get('/.well-known/x402.json', discovery);
app.post('/v1/risk-dossier', riskDossier);

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Confere Seller listening on port ${PORT}`);
});

export default app;
