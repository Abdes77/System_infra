// The Vitest configuration of the three harnesses of `pnpm kpi:offline` (packages/server/test/
// offline/check-timing.ts, replay-kv2.ts, workset-kv5.ts), which `pnpm test` does not collect: the
// test database and environment of `pnpm test` (.env.test, its global setup), one file after
// another in one worker, so that no harness runs beside another. Run by tools/kpi/offline.mjs.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export default defineConfig({
  root,
  test: {
    name: 'kpi-offline',
    environment: 'node',
    include: ['check-timing', 'replay-kv2', 'workset-kv5'].map(
      (file) => `packages/server/test/offline/${file}.ts`,
    ),
    env: parseEnv(readFileSync(join(root, '.env.test'), 'utf8')),
    globalSetup: ['tools/db/global-setup.mjs'],
    fileParallelism: false,
    maxWorkers: 1,
    // The harnesses' result lines are console output: always shown.
    silent: false,
    testTimeout: 300_000,
    hookTimeout: 300_000,
  },
});
