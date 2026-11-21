import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['dist/', 'coverage/', 'node_modules/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // CLAUDE.md "Code style": functions are const arrow functions, not declarations,
      // and callbacks are arrow functions.
      'func-style': ['error', 'expression'],
      'prefer-arrow-callback': 'error',
      // Deprecated in ESLint but still working. May need replacing on a future ESLint upgrade.
      semi: ['error', 'always'],
    },
  },
);
