import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';

// `pnpm test:pwa`: the installable-app tests (e2e/pwa) against a production build of the client
// app (`pnpm preview:client`, started by the stack with `--client preview`). The database is
// reset the way `pnpm test:e2e` does it (tools/e2e/reset.mjs, once, before the web server starts).
const e2eEnv = parseEnv(readFileSync(new URL('./.env.e2e', import.meta.url), 'utf8'));
if (process.env.E2E_RESET_DONE !== '1' && process.env.TEST_WORKER_INDEX === undefined) {
  execFileSync(process.execPath, ['tools/e2e/reset.mjs'], { stdio: 'inherit' });
  process.env.E2E_RESET_DONE = '1';
}
Object.assign(process.env, e2eEnv);

/**
 * The oldest build the API accepts in these tests: older than every real build, newer than the
 * id the refresh test sends (`OLD_BUILD` in e2e/pwa/pwa.spec.ts).
 */
const MIN_CLIENT_BUILD = '20000101T000000Z-0000000';

export default defineConfig({
  testDir: 'e2e/pwa',
  testMatch: '**/*.spec.ts',
  globalSetup: './tools/e2e/reset.mjs',
  outputDir: '.tmp/test-results',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['./tools/e2e/failed-page.mjs']],
  use: {
    trace: 'off',
    baseURL: 'http://acme.ws.localhost:3000',
    launchOptions: { executablePath: '/opt/pw-browsers/chromium' },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node tools/dev/stack.mjs --target e2e --no-seed --client preview',
    url: 'http://127.0.0.1:3000/api/health',
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { MIN_CLIENT_BUILD },
  },
});
