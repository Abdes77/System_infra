import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { configDefaults, defineConfig } from 'vitest/config';

// The `node` project takes these packages; the `browser` project takes every other package
// (including ones added later) and the apps.
const nodePackages = [
  'db',
  'jobs',
  'records',
  'permissions',
  'config',
  'api-contract*',
  'server*',
  'egress',
];
const testFile = '**/*.test.{ts,tsx}';

// Frozen contract tests that are not implemented yet are skipped by `pnpm test`;
// `pnpm test:contract` (ERP_CONTRACT=1) runs everything.
const pending: string[] = JSON.parse(readFileSync('tools/contract-pending.json', 'utf8'));
const skipPending = process.env.ERP_CONTRACT === '1' ? [] : pending.flatMap((p) => [p, `${p}/**`]);
// Slow tests (`*.slow.test.ts`, minutes each) stay out of `pnpm test` and `pnpm verify`;
// ERP_SLOW_TESTS=1 collects them.
const skipSlow = process.env.ERP_SLOW_TESTS === '1' ? [] : ['**/*.slow.test.{ts,tsx}'];
const exclude = [...configDefaults.exclude, ...skipPending, ...skipSlow];

// Connection URLs and the rest of the local test environment.
// `pnpm test:split` (ERP_TEST_ENV=split) uses three databases: .env.test.split.
const split = process.env.ERP_TEST_ENV === 'split';
const env = parseEnv(readFileSync(split ? '.env.test.split' : '.env.test', 'utf8'));
const globalSetup = ['tools/db/global-setup.mjs'];

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: [...nodePackages.map((n) => `packages/${n}/${testFile}`), `tools/${testFile}`],
          exclude,
          env,
          globalSetup,
        },
      },
      {
        test: {
          name: 'browser',
          environment: 'happy-dom',
          include: [`packages/*/${testFile}`, `apps/**/${testFile}`],
          exclude: [...exclude, ...nodePackages.map((n) => `packages/${n}/**`)],
          env,
        },
      },
    ],
  },
});
