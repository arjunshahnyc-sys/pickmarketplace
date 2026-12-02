import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: {
    // Pure-logic tests only (landed cost core, ranking). No jsdom: component
    // testing would need @testing-library and is a separate decision.
    environment: 'node',
    // extension/tests: the browser extension's pure logic (plain JS).
    include: ['src/**/*.test.ts', 'extension/tests/**/*.test.js'],
  },
  resolve: {
    // Mirror tsconfig's "@/*" -> "./src/*" without the vite-tsconfig-paths dep.
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
