// @ts-check
import { builtinModules } from 'node:module';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const NO_NODE = 'engine/src must not use Node APIs.';
const CHESS_NO_NODE = 'chess/src runs in the browser too: no Node APIs.';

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
        {
          patterns: [
            { group: ['**/engine/src/**'], message: "Import from '@xiangqi/engine'." },
            // The chess package's internals are private in the same way.
            {
              group: ['**/chess/src/**', '**/chess/dist/**'],
              message: "Import from '@xiangqi/chess'.",
            },
            // Also through the package name: its exports allow only the index.
            { group: ['@xiangqi/chess/*'], message: "Import from '@xiangqi/chess'." },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ImportExpression Literal[value=/engine.src/]',
          message: "Import from '@xiangqi/engine'.",
        },
        {
          selector: 'ImportExpression TemplateElement[value.raw=/engine.src/]',
          message: "Import from '@xiangqi/engine'.",
        },
        {
          selector: 'ImportExpression Literal[value=/chess.src/]',
          message: "Import from '@xiangqi/chess'.",
        },
        {
          selector: 'ImportExpression TemplateElement[value.raw=/chess.src/]',
          message: "Import from '@xiangqi/chess'.",
        },
      ],
    },
  },
  {
    // Engine source runs in the browser too: no Node built-ins or globals.
    // tsconfig.build.json (`types: []`) is the backstop.
    files: ['engine/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [{ group: ['node:*'], message: NO_NODE }],
          paths: builtinModules.map((name) => ({ name, message: NO_NODE })),
        },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: 'ImportExpression', message: 'engine/src uses static imports only.' },
      ],
      'no-restricted-globals': [
        'error',
        ...['process', 'Buffer', 'global', 'require', 'module', '__dirname', '__filename'].map(
          (name) => ({ name, message: NO_NODE }),
        ),
        { name: 'globalThis', message: 'It would hide Node globals from this lint rule.' },
      ],
    },
  },
  {
    // The chess rules, like the engine's, run in the browser: no Node built-ins or globals.
    // They are copied from engine/, not imported from it (docs/chess-decisions.md).
    files: ['chess/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [{ group: ['node:*'], message: CHESS_NO_NODE }],
          paths: [
            ...builtinModules.map((name) => ({ name, message: CHESS_NO_NODE })),
            { name: '@xiangqi/engine', message: 'Chess does not import the Xiangqi engine.' },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: 'ImportExpression', message: 'chess/src uses static imports only.' },
      ],
      'no-restricted-globals': [
        'error',
        ...['process', 'Buffer', 'global', 'require', 'module', '__dirname', '__filename'].map(
          (name) => ({ name, message: CHESS_NO_NODE }),
        ),
        { name: 'globalThis', message: 'It would hide Node globals from this lint rule.' },
      ],
    },
  },
  {
    // Runs in the page of a training report.
    files: ['training/xiangqi/report.js'],
    languageOptions: {
      globals: { document: 'readonly', window: 'readonly' },
    },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly', URL: 'readonly' } },
  },
);
