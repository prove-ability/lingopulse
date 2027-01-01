import { defineConfig } from 'tsup';

// CLI and SDK releases are independent. Ship the same QA implementation tested
// with this CLI instead of resolving an older core from the consumer's app.
export default defineConfig({
  entry: ['src/bin.ts'],
  format: ['esm'],
  target: 'node22',
  clean: true,
  noExternal: ['@lingopulse/core'],
});
