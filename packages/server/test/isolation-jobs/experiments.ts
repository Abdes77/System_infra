// The isolation entry of the hourly job `experiments.tenant-tick` (TAB1S08; README.md of this folder).
// A schedule runs it with no event, so the events name A (an empty payload) and B's and C's tenant and
// test; the job reads nothing of them. A, B and C hold the same three kinds of row: a test that ended
// 60 days ago with units, under one id in all three, a running test with a unit, and that running
// test's index row, which is behind and says `draft`. The run of A deletes the units of A's old test
// and puts A's index row right; `produced` shows both, and that the units and the index rows of B and C
// are as they were (the index is a platform table, so it is looked at here and not only by the case).
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  daysAgo,
  endedAt,
  indexOf,
  plantIndexRow,
  plantTest,
  plantUnits,
  unitCounts,
} from '../experiments/planted-tests.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.experiments.tenant-tick';

/** One id in all three tenants: a delete that forgets the tenant would reach B's and C's units. */
const OLD = newId();
/** The running test of each tenant, by tenant id. */
const running = new Map<string, string>();

/** The world's tenants are in the database `main`. */
const where = (tenantId: string): Pick<TestTenant, 'tenantId' | 'target'> => ({
  tenantId,
  target: 'tenant',
});

async function plant(tenantId: string): Promise<void> {
  const t = where(tenantId);
  await plantTest(t, { ...endedAt(daysAgo(60)), id: OLD });
  await plantUnits(t, OLD, 3);
  const id = await plantTest(t);
  await plantUnits(t, id);
  await plantIndexRow(tenantId, id, 'draft');
  running.set(tenantId, id);
}

const holdsUnits = async (tenantId: string) => (await unitCounts(where(tenantId)))[OLD] ?? 0;
const indexed = async (tenantId: string) =>
  (await indexOf(tenantId))[running.get(tenantId) as string]?.state;

export const jobs: JobInputs = {
  'experiments.tenant-tick': {
    setup: async ({ b, c }) => {
      await plant(b.tenantId);
      await plant(c.tenantId);
    },
    prepare: ({ a }) => plant(a.tenantId),
    events: ({ b, c }) => [
      { topic: TOPIC, payload: {} },
      ...[b, c].map(({ tenantId }) => ({
        topic: TOPIC,
        payload: { tenantId, testId: running.get(tenantId) as string },
      })),
    ],
    produced: async ({ a, b, c }) => {
      const found = {
        units: await Promise.all([a, b, c].map(({ tenantId }) => holdsUnits(tenantId))),
        index: await Promise.all([a, b, c].map(({ tenantId }) => indexed(tenantId))),
      };
      const expected = { units: [0, 3, 3], index: ['running', 'draft', 'draft'] };
      if (JSON.stringify(found) !== JSON.stringify(expected)) {
        throw new Error(`experiments.tenant-tick: of A, B and C is left ${JSON.stringify(found)}`);
      }
      return { units: await unitCounts(where(a.tenantId)), index: await indexOf(a.tenantId) };
    },
  },
};
