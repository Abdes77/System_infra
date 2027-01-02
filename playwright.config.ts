import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';
import { browserUse } from './tools/e2e/browser.mjs';

// Every run starts from a freshly built `erp_e2e`. Playwright starts the web server before its
// globalSetup runs and refuses a busy port, so the reset (tools/e2e/reset.mjs, also the
// globalSetup) runs here, once: the workers load this file again but inherit E2E_RESET_DONE.
const e2eEnv = parseEnv(readFileSync(new URL('./.env.e2e', import.meta.url), 'utf8'));
if (process.env.E2E_RESET_DONE !== '1' && process.env.TEST_WORKER_INDEX === undefined) {
  execFileSync(process.execPath, ['tools/e2e/reset.mjs'], { stdio: 'inherit' });
  process.env.E2E_RESET_DONE = '1';
}
Object.assign(process.env, e2eEnv);

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  testIgnore: ['pwa/**', 'perf/**', 'second-factor/**', 'portal/**'], // pnpm test:pwa, test:perf, test:second-factor and test:portal: a stack of their own, their own configurations
  globalSetup: './tools/e2e/reset.mjs',
  outputDir: '.tmp/test-results',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['./tools/e2e/failed-page.mjs']],
  use: {
    trace: 'off',
    baseURL: 'http://acme.ws.localhost:3000',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ...browserUse() } }],
  webServer: {
    command: 'node tools/dev/stack.mjs --target e2e --no-seed',
    url: 'http://127.0.0.1:3000/api/health',
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
