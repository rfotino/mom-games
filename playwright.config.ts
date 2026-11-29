import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const browsers = resolve('artifacts/browsers');
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(browsers))
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsers;
const localWebKit =
  process.env.PARLOR_WEBKIT_EXECUTABLE ||
  resolve('artifacts/browser-runtime/webkit');
const port = Number(process.env.PARLOR_TEST_PORT || 0);
const baseURL = 'http://127.0.0.1:' + port + '/';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60000,
  expect: { timeout: 8000 },
  workers: 3,
  fullyParallel: false,
  use: {
    ...(port ? {baseURL} : {}),
    viewport: { width: 1360, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    {
      name: 'webkit',
      use: {
        browserName: 'webkit',
        launchOptions: existsSync(localWebKit)
          ? { executablePath: localWebKit }
          : undefined,
      },
    },
  ],
  webServer: {
    command: 'node tools/serve.mjs ' + port,
    ...(port ? {url: baseURL, reuseExistingServer: !process.env.CI} :
      {wait: {stdout: /Serving Parlor on port \d+ at (?<playwright_test_base_url>http:\/\/127\.0\.0\.1:\d+\/)/}}),
    timeout: 20000,
  },
});
