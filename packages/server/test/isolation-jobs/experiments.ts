// The isolation entry of the hourly job `experiments.tenant-tick` (TAB1S08, TAB2S07b; README.md of this folder).
// A schedule runs it with no event, so the events name A (an empty payload) and B's and C's tenant and
// test; the job reads nothing of them. A, B and C hold the same kinds of row: a test that ended 60 days
// ago with units, under one id in all three; a running test with a unit, and its index row, which is
// behind and says `draft`; a test, again under one id, whose winner is in use and wanted back, with the
// record of its apply; and a running test whose kind measures, with four due units and a total, under one
// id and the same names of units in all three. The run of A deletes the units of A's old test, puts A's
// index row right, takes A's winner back, adds A's results to A's total and keeps A's verdict; `produced`
// shows this, and that B and C are as they were (the index is a platform table, and what a kind puts back
// is its own, so both are looked at here and not only by the case).
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { registerTenantApply } from '@erp/server/experiments';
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
import { pricedKind } from '../experiments/priced-kinds.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.experiments.tenant-tick';

/** One id in all three tenants: a delete that forgets the tenant would reach B's and C's units. */
const OLD = newId();
/** One id in all three as well: a return that forgets the tenant would reach B's and C's winners. */
const WATCHED = newId();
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
/** The tenants whose winner the kind was asked to take back. */
const takenBack: string[] = [];

/** The world's tenants are in the database `main`. */
const where = (tenantId: string): Pick<TestTenant, 'tenantId' | 'target'> => ({
  tenantId,
  target: 'tenant',
});

/** The kind of the watched tests; it keeps nothing, and says for whom it was asked. */
function watchedKind(): string {
  const key = pricedKind('tenant');
  registerTenantApply(key, {
    apply: () => Promise.reject(new Error('nothing is put into use here')),
    undo: async ({ tenantId }) => {
      takenBack.push(tenantId);
      return 'done';
    },
  });
  return key;
}
let kind = '';

async function plantWatched(tenantId: string): Promise<void> {
  const t = where(tenantId);
  await plantTest(t, {
    ...{ id: WATCHED, kind, subject: 's', state: 'watching', winner: 'b' },
    ...{ watchFrom: daysAgo(1), returnWanted: 'price_floor' },
  });
  await asTenantOwner(
    t,
    `insert into tenant.experiment_applies
       (tenant_id, id, test_id, kind, subject, version, before, after, by, reason)
     values ($1::uuid, $2::uuid, $3::uuid, $4, 's', 'b', '"first"', '"second"', 'ai', 'planted')`,
    [tenantId, newId(), WATCHED, kind],
  );
}
const watchedState = async (tenantId: string) => {
  const [row] = await asTenantOwner<{ state: string; undone: boolean }>(
    where(tenantId),
    `select e.state, a.undone_at is not null as undone
       from tenant.experiments e
       join tenant.experiment_applies a on a.tenant_id = e.tenant_id and a.test_id = e.id
      where e.tenant_id = $1::uuid and e.id = $2::uuid`,
    [tenantId, WATCHED],
  );
  return row?.undone ? `${row.state}, undone` : row?.state;
};

async function plant(tenantId: string): Promise<void> {
  const t = where(tenantId);
  await plantTest(t, { ...endedAt(daysAgo(60)), id: OLD });
  await plantUnits(t, OLD, 3);
  const id = await plantTest(t);
  await plantUnits(t, id);
  await plantIndexRow(tenantId, id, 'draft');
  running.set(tenantId, id);
  await plantWatched(tenantId);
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
/** Version, units and hits of each total, and the events: a verdict is kept, a list was checked. */
const figuresOf = async (tenantId: string) => [
  ...(await tenantTotals(where(tenantId), DUE)).map(({ version, n, hits }) => [version, n, hits]),
  (await tenantEvents(where(tenantId), DUE)).map(({ event }) => event).sort(),
];
const indexed = async (tenantId: string) =>
  (await indexOf(tenantId))[running.get(tenantId) as string]?.state;

export const jobs: JobInputs = {
  'experiments.tenant-tick': {
    setup: async ({ b, c }) => {
      kind = watchedKind();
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
        watched: await Promise.all([a, b, c].map(({ tenantId }) => watchedState(tenantId))),
        takenBack: takenBack.map((id) => id === a.tenantId),
        figures: await Promise.all([a, b, c].map(({ tenantId }) => figuresOf(tenantId))),
      };
      const untouched = [['a', COUNTED, 0], []];
      const expected = {
        units: [0, 3, 3],
        index: ['running', 'draft', 'draft'],
        watched: ['ended, undone', 'watching', 'watching'],
        takenBack: [true],
        figures: [
          [
            ['a', COUNTED + 2, 2],
            ['b', 2, 2],
            ['rechecked', 'verdict'],
          ],
          untouched,
          untouched,
        ],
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
