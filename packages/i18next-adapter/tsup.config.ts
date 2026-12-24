import { defineConfig } from 'tsup';

/**
 * Dual ESM (.js) + CJS (.cjs) build for `@lingopulse/i18next-adapter`.
 */
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  treeshake: true,
  external: ['@lingopulse/core'],
});
