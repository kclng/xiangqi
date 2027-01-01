import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const file = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** Packages in a worker, whose licenses are in `public/onnxruntime-licenses.txt`. */
const IN_WORKERS = ['onnxruntime-web', 'onnxruntime-common'];

/**
 * The list of licenses that Vite makes leaves out what is in a worker. So a package that gets in
 * there has to be added by hand, and stops the build until it is.
 */
const knownPackagesOnly = (): Plugin => ({
  name: 'known-packages-only',
  generateBundle() {
    for (const id of this.getModuleIds()) {
      const name = /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id)?.[1];
      if (name && !IN_WORKERS.includes(name)) this.error(`no license for ${name} in a worker`);
    }
  },
});

export default defineConfig({
  // Relative URLs, so the app works under the Pages subpath /xiangqi/.
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      // The engine's source rather than its dist/, so there is no stale build to
      // forget about. tsconfig.json has the matching path.
      '@xiangqi/engine': file('../engine/src/index.ts'),
    },
  },
  worker: { plugins: () => [knownPackagesOnly()] },
  build: {
    // Only for browsers older than what the app needs, and it would be a file of its own.
    modulePreload: { polyfill: false },
    rolldownOptions: {
      input: [file('index.html'), file('speed.html')],
    },
    // Licenses of the packages bundled into the app, shipped next to it.
    // As .txt, because browsers may download a .md file instead of showing it.
    license: { fileName: 'licenses.txt' },
  },
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
