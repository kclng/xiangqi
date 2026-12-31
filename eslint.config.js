// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/', '**/coverage/', '**/node_modules/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // The engine's internals are private: other packages import '@xiangqi/engine'.
    files: ['**/*.{ts,tsx,js,mjs}'],
    ignores: ['engine/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/engine/src/**'], message: "Import from '@xiangqi/engine'." }] },
      ],
    },
  },
  {
    // Engine source runs in the browser too: no Node built-ins.
    files: ['engine/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [{ group: ['node:*'], message: 'engine/src must not use Node APIs.' }],
          paths: ['fs', 'path', 'os', 'url', 'crypto', 'child_process', 'worker_threads'].map(
            (name) => ({ name, message: 'engine/src must not use Node APIs.' }),
          ),
        },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly' } },
  },
);
