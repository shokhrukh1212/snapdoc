import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing';

export default defineConfig({
  plugins: [WxtVitest()],
  test: {
    // Use 'node' environment to avoid jsdom's dependency on lru-cache@11 (ESM TLA)
    // which causes Node 22 forks-pool bootstrap failures.
    // Our pure-function tests don't need DOM APIs.
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
  },
});
