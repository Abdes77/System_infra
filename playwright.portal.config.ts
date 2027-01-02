import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';
import { browserUse } from './tools/e2e/browser.mjs';

// `pnpm test:portal`: the portal for a company's own customers (e2e/portal) on the stack of
// `pnpm test:e2e` with the portal app beside it (`--portal`), so the two full suites do not wait for
// that app. The database is reset the way `pnpm test:e2e` does it (tools/e2e/reset.mjs, once, before
// the web server starts), and the demonstration portal (tools/seed/portal.mjs) is made in it; what
// the run before kept in .tmp/portal-run goes. Two files run at a time; those of e2e/portal/company change a company, so
// one of them runs after the other. The rules are in e2e/README.md.
const e2eEnv = parseEnv(readFileSync(new URL('./.env.e2e', import.meta.url), 'utf8'));
if (process.env.E2E_RESET_DONE !== '1' && process.env.TEST_WORKER_INDEX === undefined) {
  execFileSync(process.execPath, ['tools/e2e/reset.mjs'], { stdio: 'inherit' });
  execFileSync('pnpm', ['seed:portal', '--target', 'e2e'], {
    stdio: 'inherit',
    env: { ...process.env, ...e2eEnv },
  });
  rmSync(new URL('./.tmp/portal-run', import.meta.url), { recursive: true, force: true });
  process.env.E2E_RESET_DONE = '1';
}
Object.assign(process.env, e2eEnv);

const chromium = { ...devices['Desktop Chrome'], ...browserUse() };

export default defineConfig({
  testDir: 'e2e/portal',
  testMatch: '**/*.spec.ts',
  globalSetup: './tools/e2e/reset.mjs',
  outputDir: '.tmp/test-results',
  workers: 2,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['./tools/e2e/failed-page.mjs']],
  use: {
    trace: 'off',
    baseURL: 'http://nordic.portal.localhost:3002',
  },
  // Every spec file of the folder is in exactly one project (tools/test/portal-suite.test.ts). The
  // company's files begin: they wait for the server's 30 s caches, and one worker does the others beside.
  projects: [
    { name: 'company', testDir: 'e2e/portal/company', workers: 1, use: chromium },
    { name: 'customers', testIgnore: 'e2e/portal/company/**', use: chromium },
  ],
  webServer: {
    command: 'node tools/dev/stack.mjs --target e2e --no-seed --portal',
    url: 'http://127.0.0.1:3000/api/health',
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
