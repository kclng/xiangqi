import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative URLs, so the app works under the Pages subpath /xiangqi/.
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      // The engine's source rather than its dist/, so there is no stale build to
      // forget about. tsconfig.json has the matching path.
      '@xiangqi/engine': fileURLToPath(new URL('../engine/src/index.ts', import.meta.url)),
    },
  },
  build: {
    // Licenses of the packages bundled into the app, shipped next to it.
    license: { fileName: 'licenses.md' },
  },
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
