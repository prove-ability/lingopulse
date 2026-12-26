import { defineConfig } from 'tsup';

/**
 * Dual ESM (.js) + CJS (.cjs) build for `@lingopulse/react`.
 * Preserves `'use client';` banner at line 1 for Next.js App Router RSC compatibility.
 */
export default defineConfig({
  entry: ['src/index.tsx'],
  format: ['esm', 'cjs'],
  // Declarations are emitted by Go-native TypeScript 7.1 (`tsc --emitDeclarationOnly`)
  dts: false,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  // Keep Rollup treeshake off so esbuild preserves the `'use client';` directive for Next.js RSC.
  treeshake: false,
  external: ['react', 'react-dom', '@lingopulse/core'],
  banner: {
    js: "'use client';",
  },
});
