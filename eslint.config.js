// ESLint 9 flat config for the Expo / React Native monorepo.
// eslint-config-expo brings TypeScript, React and react-hooks rules.
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.expo/**',
      '**/web-build/**',
      '.wrangler/**',
      'e2e/.build/**',
      'playwright-report/**',
      'test-results/**',
      'apps/*/public/**',
    ],
  },
  {
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // React Compiler readiness rules (react-hooks v7). The apps don't run
      // the compiler, so these flag patterns that are fine today (refs read
      // in render, Date.now() for "is it past", setState in effects).
      // Warnings, not errors, until the compiler is turned on.
      'react-hooks/refs': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
  {
    files: ['packages/shared/test/**/*.ts', '**/*.test.ts'],
    languageOptions: {
      globals: {
        describe: 'readonly',
        it: 'readonly',
        test: 'readonly',
        expect: 'readonly',
        vi: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
      },
    },
  },
]);
