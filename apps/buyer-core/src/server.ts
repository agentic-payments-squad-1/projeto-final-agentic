import { createDefaultApp } from './app';

const app = createDefaultApp();
const PORT = Number(process.env.PORT ?? 3001);

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Confere Buyer Core listening on port ${PORT}`);
});

export default app;
