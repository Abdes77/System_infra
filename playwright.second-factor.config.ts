import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';
import { psql } from './tools/db/lib.mjs';
import { browserUse } from './tools/e2e/browser.mjs';

// `pnpm test:second-factor`: the page `/login/second-factor` (e2e/second-factor) on a stack with
// the authenticator deployed. `.env.e2e` leaves it off, so `pnpm test:e2e` runs the release
// configuration; here SIGNIN_METHODS is given to the web server alone. The database is reset the way
// `pnpm test:e2e` does it (tools/e2e/reset.mjs, once, before the web server starts), then globex
// requires a second factor. acme stays as it is: a second factor is the person's own choice.
const GLOBEX = `(select tenant_id from platform.tenant_domains where hostname = 'globex.ws.localhost')`;
const REQUIRE_SECOND_FACTOR = [
  `insert into platform.features (key) values ('signin.policy') on conflict do nothing`,
  `insert into platform.tenant_overrides (tenant_id, features)
   values (${GLOBEX}, '{"signin.policy": true}'::jsonb)
   on conflict (tenant_id) do update
     set features = platform.tenant_overrides.features || excluded.features`,
  `insert into tenant.signin_policy (tenant_id, methods, second_factor, idle_minutes, absolute_hours)
   values (${GLOBEX}, '{email-code}', 'required', 720, 720)`,
];

const e2eEnv = parseEnv(readFileSync(new URL('./.env.e2e', import.meta.url), 'utf8'));
if (process.env.E2E_RESET_DONE !== '1' && process.env.TEST_WORKER_INDEX === undefined) {
  execFileSync(process.execPath, ['tools/e2e/reset.mjs'], { stdio: 'inherit' });
  psql(REQUIRE_SECOND_FACTOR, { db: 'erp_e2e' });
  process.env.E2E_RESET_DONE = '1';
}
Object.assign(process.env, e2eEnv);

export default defineConfig({
  testDir: 'e2e/second-factor',
  testMatch: '**/*.spec.ts',
  globalSetup: './tools/e2e/reset.mjs',
  outputDir: '.tmp/test-results',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'off',
    baseURL: 'http://globex.ws.localhost:3000',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ...browserUse() } }],
  webServer: {
    command: 'node tools/dev/stack.mjs --target e2e --no-seed',
    url: 'http://127.0.0.1:3000/api/health',
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { SIGNIN_METHODS: 'password,totp' },
  },
});
