// The Vitest configuration of K2 (tools/kpi/k2.mjs): the matrix files with everything the project
// `node-isolated` of vitest.config.ts gives them (environment, global setup), but the files of one
// worker run in one process, each with fresh modules, environment and database connections of its
// own: the setup file of the isolation suite (`fresh.ts`) drops what the file before it left.
// `pnpm test`, `pnpm test:contract` and `pnpm verify` still run them as vitest.config.ts says.
import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';
import base from '../../vitest.config.ts';
import { k2Suites } from './k2.mjs';
import { kpiWorkersFor } from './workers.ts';

const projects = (base.test?.projects ?? []) as { test?: Record<string, unknown> }[];
const isolated = projects.find((p) => p.test?.name === 'node-isolated')?.test;
if (!isolated) throw new Error('k2.vitest.config: vitest.config.ts has no project node-isolated');

export default defineConfig({
  test: {
    ...base.test,
    maxWorkers: kpiWorkersFor(availableParallelism()),
    projects: [
      {
        test: {
          ...isolated,
          name: 'k2',
          include: k2Suites(),
          isolate: false,
          setupFiles: ['packages/server/test/isolation/fresh.ts'],
        },
      },
    ],
  },
});
