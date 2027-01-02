import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';
import { psql } from './tools/db/lib.mjs';
import { PORTS } from './tools/dev/lib.mjs';
import { browserUse } from './tools/e2e/browser.mjs';

// `pnpm test:second-factor`: signing in (e2e/second-factor) on a stack with every method deployed;
// Google and Microsoft are the stand-in tools/idp-mock, which the stack starts. `.env.e2e` leaves it off, so `pnpm test:e2e` runs the release
// configuration; here SIGNIN_METHODS is given to the web server alone. The database is reset the way
// `pnpm test:e2e` does it (tools/e2e/reset.mjs, once, before the web server starts), then the
// workspaces get their rules, all before the server starts, because it keeps what it read:
// globex requires a second factor; at acme it is the person's own choice, every method is accepted,
// "Stay signed in" lasts 30 days and members have notifications; gallery is open to one network only, and no test comes from it.
const IDP = `http://127.0.0.1:${PORTS.idpMock}`;
const tenantOf = (name: string) =>
  `(select tenant_id from platform.tenant_domains where hostname = '${name}.ws.localhost')`;
const GLOBEX = tenantOf('globex');
const ACME = tenantOf('acme');
const RULES = [
  `insert into platform.features (key) values ('signin.policy') on conflict do nothing`,
  ...[GLOBEX, ACME].map(
    (tenant) => `insert into platform.tenant_overrides (tenant_id, features)
   values (${tenant}, '{"signin.policy": true}'::jsonb)
   on conflict (tenant_id) do update
     set features = platform.tenant_overrides.features || excluded.features`,
  ),
  `insert into tenant.signin_policy (tenant_id, methods, second_factor, idle_minutes, absolute_hours)
   values (${GLOBEX}, '{email-code}', 'required', 720, 720)`,
  `insert into tenant.signin_policy
     (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
   values (${ACME}, '{email-code,password,passkey,google,microsoft}', 'optional', 720, 30, 720)`,
  // The notifications page (TUI01S19), with the comments whose mentions fill it.
  `insert into platform.features (key) values ('notifications.inbox'), ('records.comments')
   on conflict do nothing`,
  `insert into platform.tenant_overrides (tenant_id, features)
   values (${ACME}, '{"notifications.inbox": true, "records.comments": true}'::jsonb)
   on conflict (tenant_id) do update
     set features = platform.tenant_overrides.features || excluded.features`,
  // A range for documentation (RFC 5737): nobody's address.
  `insert into tenant.network_policy (tenant_id, cidrs)
   values (${tenantOf('gallery')}, '{203.0.113.0/24}')`,
];

const e2eEnv = parseEnv(readFileSync(new URL('./.env.e2e', import.meta.url), 'utf8'));
if (process.env.E2E_RESET_DONE !== '1' && process.env.TEST_WORKER_INDEX === undefined) {
  execFileSync(process.execPath, ['tools/e2e/reset.mjs'], { stdio: 'inherit' });
  psql(RULES, { db: 'erp_e2e' });
  process.env.E2E_RESET_DONE = '1';
}
Object.assign(process.env, e2eEnv);

export default defineConfig({
  testDir: 'e2e/second-factor',
  // With TUI01B_PICTURES=1 the pictures of these pages (pictures.shots.ts), which are no test.
  testMatch: process.env.TUI01B_PICTURES === '1' ? '**/pictures.shots.ts' : '**/*.spec.ts',
  globalSetup: './tools/e2e/reset.mjs',
  outputDir: '.tmp/test-results',
  // The files run side by side, the tests of a file one after the other. Three keep the four CPUs
  // about 82 % busy, the stack included; with two they were a third idle (TUI01S17b).
  workers: 3,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['./tools/e2e/failed-page.mjs']],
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
    // As the target `dev` has them (tools/dev/stack.mjs); any text serves as client id and secret.
    env: {
      SIGNIN_METHODS: 'password,passkey,totp,google,microsoft',
      GOOGLE_OIDC_DISCOVERY_URL: `${IDP}/google/.well-known/openid-configuration`,
      MICROSOFT_AUTHORITY: `${IDP}/microsoft`,
      GOOGLE_CLIENT_ID: 'idp-mock-google-client',
      GOOGLE_CLIENT_SECRET: 'idp-mock-google-secret',
      MICROSOFT_CLIENT_ID: 'idp-mock-microsoft-client',
      MICROSOFT_CLIENT_SECRET: 'idp-mock-microsoft-secret',
    },
  },
});
