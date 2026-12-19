import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// This file lives in config/, so every path is resolved from the repository root.
const root = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  workers: 3,
  timeout: 15000,
  testDir: `${root}tests/e2e`,
  outputDir: `${root}test-results`,
  webServer: {
    command: 'python3 -m http.server 8123 --bind 127.0.0.1 --directory out',
    cwd: root,
    url: 'http://127.0.0.1:8123/',
    reuseExistingServer: true,
  },
  use: { baseURL: 'http://127.0.0.1:8123' },
  projects: [360, 390, 768]
    .map((w) => ({
      name: `phone-${w}`,
      use: { viewport: { width: w, height: 800 }, isMobile: true, hasTouch: true },
    }))
    .concat([
      { name: 'desktop', use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
      {
        name: 'wide-1920',
        use: { viewport: { width: 1920, height: 1080 }, isMobile: false, hasTouch: false },
      },
    ]),
});
