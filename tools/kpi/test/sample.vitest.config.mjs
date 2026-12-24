// The Vitest configuration of the one real suite run of tools/kpi/test/kpi.test.ts: the sample
// test with the test environment of `pnpm test`, without its global setup (the outer Vitest has
// already migrated the databases; a second setup takes longer than the hook limit under load).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const envFile = process.env.ERP_TEST_ENV === 'split' ? '.env.test.split' : '.env.test';

export default defineConfig({
  root,
  test: {
    name: 'kpi-sample',
    environment: 'node',
    include: ['tools/test/sample.test.ts'],
    env: parseEnv(readFileSync(join(root, envFile), 'utf8')),
  },
});
