import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// This file lives in config/, so paths are resolved from the repository root.
const root = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  root,
  test: { include: ['src/**/*.test.ts'] },
  resolve: { alias: { '@': `${root}src` } },
});
