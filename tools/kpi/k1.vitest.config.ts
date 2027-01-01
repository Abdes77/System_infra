// The Vitest configuration of K1 (tools/kpi/k1.mjs and k1-selftest.mjs): the isolation suite with
// everything the project `node-isolated` of vitest.config.ts gives it (environment, global setup,
// what is left out), but the files of one worker run in one process, and the number of workers is
// that of `kpiWorkersFor` (workers.ts).
//
// Every file still gets modules, mocks, environment and database connections of its own: the setup
// file `fresh.ts` of the suite drops what the file before it left. What stays is the process with the
// packages it loaded (Node's own cache: zod, better-auth, the PostgreSQL client), which a process
// per file loads and compiles again for every file. `pnpm test` and `pnpm verify` still run the suite
// with a process per file.
import { availableParallelism } from 'node:os';
import { basename } from 'node:path';
import { defineConfig } from 'vitest/config';
import type { TestSpecification } from 'vitest/node';
import base, { ALONE_FILES, literalGlob, SlowFirstSequencer } from '../../vitest.config.ts';
import { kpiWorkersFor } from './workers.ts';

const SUITE = 'packages/server/test/isolation';

/**
 * The long files, longest first: they start first also when no earlier run left its durations (a
 * new checkout). The order for that case goes by the size of a file, and the parts of the
 * procedures are a few lines each: they started last and K1 waited for them alone.
 */
export const LONG_FILES = [
  'inbox',
  'jobs',
  'schedule',
  'intake',
  'procedures-2',
  'procedures',
  'hosting',
  'procedures-valid',
  'platform-api',
  'experiment-figures',
  'portal',
  'payments',
  'part-03',
  'tenant-restore',
  'print',
].map((name) => `${name}.test.ts`);

class LongFilesFirst extends SlowFirstSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const rank = (f: TestSpecification) => {
      const at = LONG_FILES.indexOf(basename(f.moduleId));
      return at === -1 ? LONG_FILES.length : at;
    };
    return (await super.sort(files)).sort((a, b) => rank(a) - rank(b));
  }
}

/**
 * The files of K1: every test file whose path has the suite's, those of its input and job folders
 * (`isolation-inputs`, `isolation-jobs`) too, as `vitest run <suite>` takes them; a file that
 * vitest.config.ts runs alone at the end is still a file of the suite. tools/kpi/test/k1-faults.test.ts
 * compares the two lists.
 */
export const K1_INCLUDE = [`${SUITE}*/**/*.test.{ts,tsx}`];
const alone = Object.keys(ALONE_FILES).map(literalGlob);

const projects = (base.test?.projects ?? []) as { test?: Record<string, unknown> }[];
const isolated = projects.find((p) => p.test?.name === 'node-isolated')?.test;
if (!isolated) throw new Error('k1.vitest.config: vitest.config.ts has no project node-isolated');

export default defineConfig({
  test: {
    ...base.test,
    maxWorkers: kpiWorkersFor(availableParallelism()),
    sequence: { sequencer: LongFilesFirst },
    projects: [
      {
        test: {
          ...isolated,
          name: 'k1',
          include: K1_INCLUDE,
          exclude: (isolated.exclude as string[]).filter((glob) => !alone.includes(glob)),
          isolate: false,
          // `withConn` hands its connections on (packages/db/src/testing.ts).
          env: { ...(isolated.env as Record<string, string>), ERP_TEST_KEEP_CONNS: '1' },
          setupFiles: [`${SUITE}/fresh.ts`],
        },
      },
    ],
  },
});
