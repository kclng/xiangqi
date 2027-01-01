import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // As in the web app: the engine's source, so that no build can be out of date.
      '@xiangqi/engine': fileURLToPath(new URL('../engine/src/index.ts', import.meta.url)),
    },
  },
  // Real games take their time, also on a busy machine.
  test: { include: ['test/**/*.test.ts'], testTimeout: 60_000 },
});
