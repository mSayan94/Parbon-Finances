import { defineConfig, devices } from '@playwright/test';

const PORT = 8123;
const PREFIX = '/Parbon-Finances/';

/**
 * The app is served under a path prefix on purpose — see tests/server.mjs. A
 * suite that served it from the root would pass even if every relative path and
 * the service worker's scope were wrong.
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false, // service-worker and cache state is per-origin, so tests must not race for it
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? 'line' : [['list']],
  timeout: 45000,
  expect: { timeout: 7000 },
  use: {
    baseURL: `http://127.0.0.1:${PORT}${PREFIX}`,
    // 127.0.0.1 counts as a secure context, so service workers register.
    serviceWorkers: 'allow',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 414, height: 896 }, // a phone, which is the only way this app is ever used
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 414, height: 896 } } }],
  webServer: {
    command: 'node tests/server.mjs',
    url: `http://127.0.0.1:${PORT}${PREFIX}index.html`,
    reuseExistingServer: !process.env.CI,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
