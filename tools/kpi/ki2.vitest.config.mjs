// The Vitest configuration of the KI2 timing harness alone (packages/server/test/device/
// open-timing.ts), which `pnpm test` does not collect: the test database and environment of
// `pnpm test` (.env.test, its global setup), one file, one worker. Run by tools/kpi/device.mjs.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export default defineConfig({
  root,
  test: {
    name: 'ki2',
    environment: 'node',
    include: ['packages/server/test/device/open-timing.ts'],
    env: parseEnv(readFileSync(join(root, '.env.test'), 'utf8')),
    globalSetup: ['tools/db/global-setup.mjs'],
    fileParallelism: false,
    // The harness's result line is console output: always shown.
    silent: false,
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});
