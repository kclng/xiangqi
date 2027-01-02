import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { checkManifest } from './src/models.ts';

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

/**
 * `models/manifest.json` and the networks it lists go to `models/` in the build, and nothing else
 * there. Each file is checked first: a wrong one stops the build. The dev server shows the same.
 */
function shippedModels(): Map<string, Uint8Array> {
  const read = (name: string): Buffer => readFileSync(file(`../models/${name}`));
  const text = read('manifest.json');
  const files = new Map<string, Uint8Array>([['manifest.json', text]]);
  for (const { id, file: name, sha256, sizeBytes } of checkManifest(JSON.parse(text.toString()))
    .networks) {
    const bytes = read(name);
    const found = createHash('sha256').update(bytes).digest('hex');
    if (found !== sha256 || bytes.length !== sizeBytes)
      throw new Error(`models: ${id}: ${name} is another file`);
    files.set(name, bytes);
  }
  return files;
}

const models = (): Plugin => ({
  name: 'models',
  configureServer(server) {
    server.middlewares.use('/models/', (request, response, next) => {
      const bytes = shippedModels().get((request.url ?? '').split('?')[0]!.slice(1));
      if (!bytes) return next();
      response.end(bytes);
    });
  },
  generateBundle() {
    for (const [name, source] of shippedModels()) {
      this.emitFile({ type: 'asset', fileName: `models/${name}`, source });
    }
  },
});

export default defineConfig({
  // Relative URLs, so the app works under the Pages subpath /xiangqi/.
  base: './',
  plugins: [react(), models()],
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
