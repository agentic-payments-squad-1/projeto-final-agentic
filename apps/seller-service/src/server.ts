import express from 'express';
import { health } from './routes/health';
import { createDiscoveryHandler } from './routes/discovery';
import { loadConfig } from './config';
import { buildDiscoveryManifest } from './offer';

const app = express();
const PORT = Number(process.env.PORT ?? 3000);
const discovery = createDiscoveryHandler(buildDiscoveryManifest(loadConfig()));

app.use(express.json());

app.get('/health', health);
app.get('/.well-known/x402', discovery);
app.get('/.well-known/x402.json', discovery);

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Confere Seller listening on port ${PORT}`);
});

export default app;
