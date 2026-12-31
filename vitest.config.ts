import { defineConfig } from 'vitest/config';

/**
 * Root Vitest configuration for the LingoPulse monorepo.
 * Runs workspace suites and the release automation tests.
 */
export default defineConfig({
  test: {
    include: [
      'packages/*/src/**/*.test.{ts,tsx}',
      'apps/*/src/**/*.test.{ts,tsx}',
      'scripts/*.test.mjs',
    ],
    environment: 'node',
    globals: false,
    clearMocks: true,
    restoreMocks: true,
  },
});
