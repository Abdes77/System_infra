// The Vitest configuration of the three harnesses of `pnpm kpi:offline` (KOF4, KOF2, KOF5), which
// `pnpm test` does not collect: the test database and environment of `pnpm test` (.env.test, its
// global setup), one worker, one file after another. Run by tools/kpi/offline.mjs.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = (name) => `packages/server/test/offline/${name}.ts`;

export default defineConfig({
  root,
  test: {
    name: 'kpi-offline',
    environment: 'node',
    include: ['check-timing', 'replay-kv2', 'workset-kv5'].map(harness),
    env: parseEnv(readFileSync(join(root, '.env.test'), 'utf8')),
    globalSetup: ['tools/db/global-setup.mjs'],
    fileParallelism: false,
    // The harnesses' result lines are console output: always shown.
    silent: false,
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});
