import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { configDefaults, defineConfig } from 'vitest/config';

const nodePackages = [
  'db',
  'records',
  'permissions',
  'config',
  'api-contract',
  'api-contract-admin',
  'server',
  'server-admin',
];
const testFile = '**/*.test.{ts,tsx}';

// Frozen contract tests that are not implemented yet are skipped by `pnpm test`;
// `pnpm test:contract` (ERP_CONTRACT=1) runs everything.
const pending: string[] = JSON.parse(readFileSync('tools/contract-pending.json', 'utf8'));
const skipPending = process.env.ERP_CONTRACT === '1' ? [] : pending.flatMap((p) => [p, `${p}/**`]);
const exclude = [...configDefaults.exclude, ...skipPending];

// Connection URLs and the rest of the local test environment.
const env = parseEnv(readFileSync('.env.test', 'utf8'));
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
          include: [
            ...['ui', 'i18n', 'blocks', 'blocks-staff', 'runtime', 'builder'].map(
              (n) => `packages/${n}/${testFile}`,
            ),
            `apps/**/${testFile}`,
          ],
          exclude,
          env,
        },
      },
    ],
  },
});
