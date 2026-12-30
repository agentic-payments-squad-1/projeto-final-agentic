import { defineConfig } from 'vitest/config';

// O synth do CDK usa bastante CPU: o prazo folgado evita falha intermitente.
export default defineConfig({ test: { include: ['test/**/*.test.ts'], testTimeout: 60_000 } });
