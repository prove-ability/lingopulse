import { defineConfig } from 'vitest/config';

/**
 * Root Vitest configuration for the LingoPulse monorepo.
 * Runs all `*.test.ts` / `*.test.tsx` suites across `packages/*` and `apps/*`.
 */
export default defineConfig({
  test: {
    include: [
      'packages/*/src/**/*.test.{ts,tsx}',
      'apps/*/src/**/*.test.{ts,tsx}',
    ],
    environment: 'node',
    globals: false,
    clearMocks: true,
    restoreMocks: true,
  },
});
