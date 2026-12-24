import { defineConfig } from 'tsup';

/**
 * Dual ESM (.js) + CJS (.cjs) build for `@lingopulse/core`.
 * Targets ES2022 with zero external dependencies so Node 18+ and modern browsers work seamlessly.
 */
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  treeshake: true,
});
