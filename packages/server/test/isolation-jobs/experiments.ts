// The isolation entry of the hourly job `experiments.tenant-tick` (TAB1S08, TAB2S07b; README.md of this folder).
// A schedule runs it with no event, so the events name A (an empty payload) and B's and C's tenant and
// test; the job reads nothing of them. A, B and C hold the same kinds of row: a test that ended 60 days
// ago with units, under one id in all three; a running test with a unit, and its index row, which is
// behind and says `draft`; and a running test whose kind measures, with four due units and a total,
// under one id and the same names of units in all three. The run of A deletes the units of A's old
// test, puts A's index row right, adds A's results to A's total and keeps A's verdict; `produced`
// shows this, and that B and C are as they were (the index is a platform table, so it is looked at
// here and not only by the case).
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import type { PlannedUnit } from '../../../server-admin/test/experiments/figure-stories/home.ts';
import { answerMeasured, measuredKinds, useMeasuredKinds } from '../experiments/measured-kinds.ts';
import {
  asTenantOwner,
  daysAgo,
  endedAt,
  indexOf,
  plantIndexRow,
  plantPlanned,
  plantTest,
  plantUnits,
  tenantEvents,
  tenantTotals,
  unitCounts,
} from '../experiments/planted-tests.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.experiments.tenant-tick';

/** One id in all three tenants: a delete that forgets the tenant would reach B's and C's units. */
const OLD = newId();
/** One id again: a slice or a total that forgets the tenant would reach B's and C's rows. */
const DUE = newId();
/** Seen 40 days ago, so their results (14 days) are due. */
const DUE_UNITS: readonly PlannedUnit[] = (['a', 'a', 'b', 'b'] as const).map((version, i) => ({
  unit: `visitor:due-${i}`,
  seenAt: daysAgo(40),
  version,
  stage: 1,
}));
/** Units in the total of `a` before the run. */
const COUNTED = 7;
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
  await plantTest(t, { id: DUE, kind: measuredKinds().tenant.key, startedAt: daysAgo(41) });
  await plantPlanned(t, DUE, DUE_UNITS);
  await asTenantOwner(
    t,
    `insert into tenant.experiment_totals
       (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
     values ($1::uuid, $2::uuid, 'booked_14d', 1, 'a', 'units', $3, 0, 0, 0)`,
    [tenantId, DUE, COUNTED],
  );
}

const holdsUnits = async (tenantId: string) => (await unitCounts(where(tenantId)))[OLD] ?? 0;
/** Version, units and hits of each total, and how many verdicts are kept. */
const figuresOf = async (tenantId: string) => [
  ...(await tenantTotals(where(tenantId), DUE)).map(({ version, n, hits }) => [version, n, hits]),
  (await tenantEvents(where(tenantId), DUE)).length,
];
const indexed = async (tenantId: string) =>
  (await indexOf(tenantId))[running.get(tenantId) as string]?.state;

export const jobs: JobInputs = {
  'experiments.tenant-tick': {
    setup: async ({ b, c }) => {
      useMeasuredKinds();
      answerMeasured(
        DUE_UNITS.map(({ unit }) => unit),
        () => 1,
      );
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
        figures: await Promise.all([a, b, c].map(({ tenantId }) => figuresOf(tenantId))),
      };
      const untouched = [['a', COUNTED, 0], 0];
      const expected = {
        units: [0, 3, 3],
        index: ['running', 'draft', 'draft'],
        figures: [[['a', COUNTED + 2, 2], ['b', 2, 2], 1], untouched, untouched],
      };
      if (JSON.stringify(found) !== JSON.stringify(expected)) {
        throw new Error(`experiments.tenant-tick: of A, B and C is left ${JSON.stringify(found)}`);
      }
      return {
        units: await unitCounts(where(a.tenantId)),
        index: await indexOf(a.tenantId),
        totals: await tenantTotals(where(a.tenantId), DUE),
      };
    },
  },
};
