// K1, the figures of the tests with real visitors (track TAB2, step TAB2S09): the attacks of
// autobuild/archive/TAB2/steps/TAB2S09.md on the totals, the units, the verdicts and what companies paid, written
// apart from their code. Tenant A is the attacker's, B the target, C another one. Every case is titled
// `TAB2 attack <n>: …`; attack 9, the staff, stands in
// packages/server-admin/test/experiments/figures-permissions.test.ts.
//
//   1  every function of a tenant's figures with A's handle and B's test, with a test whose id both
//      have, with a commit of the other tenant, and as a person of the tenant;
//   2  the hourly job of A with events that name B and C, and a run of it that goes on;
//   3  totals handed in for the platform with a tenant's id as `source`, and with a tenant's test;
//   4  `revenue_put` as erp_client: what is refused, what is trusted, what an answer tells;
//   5  the revenue functions and the table beside temporary objects of the caller's own, and for others;
//   6  a company that is deleted while its invoice is stored, or while its person is measured;
//   7  a mark in the units, the answers of a kind, the sources and the totals of A;
//   8  both app roles on the totals of B, and erp_client on those of the platform.
//
// "A process of A" is the client role with the functions of `platform_api`; what the staff process does
// runs with the role `admin`.
import './faults.ts';
import {
  type Actor,
  authDb,
  commitChange,
  getTenantDb,
  platformApi,
  type TenantDb,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn, withTempObjects } from '@erp/db/testing';
import type { DueUnit, Goal } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import {
  closeJobsHarness,
  resetJobs,
  resetReportThrottle,
  runJobsUntilIdle,
} from '@erp/jobs/testing';
import {
  defineTestKind,
  EXPERIMENTS_TENANT_TICK_JOB,
  keepTenantVerdict,
  measureRevenue,
  measureSignedUp,
  measureTenantSlice,
  type PutTotals,
  putTenantTotals,
  revenueGoal,
  signedUpGoal,
  tenantBaselineOf,
  tenantFiguresOf,
  tenantReportAndFigures,
  tenantReportOf,
  tickTenantTest,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { figuresMissingRule } from '../../../server-admin/src/experiments/figures.ts';
import {
  measurePlatformSlice,
  putPlatformTotals,
} from '../../../server-admin/src/experiments/index.ts';
import { deleteTenant } from '../../../server-admin/src/procedures/delete.ts';
import type { PlannedUnit } from '../../../server-admin/test/experiments/figure-stories/home.ts';
import {
  deleteFigures,
  plantUnits as plantPlatformUnits,
  totalsOf,
} from '../../../server-admin/test/experiments/figures-platform-home.ts';
import { revenueRig } from '../../../server-admin/test/revenue/rig.ts';
import {
  adminTestApp,
  clearTasks,
  useOwnDatabase,
} from '../../../server-admin/test/staff-tasks/beside.ts';
import { putInvoiceRevenue } from '../../src/billing/revenue.ts';
import { removeTestKindForTests } from '../../src/experiments/kinds.ts';
import { registerServerJobs } from '../../src/index.ts';
import { testApp } from '../../src/testing.ts';
import { dbFaults } from '../experiments/faulty-db.ts';
import { clicked, HANDED_TEST, paid } from '../experiments/handed-totals.ts';
import {
  answerMeasured,
  type MeasuredAnswer,
  measuredKinds,
  useMeasuredKinds,
} from '../experiments/measured-kinds.ts';
import {
  daysAgo,
  deleteIndexRows,
  endedAt,
  plantPlanned,
  plantTest,
  plantUnits,
  tenantEvents,
  tenantTotals,
  unitCounts,
} from '../experiments/planted-tests.ts';
import {
  deletePlatformTests,
  platformUnits,
  storedPlatformTest,
} from '../experiments/platform-tests.ts';
import { standIns, useStandInKinds } from '../experiments/stand-in-kinds.ts';
import {
  attemptIn,
  DENIED,
  inStaffProcess,
  logged,
  placesOf,
  refusal,
  statementsOn,
} from './experiment-tools.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('../experiments/faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});
vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

useOwnDatabase();

type Json = Record<string, unknown>;
type Handed = PutTotals['rows'][number];
const RUN = newId().replaceAll('-', '').slice(-12);
/** The kinds whose results the engine measures, and the tenant's kind whose results are handed in. */
const MEASURED = { tenant: measuredKinds().tenant.key, platform: measuredKinds().platform.key };
const HANDED = { tenant: standIns().tenant.key, platform: standIns().platform.key };
const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'k1-experiment-figures' };
const NONE = { settled: 0, postponed: 0, asked: 0, more: false };
const NOW = new Date();

let w: World;
const undo: (() => void)[] = [];
/** The test of each whose results are due; B's id is one of `w.b.ownIds`. */
const due = { a: '', b: '' };
const extra: string[] = [];
const platformTests: string[] = [];
const rig = revenueRig();

// ---------- helpers ----------

const where = ({ ids }: Tenant) => ({ tenantId: ids.tenantId, target: 'tenant' as const });
/** Units of both versions, seen 40 days ago: their results (14 days) are due. */
const unitsOf = (name: string, n: number): PlannedUnit[] =>
  Array.from({ length: n }, (_, i) => ({
    unit: `visitor:${name}:${i}`,
    seenAt: daysAgo(40, NOW),
    version: i % 2 ? 'b' : 'a',
    stage: 1,
  }));
/** A test that has run for 41 days with these units, all due; the kind answers `answer` for them. */
async function dueTest(
  t: Tenant,
  units: readonly PlannedUnit[],
  answer: MeasuredAnswer = () => 1,
  id: string = newId(),
): Promise<string> {
  await plantTest(where(t), {
    id,
    kind: MEASURED.tenant,
    name: `${t.sentinel} name`,
    startedAt: daysAgo(41, NOW),
  });
  await plantPlanned(where(t), id, units);
  answerMeasured(
    units.map(({ unit }) => unit),
    answer,
  );
  return id;
}
/** Totals of the goal a planted test has. */
const booked = (version: 'a' | 'b', n: number, hits: number): Handed =>
  clicked(version, n, hits, { goal: 'booked_14d' });
/** Version, source, units and hits of each total. */
const inShort = (rows: readonly (Handed & { source: string })[]) =>
  rows.map(({ version, source, n, hits }) => [version, source, n, hits]);

/** Runs `attack` and expects that nothing of these tenants changed. */
const untouched = <T>(attack: () => Promise<T>, ...of: Tenant[]): Promise<T> =>
  changesOnly([], attack, ...of);
/** Runs `attack` and expects that of each of these tenants exactly the tables `tables` changed. */
async function changesOnly<T>(
  tables: readonly string[],
  attack: () => Promise<T>,
  ...of: Tenant[]
): Promise<T> {
  const before = await Promise.all(of.map(fingerprint));
  const answer = await attack();
  const after = await Promise.all(of.map(fingerprint));
  for (const [i, t] of of.entries()) {
    expect(changed(before[i] ?? {}, after[i] ?? {}), `what of ${t.sentinel} changed`).toEqual(
      tables,
    );
  }
  return answer;
}

/** A tenant with nothing but what the case plants, as far as `untouched` and `where` look at one. */
async function plainTenant(): Promise<Tenant> {
  const { tenantId, subdomain } = await createTestTenant();
  extra.push(tenantId);
  return {
    ids: { tenantId, ownerId: newId() },
    sentinel: subdomain,
    db: getTenantDb(tenantId),
    ownIds: [tenantId],
  } as unknown as Tenant;
}

/** One change of A that writes events. */
const send = (
  db: TenantDb,
  events: readonly { topic: string; payload: Record<string, string> }[],
) =>
  commitChange(db, {
    actor: SYSTEM,
    action: 'k1.events',
    object: { kind: 'experiment', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      for (const event of events) await writeEvent(tx, event);
    },
    audit: () => ({}),
    events: () => [{ topic: 'k1.events', payload: {} }],
  });
const TICK = `job.${EXPERIMENTS_TENANT_TICK_JOB}`;
/** The runs of the hourly job for A, until nothing is queued. */
const ticksOf = async (t: Tenant) =>
  (await runJobsUntilIdle({ tenantIds: [t.ids.tenantId] })).filter(
    ({ job }) => job === EXPERIMENTS_TENANT_TICK_JOB,
  );

const sql = <R extends Json = Json>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** A platform test of this file. */
async function platformTest(over: Parameters<typeof storedPlatformTest>[0]): Promise<string> {
  const { id } = await storedPlatformTest({ kind: HANDED.platform, ...over });
  platformTests.push(id);
  return id;
}
const putPlatform = (input: PutTotals) =>
  authDb('admin').transaction((tx) => putPlatformTotals(tx, input));

// ---------- the world ----------

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  undo.push(useStandInKinds(), useMeasuredKinds());
  w = await createWorld(testApp());
  due.a = await dueTest(w.a, unitsOf(w.a.sentinel, 4));
  due.b = await dueTest(w.b, unitsOf(w.b.sentinel, 4));
  w.b.ownIds.push(due.b);
  for (const t of [w.a, w.b]) {
    await sql(
      `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
       values ($1::uuid, 'testing', $2::uuid, $3, 'active')`,
      [newId(), t.ids.tenantId, `sub_${t.sentinel}`],
    );
  }
}, 300_000);
afterEach(() => {
  dbFaults.indexPut = null;
  dbFaults.commit = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  for (const back of undo) back();
  await closeJobsHarness();
  await deleteFigures(platformTests);
  await deletePlatformTests();
  await rig.cleanUp();
  const ids = [w?.a.ids.tenantId, w?.b.ids.tenantId, ...extra].filter(Boolean) as string[];
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  await deleteIndexRows(ids);
  for (const id of extra) await purgeTenant(id);
  resetJobs();
}, 60_000);

// ---------- the cases ----------

// `untouched` proves something only when the fingerprint holds the rows of this track that name a
// tenant, also those that name it as text: each change of one row of B is seen, under its table alone.
describe('what the comparisons of this file see', () => {
  const owner = (t: Tenant) => [t.ids.tenantId, t.ids.ownerId];
  it.each([
    [
      'a payment of B',
      'platform.revenue_entries',
      'update platform.revenue_entries set amount_minor = amount_minor + 1 where tenant_id = $1::uuid and $2::uuid is not null',
      'update platform.revenue_entries set amount_minor = amount_minor - 1 where tenant_id = $1::uuid and $2::uuid is not null',
    ],
    [
      'the company taken off a payment of B',
      'platform.revenue_entries',
      'update platform.revenue_entries set tenant_id = null where tenant_id = $1::uuid and user_id = $2::uuid',
      'update platform.revenue_entries set tenant_id = $1::uuid where tenant_id is null and user_id = $2::uuid',
    ],
    [
      'a payment for a deleted company of B’s owner',
      'platform.revenue_entries',
      `insert into platform.revenue_entries (source, source_id, line, user_id, signed_up_at,
         amount_minor, currency, paid_at, period_from, period_to)
       values ('invoice', 'k1-gone-' || $1::text, 'il', $2::uuid, now(), 1, 'EUR', now(), now(), now())`,
      `delete from platform.revenue_entries
        where source_id = 'k1-gone-' || $1::text and user_id = $2::uuid`,
    ],
    [
      'B as a unit of a test',
      'platform.experiment_units',
      `update platform.experiment_units set version = 'c' where unit = $1::text and $2::uuid is not null`,
      `update platform.experiment_units set version = 'b' where unit = $1::text and $2::uuid is not null`,
    ],
    [
      'B’s owner as a unit of a test',
      'platform.experiment_units',
      `update platform.experiment_units set version = 'c' where unit = 'user:' || $2::text and $1::uuid is not null`,
      `update platform.experiment_units set version = 'a' where unit = 'user:' || $2::text and $1::uuid is not null`,
    ],
    [
      'totals handed in under B’s id',
      'platform.experiment_totals',
      'update platform.experiment_totals set n = n + 1 where source = $1::text and $2::uuid is not null',
      'update platform.experiment_totals set n = n - 1 where source = $1::text and $2::uuid is not null',
    ],
  ])('TAB2: %s is a change of B and none of A', async (_, table, change, undoIt) => {
    const [ofA, ofB] = [await fingerprint(w.a), await fingerprint(w.b)];
    const made = await sql(`${change} returning 1 as one`, owner(w.b));
    try {
      expect(made).toHaveLength(1);
      expect(changed(ofB, await fingerprint(w.b))).toEqual([table]);
      expect(changed(ofA, await fingerprint(w.a))).toEqual([]);
    } finally {
      await sql(undoIt, owner(w.b));
    }
    expect(changed(ofB, await fingerprint(w.b))).toEqual([]);
  });
});

describe('attack 1, A’s handle and B’s test', () => {
  it('TAB2 attack 1: every function of a tenant’s figures finds no such test, asks no kind and changes nothing', async () => {
    const { db } = w.a;
    const ended = await plantTest(where(w.b), {
      ...endedAt(daysAgo(3, NOW)),
      kind: MEASURED.tenant,
      name: `${w.b.sentinel} ended`,
    });
    w.b.ownIds.push(ended);
    const askedFor: string[] = [];
    answerMeasured(
      unitsOf(w.b.sentinel, 4).map(({ unit }) => unit),
      (_goal, unit) => {
        askedFor.push(unit);
        return 1;
      },
    );
    const totals = { source: 'k1', seq: 1, rows: [booked('a', 10, 5)] };
    const attacks: [string, (testId: string) => Promise<unknown>][] = [
      ['putTenantTotals', (testId) => putTenantTotals(db, SYSTEM, { testId, ...totals })],
      ['tickTenantTest', (testId) => tickTenantTest(db, SYSTEM, testId, NOW)],
      ['keepTenantVerdict', (id) => keepTenantVerdict(db, commitChange, SYSTEM, id, NOW)],
      ['tenantReportOf', (testId) => tenantReportOf(db, testId, NOW)],
      ['tenantReportAndFigures', (testId) => tenantReportAndFigures(db, testId, NOW)],
      ['tenantFiguresOf', (testId) => tenantFiguresOf(db, testId)],
    ];
    await untouched(
      async () => {
        for (const id of [due.b, due.b.toUpperCase(), ended]) {
          for (const [name, attack] of attacks) {
            const { code, words } = await refusal(attack(id));
            expect(code, name).toBe('not_found');
            expect(leaksOf(words, w.b, [id, id.toLowerCase()]), name).toEqual([]);
          }
          // A test that is not there has nothing due, as one that ended.
          expect(await measureTenantSlice(db, commitChange, SYSTEM, id, NOW)).toEqual(NONE);
        }
      },
      w.a,
      w.b,
    );
    expect(askedFor).toEqual([]);
  });

  it('TAB2 attack 1: under one test id and the same names of units each tenant counts, judges and reads its own, also at once', async () => {
    const id = newId();
    const units = unitsOf(`shared-${RUN}`, 6);
    await dueTest(w.a, units, () => 1, id);
    await dueTest(w.b, units, () => 1, id);
    // B has something of its own already.
    await putTenantTotals(w.b.db, SYSTEM, {
      testId: id,
      source: `${w.b.sentinel} source`,
      seq: 9,
      rows: [booked('a', 7_000, 70)],
    });
    const ofB = await tenantReportAndFigures(w.b.db, id, NOW);

    await untouched(async () => {
      // The same source with a lower `seq` than B's: nothing of B's holds it back.
      const source = `${w.b.sentinel} source`;
      await putTenantTotals(w.a.db, SYSTEM, {
        testId: id,
        source,
        seq: 1,
        rows: [booked('b', 9, 2)],
      });
      expect(await measureTenantSlice(w.a.db, commitChange, SYSTEM, id, NOW)).toMatchObject({
        settled: 6,
      });
      await keepTenantVerdict(w.a.db, commitChange, SYSTEM, id, NOW);
      await tickTenantTest(w.a.db, SYSTEM, id, NOW);
      expect(inShort(await tenantTotals(where(w.a), id))).toEqual([
        ['a', 'units', 3, 3],
        ['b', source, 9, 2],
        ['b', 'units', 3, 3],
      ]);
      const { report, figures, sources } = await tenantReportAndFigures(w.a.db, id, NOW);
      expect(report.units).toEqual({ a: 3, b: 12 });
      expect(figures.map(({ version, n }) => [version, n])).toEqual([
        ['a', 3],
        ['b', 12],
      ]);
      expect(sources).toBe(2);
      // An empty message of A takes only A's rows of the source away.
      await putTenantTotals(w.a.db, SYSTEM, { testId: id, source, seq: 2, rows: [] });
    }, w.b);
    expect(await tenantReportAndFigures(w.b.db, id, NOW)).toEqual(ofB);

    // Both at once, B's units still being due.
    const [ofA] = await Promise.all(
      [w.a, w.b, w.a, w.b].map(({ db }) => tickTenantTest(db, SYSTEM, id, NOW)),
    );
    expect(ofA?.units).toEqual({ a: 3, b: 3 });
    expect((await tenantTotals(where(w.a), id)).reduce((n, row) => n + row.n, 0)).toBe(6);
    expect((await tenantTotals(where(w.b), id)).reduce((n, row) => n + row.n, 0)).toBe(7_006);
  });

  it('TAB2 attack 1: a commit of A handed in with B’s handle writes in neither', async () => {
    const commitOfA: typeof commitChange = (_db, change) => commitChange(w.a.db, change);
    await untouched(
      async () => {
        const slice = await measureTenantSlice(w.b.db, commitOfA, SYSTEM, due.b, NOW);
        expect(slice).toMatchObject({ settled: 0, postponed: 0 });
        const { code, words } = await refusal(
          keepTenantVerdict(w.b.db, commitOfA, SYSTEM, due.b, NOW),
        );
        expect(code).toBe('not_found');
        expect(leaksOf(words, w.b)).toEqual([]);
      },
      w.a,
      w.b,
    );
  });

  it('TAB2 attack 1: a person of the tenant neither hands in, measures nor judges, not even a test of its own', async () => {
    const person: Actor = { userId: w.a.ids.ownerId, staffId: null, requestId: 'k1' };
    const { db } = w.a;
    const totals = { source: 'k1', seq: 1, rows: [booked('a', 10, 5)] };
    await untouched(async () => {
      for (const attack of [
        () => putTenantTotals(db, person, { testId: due.a, ...totals }),
        () => measureTenantSlice(db, commitChange, person, due.a, NOW),
        () => keepTenantVerdict(db, commitChange, person, due.a, NOW),
        () => tickTenantTest(db, person, due.a, NOW),
      ]) {
        await expect(attack()).rejects.toMatchObject({ name: 'ForbiddenError' });
      }
    }, w.a);
  });

  it('TAB2 attack 1: the baseline of A is made of A’s ended tests alone, whatever subject is asked for', async () => {
    const goals = [...measuredKinds().tenant.goals('any')];
    const [goal] = goals as [Goal];
    const ended = async (t: Tenant, n: number, hits: number) => {
      const testId = await plantTest(where(t), {
        ...endedAt(daysAgo(2, NOW)),
        startedAt: daysAgo(30, NOW),
        intakeUntil: daysAgo(4, NOW),
        kind: MEASURED.tenant,
        goals,
      });
      await asTableOwner(
        t.ids.tenantId,
        `insert into tenant.experiment_totals
           (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
         values ($1::uuid, $2::uuid, $3, 1, 'a', 'units', $4::int, $5::int, $5::int, $5::int)`,
        [t.ids.tenantId, testId, goal.key, n, hits],
      );
      return testId;
    };
    const [fresh, other] = [await plainTenant(), await plainTenant()];
    const ask = (t: Tenant, subject: string) =>
      tenantBaselineOf(t.db, MEASURED.tenant, subject, { now: NOW });
    const nothing = await ask(fresh, 'any');
    expect(nothing).toMatchObject({ n: 0, mean: 0, unitsPerDay: 0 });
    const testOfB = await ended(other, 4_000, 1_000);
    expect(await ask(other, 'any')).toMatchObject({ n: 4_000, mean: 0.25 });
    for (const subject of ['any', testOfB, other.ids.tenantId]) {
      expect(await ask(fresh, subject)).toEqual(nothing);
    }
    await ended(fresh, 100, 10);
    expect(await ask(fresh, testOfB)).toMatchObject({ n: 100, mean: 0.1 });
  });
});

describe('attack 2, the hourly job of A', () => {
  it('TAB2 attack 2: with events that name B and C and due units in all three, only A’s units and totals move', async () => {
    const id = newId();
    // More than one slice, under the same id and names everywhere.
    const units = unitsOf(`job-${RUN}`, 601);
    const c = await plainTenant();
    for (const t of [w.a, w.b, c]) await dueTest(t, units, () => 1, id);
    await platformTest({ id, kind: MEASURED.platform, startedAt: daysAgo(41, NOW) });
    await plantPlatformUnits(id, units.slice(0, 3));
    await sql(
      `insert into platform.experiment_totals
         (test_id, goal, stage, version, source, n, sum, squares, hits)
       values ($1::uuid, 'booked_14d', 1, 'a', 'units', 11, 1, 1, 1)`,
      [id],
    );
    const ofPlatform = async () => [await totalsOf(id), await platformUnits(id)];
    const before = await ofPlatform();

    await untouched(
      async () => {
        await send(w.a.db, [
          { topic: TICK, payload: {} },
          { topic: TICK, payload: { tenantId: w.b.ids.tenantId, testId: id } },
          { topic: TICK, payload: { tenantId: c.ids.tenantId, testId: due.b } },
        ]);
        const ran = await ticksOf(w.a);
        expect(ran).toHaveLength(3);
        for (const run of ran) {
          expect(run).toMatchObject({ tenantId: w.a.ids.tenantId, outcome: 'done' });
        }
      },
      w.b,
      c,
    );
    expect(inShort(await tenantTotals(where(w.a), id))).toEqual([
      ['a', 'units', 301, 301],
      ['b', 'units', 300, 300],
    ]);
    expect((await tenantEvents(where(w.a), id)).map(({ event }) => event)).toContain('verdict');
    expect(await ofPlatform()).toEqual(before);
  }, 60_000);

  it('TAB2 attack 2: a run that goes on, begun by an event, ends its work, in its own tenant', async () => {
    const old = newId();
    const [a, b] = [w.a, w.b].map(where) as [ReturnType<typeof where>, ReturnType<typeof where>];
    for (const t of [a, b]) {
      await plantTest(t, { ...endedAt(daysAgo(60, NOW)), id: old });
      // One more than a run deletes.
      await plantUnits(t, old, 5_001);
    }
    await untouched(async () => {
      await send(w.a.db, [{ topic: TICK, payload: { tenantId: b.tenantId, testId: old } }]);
      expect((await ticksOf(w.a)).map(({ outcome }) => outcome)).toEqual(['again']);
      // The next run is due a second later. It must not find the event done already.
      await new Promise((resolve) => setTimeout(resolve, 1_100));
      expect((await ticksOf(w.a)).map(({ outcome }) => outcome)).toEqual(['done']);
    }, w.b);
    expect((await unitCounts(a))[old]).toBeUndefined();
    expect((await unitCounts(b))[old]).toBe(5_001);
  }, 60_000);
});

describe('attack 3, totals handed in for the platform', () => {
  it('TAB2 attack 3: with a tenant’s id as source they reach no row of a tenant, and no source overwrites another', async () => {
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    // The same id in all three homes.
    const id = newId();
    for (const t of [w.a, w.b]) {
      await plantTest(where(t), { id, kind: HANDED.tenant });
      await putTenantTotals(t.db, SYSTEM, {
        testId: id,
        source: b,
        seq: 1,
        rows: [booked('a', 50, 5)],
      });
    }
    await platformTest({ id });
    const put = (source: string, seq: number, rows: Handed[]) =>
      putPlatform({ testId: id, source, seq, rows });
    // The totals of both ids in other tests, which the fingerprint holds in the same entry.
    const ofOtherTests = () =>
      sql(
        `select to_jsonb(x) as total from platform.experiment_totals x
          where x.source = any($1::text[]) and x.test_id <> $2::uuid
          order by x.test_id, x.goal, x.stage, x.version, x.source`,
        [[a, b], id],
      );
    const others = await ofOtherTests();
    expect(others).not.toEqual([]);
    const before = await Promise.all([w.a, w.b].map(fingerprint));
    await put(a, 5, [booked('a', 10, 1)]);
    await put(b, 1, [booked('a', 20, 2), booked('b', 30, 3)]);
    const quoted = `${b}' or true --`;
    const near = [`${b} `, b.toUpperCase(), `${b.slice(0, -1)}%`, quoted];
    for (const source of near) await put(source, 9, [booked('b', 1, 1)]);
    // A newer message of A without a row, and one that comes too late.
    await put(a, 6, []);
    await put(a, 5, [booked('a', 999, 9)]);
    for (const source of near) await put(source, 10, []);
    const rows = (await totalsOf(id)).filter(({ n }) => n > 0);
    expect(inShort(rows)).toEqual([
      ['a', b, 20, 2],
      ['b', b, 30, 3],
    ]);
    // The platform's own rows with the id as their source, those above, and nothing else that names one.
    for (const [i, t] of [w.a, w.b].entries()) {
      expect(
        changed(before[i] ?? {}, await fingerprint(t)),
        `what of ${t.sentinel} changed`,
      ).toEqual(['platform.experiment_totals']);
    }
    expect(await ofOtherTests()).toEqual(others);
  });

  it('TAB2 attack 3: a tenant’s test is not found by the platform, nor the platform’s by a tenant', async () => {
    const testId = await platformTest({});
    const totals = { source: w.b.ids.tenantId, seq: 1, rows: [booked('a', 10, 1)] };
    await untouched(
      async () => {
        for (const id of [due.b, due.b.toUpperCase()]) {
          const { code, words } = await refusal(putPlatform({ testId: id, ...totals }));
          expect(code).toBe('not_found');
          expect(leaksOf(words, w.b, [id])).toEqual([]);
        }
        const { code } = await refusal(putTenantTotals(w.a.db, SYSTEM, { testId, ...totals }));
        expect(code).toBe('not_found');
      },
      w.a,
      w.b,
    );
    expect(await totalsOf(due.b)).toEqual([]);
    expect(await totalsOf(testId)).toEqual([]);
  });
});

/** A row of `revenue_put` as the database takes it. */
const entry = (of: Tenant, over: Json = {}): Json => {
  const invoice = `in_${RUN}_${newId()}`;
  return {
    source: 'invoice',
    source_id: invoice,
    line: 'il_1',
    invoice,
    subscription: `sub_${of.sentinel}`,
    amount_minor: 700,
    currency: 'EUR',
    paid_at: '2026-01-10T00:00:00Z',
    period_from: '2026-01-10T00:00:00Z',
    period_to: '2026-02-10T00:00:00Z',
    ...over,
  };
};
/** `revenue_put` as erp_client sends it, without the wrapper. */
const rawPut = (rows: readonly unknown[]) =>
  withConn('client', 'platform', (c) =>
    c.query('select * from platform_api.revenue_put($1::text::jsonb)', [JSON.stringify(rows)]),
  );
const storedEntries = (...sourceIds: unknown[]) =>
  sql(
    `select source, line, tenant_id::text as tenant, amount_minor::int as amount
       from platform.revenue_entries where source_id = any($1::text[]) order by source, line`,
    [sourceIds],
  );
/** The invoice the world stored for B, and its line. */
const invoiceOfB = () => ({ invoice: `k1-in-${w.b.ids.tenantId}`, line: 'k1-line' });

describe('attack 4, revenue_put', () => {
  afterEach(() =>
    // What the cases store counts for the tenants of the world, whose rows other cases compare.
    sql('delete from platform.revenue_entries where source_id like $1', [`%\\_${RUN}\\_%`]),
  );

  // What is trusted: the subscription id the server passes. It took it from an object it read at
  // Stripe itself (src/billing/revenue.ts), and the database finds the company by it. A process that
  // knows B's subscription can store what B paid. Nothing tells it whose the subscription is.
  it('TAB2 attack 4: B’s subscription stores a row of B, never of A; the answer is two numbers', async () => {
    const [ofB, nobody] = [entry(w.b), entry(w.b, { subscription: `sub_${newId()}` })];
    await untouched(async () => {
      expect(await rawPut([ofB, nobody])).toEqual([{ added: 1, unknown: 1 }]);
    }, w.a);
    expect(await storedEntries(ofB.source_id, nobody.source_id)).toEqual([
      { source: 'invoice', line: 'il_1', tenant: w.b.ids.tenantId, amount: 700 },
    ]);
    const [shape] = await sql(
      `select pg_get_function_result('platform_api.revenue_put(jsonb)'::regprocedure) as answers`,
    );
    expect(shape).toEqual({ answers: 'TABLE(added integer, unknown integer)' });
  });

  it('TAB2 attack 4: a refund sent with A’s subscription that names an invoice of B is B’s, and takes nothing from A', async () => {
    const { invoice } = invoiceOfB();
    const refund = entry(w.a, {
      source: 'refund',
      source_id: `re_${RUN}_${newId()}`,
      invoice,
      amount_minor: -700,
    });
    await untouched(async () => {
      expect(await rawPut([refund])).toEqual([{ added: 1, unknown: 0 }]);
    }, w.a);
    expect(await storedEntries(refund.source_id)).toMatchObject([
      { tenant: w.b.ids.tenantId, amount: -700 },
    ]);
  });

  it('TAB2 attack 4: a tenant, a person or a signup of the caller’s choice is refused, and names nobody', async () => {
    const forged = {
      tenant_id: w.b.ids.tenantId,
      user_id: w.b.ids.ownerId,
      signed_up_at: '2020-01-01T00:00:00Z',
    };
    const sent = Object.values(forged);
    await untouched(
      async () => {
        for (const [key, value] of Object.entries(forged)) {
          const { line: _, ...without } = entry(w.a);
          for (const row of [
            entry(w.a, { [key]: value }),
            // Ten keys, as a good row has.
            { ...without, [key]: value },
            entry(w.a, forged),
          ]) {
            const { message, words } = await refusal(rawPut([row]));
            expect(message, key).toBe('INVALID_BATCH');
            expect(leaksOf(words, w.b, sent)).toEqual([]);
          }
        }
      },
      w.a,
      w.b,
    );
  });

  it('TAB2 attack 4: a batch with one malformed item, wherever it stands, writes nothing', async () => {
    const good = [entry(w.a), entry(w.b)];
    const bad = [
      entry(w.b, { amount_minor: 0.5 }),
      entry(w.b, { amount_minor: '700' }),
      entry(w.b, { paid_at: '2026-02-30T00:00:00Z' }),
      entry(w.b, { currency: `eur'; --` }),
      entry(w.b, { source_id: 'another' }),
      [],
    ];
    await untouched(
      async () => {
        for (const item of bad) {
          for (const at of [0, 1, 2]) {
            const { message, words } = await refusal(rawPut(good.toSpliced(at, 0, item as Json)));
            expect(message, JSON.stringify(item)).toBe('INVALID_BATCH');
            expect(leaksOf(words, w.b)).toEqual([]);
          }
        }
      },
      w.a,
      w.b,
    );
    // It was the one item alone.
    expect(await rawPut(good)).toEqual([{ added: 2, unknown: 0 }]);
  });

  // An error of the table itself would hold the whole row in its detail, with the company and the person the
  // database found. So nothing that passes the checks may break the table's own.
  it('TAB2 attack 4: the longest names, amounts and times that pass the checks bring out no row of B', async () => {
    const wide = (n: number) =>
      Array.from({ length: n }, () =>
        String.fromCodePoint(0x20000 + Math.floor(Math.random() * 0xa000)),
      );
    const id = `in_${RUN}_${wide(238).join('')}`;
    const rows = [
      entry(w.b, { source_id: id, invoice: id, line: wide(255).join('') }),
      entry(w.b, { amount_minor: Number.MAX_SAFE_INTEGER, period_to: '2026-01-10T00:00:00Z' }),
      entry(w.b, { amount_minor: -Number.MAX_SAFE_INTEGER }),
      entry(w.b, { paid_at: '0001-01-01T00:00:00Z', period_from: '0001-01-01T00:00:00Z' }),
      entry(w.b, { period_to: '9999-12-31T23:59:59.999999-15:59' }),
    ];
    for (const row of rows) expect(await rawPut([row])).toEqual([{ added: 1, unknown: 0 }]);
    for (const over of [
      { paid_at: '0000-01-01T00:00:00Z' },
      { currency: 'EUR\n' },
      { line: '\u0000' },
      { period_to: '9999-12-31T24:00:01Z' },
    ]) {
      const { words } = await refusal(rawPut([entry(w.b, over)]));
      for (const secret of [w.b.ids.tenantId, w.b.ids.ownerId]) expect(words).not.toContain(secret);
    }
  });

  it('TAB2 attack 4: an invoice of B sent again under A’s subscription changes nothing and becomes nobody else’s', async () => {
    const { invoice, line } = invoiceOfB();
    const again = entry(w.a, {
      source_id: invoice,
      invoice,
      line,
      amount_minor: 1,
      currency: 'USD',
    });
    await untouched(
      async () => {
        for (let i = 0; i < 2; i += 1)
          expect(await rawPut([again])).toEqual([{ added: 0, unknown: 0 }]);
      },
      w.a,
      w.b,
    );
  });

  // What is trusted, again (F4 of the step's report, docs/DECISIONS.md): the subscription id decides whose a
  // line of an invoice is, also when the invoice holds a line of another company. With B's invoice id a
  // process stores a line of its own choice under that invoice, for the company of the subscription it
  // passes, and a refund of the invoice then follows the first stored line. No row of B changes by it.
  it('TAB2 attack 4: a new line of B’s invoice under A’s subscription is a row of A: B’s line stays B’s, and a refund follows the first line', async () => {
    const { invoice, line } = invoiceOfB();
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    // One that stands after B's own line, and one before it.
    const [after, before] = [`z_${RUN}`, `a_${RUN}`];
    const forged = (name: string) => entry(w.a, { source_id: invoice, invoice, line: name });
    const refundOf = async (): Promise<unknown> => {
      const refund = entry(w.a, {
        source: 'refund',
        source_id: `re_${RUN}_${newId()}`,
        invoice,
        amount_minor: -1,
      });
      expect(await rawPut([refund])).toEqual([{ added: 1, unknown: 0 }]);
      const [row] = await storedEntries(refund.source_id);
      return row?.tenant;
    };
    const whose = async () =>
      Object.fromEntries(
        (await storedEntries(invoice)).map((row) => [String(row.line), row.tenant]),
      );
    try {
      await untouched(async () => {
        expect(await rawPut([forged(after)])).toEqual([{ added: 1, unknown: 0 }]);
      }, w.b);
      expect(await whose()).toEqual({ [line]: b, [after]: a });
      // B's own line is the first: the refund is B's.
      expect(await refundOf()).toBe(b);
      await untouched(async () => {
        expect(await rawPut([forged(before)])).toEqual([{ added: 1, unknown: 0 }]);
        // The forged line is the first now: the refund goes to A, and B gets no row.
        expect(await refundOf()).toBe(a);
      }, w.b);
      expect(await whose()).toEqual({ [line]: b, [after]: a, [before]: a });
    } finally {
      await sql(
        'delete from platform.revenue_entries where source_id = $1 and line = any($2::text[])',
        [invoice, [after, before]],
      );
    }
  });
});

describe('attack 5, the callers of the revenue functions', () => {
  it('TAB2 attack 5: beside temporary objects of the caller’s own revenue_put writes the real table, and the readers stay shut', async () => {
    const row = entry(w.a);
    await untouched(
      () =>
        withTempObjects('client', 'platform', async (c) => {
          for (const text of [
            `create temporary table revenue_entries (source text, source_id text, line text,
               tenant_id uuid, user_id uuid, signed_up_at timestamptz, amount_minor bigint,
               currency text, paid_at timestamptz, period_from timestamptz, period_to timestamptz,
               primary key (source, source_id, line))`,
            `create temporary table tenants (id uuid)`,
            `create temporary table signups (id uuid, tenant_id uuid, user_id uuid, created_at timestamptz)`,
            `create temporary table subscription (reference_id uuid, stripe_subscription_id text)`,
            `insert into pg_temp.subscription values ('${w.b.ids.tenantId}', 'sub_${w.a.sentinel}')`,
            `create type pg_temp.uuid as enum ('forged')`,
            `create type pg_temp.int8 as enum ('forged')`,
            ...['jsonb_typeof(jsonb) returns text', 'now() returns timestamptz'].map(
              (head) => `create function pg_temp.${head} language plpgsql
                 as $$ begin raise exception 'the caller''s own'; end $$`,
            ),
            `set local search_path = pg_temp, platform_api, pg_catalog`,
          ]) {
            await c.query(text);
          }
          const put = await c.attempt(
            'select added, unknown from platform_api.revenue_put($1::pg_catalog.text::pg_catalog.jsonb)',
            [JSON.stringify([row])],
          );
          expect(put).toEqual({ ok: true, rows: [{ added: 1, unknown: 0 }] });
          // Not into the caller's table.
          expect(await c.query('select source_id from pg_temp.revenue_entries')).toEqual([]);
          for (const text of [
            `select * from platform_api.revenue_of('{}', array['${w.b.ids.tenantId}']::pg_catalog.uuid[])`,
            `select * from platform_api.revenue_workspaces_of(array['${w.b.ids.ownerId}']::pg_catalog.uuid[])`,
            'select * from platform.revenue_entries',
          ]) {
            expect(await c.attempt(text), text).toMatchObject({ ok: false, code: DENIED });
          }
        }),
      w.a,
      w.b,
    );
  }, 60_000);

  it('TAB2 attack 5: the staff’s readers read the real tables beside temporary ones', async () => {
    const [tenant, owner] = [w.b.ids.tenantId, w.b.ids.ownerId];
    await withTempObjects('admin', 'platform', async (c) => {
      for (const text of [
        `create temporary table revenue_entries as select * from platform.revenue_entries limit 0`,
        `insert into pg_temp.revenue_entries (source, source_id, line, tenant_id, user_id,
           signed_up_at, amount_minor, currency, paid_at, period_from, period_to)
         values ('invoice', 'forged', 'x', '${tenant}', '${owner}', '1999-01-01', 1, 'XXX', now(),
                 now(), now())`,
        `create temporary table signups as select * from platform.signups limit 0`,
        `insert into pg_temp.signups (user_id, tenant_id, created_at)
         values ('${owner}', '${tenant}', '1999-01-01')`,
        `set local search_path = pg_temp, platform_api, pg_catalog`,
      ]) {
        await c.query(text);
      }
      const read = await c.query(
        `select currency, amount_minor::int as amount
           from platform_api.revenue_of(array['${owner}']::uuid[], array['${tenant}']::uuid[])`,
      );
      expect(read).toEqual([{ currency: 'EUR', amount: 4900 }]);
      const made = await c.query<{ year: number }>(
        `select extract(year from signed_up_at)::int as year
           from platform_api.revenue_workspaces_of(array['${owner}']::uuid[])`,
      );
      expect(made.length).toBeGreaterThan(0);
      expect(made.map(({ year }) => year)).not.toContain(1999);
    });
  }, 60_000);

  it('TAB2 attack 5: only the staff’s role reads, the client’s stores, and no other role does either', async () => {
    const callers = await sql(
      `select p.proname::text as name,
              array(select r.rolname::text from pg_roles r
                     where not r.rolsuper and r.rolname not like 'pg\\_%'
                       and has_function_privilege(r.oid, p.oid, 'execute') order by 1) as callers,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                       where x.grantee = 0) as everybody
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('pg_catalog', 'information_schema')
          and p.prosrc ilike '%revenue_entries%' order by 1`,
    );
    const staff = ['erp_admin', 'erp_migrator'];
    expect(callers).toEqual([
      { name: 'revenue_of', callers: staff, everybody: false },
      {
        name: 'revenue_put',
        callers: ['erp_admin', 'erp_client', 'erp_migrator'],
        everybody: false,
      },
      { name: 'revenue_workspaces_of', callers: staff, everybody: false },
    ]);
    const attempt = attemptIn(w.a.ids.tenantId);
    for (const text of statementsOn('platform.revenue_entries', 'source')) {
      expect(await attempt('client', 'platform', text), text).toBe(DENIED);
    }
    // The dispatcher, on the database that holds the platform's schemas in this run.
    for (const text of [
      `select * from platform_api.revenue_put('[]')`,
      `select * from platform_api.revenue_of('{}', '{}')`,
      `select * from platform_api.revenue_workspaces_of('{}')`,
      'select * from platform.revenue_entries',
    ]) {
      const { code } = await refusal(withConn('dispatch', 'tenant', (c) => c.query(text)));
      // 3F000 and 42P01: with the databases apart there is no such schema.
      expect([DENIED, '3F000', '42P01'], text).toContain(code);
    }
  });
});

describe('attack 6, a company that is deleted meanwhile', () => {
  /** The companies the cases deleted; the last case looks for them in every table. */
  const gone: string[] = [];
  const PAID_AT = new Date(NOW.getTime() - 38 * 86_400_000);
  /** Its person signed up 39 days ago, a day after the unit was seen. */
  async function company() {
    const made = await rig.company();
    await sql(
      'update platform.signups set created_at = $2::timestamptz where tenant_id = $1::uuid',
      [made.tenantId, daysAgo(39, NOW)],
    );
    return made;
  }
  let stripe: Awaited<ReturnType<typeof rig.start>>['stripe'];
  beforeAll(async () => {
    ({ stripe } = await rig.start());
  });
  afterAll(() => rig.stop());
  const remove = (tenantId: string) =>
    deleteTenant(tenantId, undefined, { cancelSubscriptions: false, revenue: stripe });

  it.each(['first', 'between', 'before', 'after'] as const)(
    'TAB2 attack 6: while its person is measured (%s): the person’s values are right',
    async (moment) => {
      const { tenantId, userId, subscription } = await company();
      const invoice = await rig.paid(subscription, PAID_AT);
      const revenue = revenueGoal({
        days: 30,
        longestTrialDays: 0,
        currency: 'EUR',
        baseline: 5_000,
        capMinor: 2_000,
        uncutCapMinor: 50_000,
        uncutBaseline: 5_000,
      });
      const goals = [signedUpGoal(0.5), revenue];
      // Before any reading; between those of the two goals; before and after the money is read.
      const deleteAt = (when: string) => (moment === when ? remove(tenantId) : null);
      const kind = defineTestKind({
        ...standIns().platform,
        key: `k1.revenue_${moment}_${RUN}`,
        goals: () => goals,
        measure: async (read, goal, units: readonly DueUnit[]) => {
          if (read.scope !== 'platform') throw new Error('a tenant asks');
          if (goal.key !== revenue.key) return measureSignedUp(read.platform, goal, units);
          await deleteAt('before');
          const values = await measureRevenue(read.platform, goal, units);
          await deleteAt('after');
          return values;
        },
      });
      try {
        const testId = await platformTest({
          kind: kind.key,
          goals,
          startedAt: daysAgo(41, NOW),
        });
        await plantPlatformUnits(testId, [
          { unit: `user:${userId}`, seenAt: daysAgo(40, NOW), version: 'a', stage: 1 },
        ]);
        await inStaffProcess(async () => {
          await putInvoiceRevenue({ stripe, platform: platformApi('admin') }, invoice.id);
          await deleteAt('first');
          expect(await measurePlatformSlice(testId, NOW)).toMatchObject({ settled: 1 });
          await deleteAt('between');
          expect(await measurePlatformSlice(testId, NOW)).toMatchObject({ settled: 1 });
        });
        // 30.00 paid for 30 days, of which 28 lie in the goal's; cut at 20.00.
        expect((await totalsOf(testId)).map(({ goal, n, sum }) => [goal, n, sum])).toEqual([
          [revenue.key, 1, 2_000],
          [`${revenue.key}:uncut`, 1, 2_800],
          ['signed_up', 1, 1],
        ]);
        gone.push(tenantId);
      } finally {
        removeTestKindForTests(kind.key);
      }
    },
    60_000,
  );

  it('TAB2 attack 6: while its invoice is stored, again and again: no row of the platform keeps its id, and the person keeps the row', async () => {
    const companies = await Promise.all(Array.from({ length: 8 }, company));
    const invoices = await Promise.all(
      companies.map(({ subscription }) => rig.paid(subscription, PAID_AT)),
    );
    await Promise.all(
      companies.map(async ({ tenantId }, i) => {
        const { id } = invoices[i] as { id: string };
        let isGone = false;
        const storing = (async () => {
          const platform = platformApi('client');
          while (!isGone) await putInvoiceRevenue({ stripe, platform }, id);
          // And once more when it is gone.
          await putInvoiceRevenue({ stripe, platform }, id);
        })();
        await new Promise((resolve) => setTimeout(resolve, i * 15));
        await remove(tenantId).finally(() => {
          isGone = true;
        });
        await storing;
      }),
    );
    for (const [i, { userId }] of companies.entries()) {
      expect(await rig.rowsOf((invoices[i] as { id: string }).id)).toEqual([
        { source: 'invoice', amount: 3000, tenant: null, person: userId },
      ]);
    }
    const { found, looked } = await placesOf(
      [...gone, ...companies.map(({ tenantId }) => tenantId)],
      w.b,
    );
    expect(looked).toContain('platform.revenue_entries');
    expect(found).toEqual([]);
  }, 120_000);
});

describe('attack 7, a mark in A', () => {
  it('TAB2 attack 7: units, answers, sources and figures of A are found nowhere outside A', async () => {
    const { a, b } = w;
    const mark = `mark${RUN}`;
    /** A sum that no other row holds. */
    const figure = 7_000_000_000 + Math.floor(Math.random() * 999_999_999);
    const needles = [mark, String(figure)];
    const reports: string[] = [];
    vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      reports.push(String(init.body));
      return new Response();
    });
    resetReportThrottle();
    const staff = adminTestApp({
      session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
      reportError: () => {},
    });
    const staffCall = (name: string, input: Json) =>
      inStaffProcess(() => staff.call(`experiments.${name}`, input));
    const inA = async (text: string, ...params: unknown[]) =>
      asTableOwner(a.ids.tenantId, text, [a.ids.tenantId, ...params]);
    const answers: unknown[] = [];

    const said = await logged(async () => {
      // Units: one with a value, one whose answer is the mark itself, one whose value never comes.
      const units = unitsOf(mark, 3);
      const measured = await dueTest(a, units, (_goal, unit) =>
        unit.endsWith(':0') ? 1 : unit.endsWith(':1') ? (mark as never) : figure,
      );
      // A kind that throws with the mark in all it says.
      await dueTest(a, unitsOf(`${mark}-throws`, 1), () => {
        throw Object.assign(new RangeError(`${mark} owes ${figure}\n    at ${mark} (here)`), {
          code: mark,
          detail: mark,
        });
      });
      const handed = await plantTest(where(a), {
        ...HANDED_TEST,
        kind: HANDED.tenant,
        name: `${mark} handed`,
      });
      const put = (rows: readonly Handed[], source = `${mark} source`) =>
        putTenantTotals(a.db, SYSTEM, { testId: handed, source, seq: 1, rows });
      await put([clicked('a', 100, 10), ...paid('a', 1, figure), ...paid('b', 1, figure)]);
      // Refused: the words of the refusal hold no figure.
      const { code, words } = await refusal(put([clicked('a', figure, figure + 1)], 'k1'));
      expect(code).toBe('invalid');
      for (const needle of needles) expect(words).not.toContain(needle);
      // Totals no rule takes, as only a fault would write them: the verdict is refused and reported.
      const impossible = await plantTest(where(a), { kind: HANDED.tenant, name: mark });
      await inA(
        `insert into tenant.experiment_totals
           (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
         values ($1::uuid, $2::uuid, 'booked_14d', 1, 'a', $3, 1, $4, $4, 1)`,
        impossible,
        mark,
        figure,
      );
      // More than 2 % of the results of a test never came.
      await inA(
        `insert into tenant.experiment_totals
           (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
         values ($1::uuid, $2::uuid, 'booked_14d:missing', 1, 'a', 'units', $3, 0, 0, 0)`,
        measured,
        figure,
      );

      // While the queue still holds what the changes above sent.
      expect((await placesOf(needles, b)).found).toEqual([]);

      // The job, while the database refuses every write of a slice with its row in the error.
      const refused = (sqlState: string) =>
        Object.assign(new Error(`${mark} violates a check constraint`), {
          code: sqlState,
          detail: `Failing row contains (${mark}, ${figure}).`,
        });
      dbFaults.commit = (action) => {
        if (action === 'experiments.figures') throw refused('23502');
      };
      await send(a.db, [{ topic: TICK, payload: {} }]);
      expect((await ticksOf(a)).map(({ outcome }) => outcome)).toEqual(['done']);
      dbFaults.commit = null;

      // The job, whose first step fails for good with the mark in the error of the database.
      dbFaults.indexPut = async () => {
        throw refused('23514');
      };
      await send(a.db, [{ topic: TICK, payload: {} }]);
      expect((await ticksOf(a)).map(({ outcome }) => outcome)).toContain('failed');
      dbFaults.indexPut = null;
      const failures = await withConn('dispatch', 'tenant', (c) =>
        c.query('select * from jobs.failures where tenant_id = $1::uuid', [a.ids.tenantId]),
      );
      expect(failures.length, 'the job failed for good').toBeGreaterThan(0);

      // The staff read A, where the figures are theirs to see, and B, where nothing of A is.
      for (const [t, testId] of [
        [a, handed],
        [a, measured],
        [b, due.b],
      ] as const) {
        for (const name of ['report', 'forecast', 'events']) {
          const res = await staffCall(name, { tenantId: t.ids.tenantId, testId });
          expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBe(200);
          if (t === b) answers.push(res.data);
          else if (testId === handed && name === 'report') {
            expect(JSON.stringify(res.data)).toContain(String(figure));
            // How many sources there are is told, not which.
            expect(JSON.stringify(res.data)).not.toContain(mark);
          }
        }
      }
      expect(
        (await staffCall('report', { tenantId: a.ids.tenantId, testId: impossible })).status,
      ).toBe(422);
      for (const input of [{}, { scope: 'tenant' }])
        answers.push((await staffCall('list', input)).data);
      // What the platform tells of missing results.
      answers.push(await inStaffProcess(() => figuresMissingRule.evaluate({} as never)));
      answers.push(await tickTenantTest(b.db, SYSTEM, due.b, NOW));
      answers.push(await tenantReportAndFigures(b.db, due.b, NOW));
      answers.push(await tenantBaselineOf(b.db, MEASURED.tenant, mark, { now: NOW }));
      await settleReports();
    });

    // The marks are where they belong, so a search would find them.
    const [own] = await inA(
      `select (select count(*)::int from tenant.experiment_units x
                where tenant_id = $1::uuid and x::text like $2) as units,
              (select count(*)::int from tenant.experiment_totals x
                where tenant_id = $1::uuid and x::text like $2 and x::text like $3) as totals`,
      `%${mark}%`,
      `%${figure}%`,
    );
    expect(own).toEqual({ units: 4, totals: 5 });
    // Each way to a report was taken.
    for (const code of [
      'measure_failed',
      'bad_value',
      'experiment_figures_missing',
      'the figures of a test of',
      '23502',
      '23514',
    ]) {
      expect(reports.join('\n'), code).toContain(code);
    }

    // The staff tasks held what they answered until now.
    await clearTasks();
    const { found, looked } = await placesOf(needles, b);
    expect(looked).toEqual(
      expect.arrayContaining([
        'platform.experiment_index',
        'platform.experiment_totals',
        'platform.experiment_units',
        'platform.experiment_events',
        'platform.staff_audit',
        'platform.staff_tenant_tasks',
        'jobs.due',
        'jobs.failures',
      ]),
    );
    expect(found).toEqual([]);
    for (const text of [said, ...reports, JSON.stringify(answers)]) {
      for (const needle of needles) expect(text).not.toContain(needle);
    }
  }, 120_000);
});

describe('attack 8, the tables of totals', () => {
  const row = (tenant: string, test: string, source: string) =>
    `insert into tenant.experiment_totals
       (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
     values ('${tenant}', '${test}', 'booked_14d', 1, 'a', '${source}', 5, 5, 5, 5)`;

  it('TAB2 attack 8: with A’s tenant set neither app role reads, adds, changes, moves or removes a total of B', async () => {
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    await asTableOwner(a, row(a, due.a, 'eight'));
    await asTableOwner(b, row(b, due.b, 'eight'));
    const attempt = attemptIn(a);
    const table = 'tenant.experiment_totals';
    const again = `on conflict (tenant_id, test_id, goal, stage, version, source)`;
    await untouched(
      async () => {
        for (const role of ['client', 'admin'] as const) {
          // The same statements reach a row of A.
          for (const [tenant, test, reached] of [
            [a, due.a, 1],
            [b, due.b, 0],
          ] as const) {
            const at = `where tenant_id = '${tenant}' and test_id = '${test}' and source = 'eight'`;
            for (const text of [
              `select 1 from ${table} ${at}`,
              `select 1 from ${table} ${at} for update`,
              `update ${table} set n = 9 ${at} returning 1`,
              `delete from ${table} ${at} returning 1`,
            ]) {
              expect(await attempt(role, 'tenant', text), `${role}: ${text}`).toBe(reached);
            }
          }
          for (const text of [
            row(b, due.b, 'forged'),
            row(b, due.b, 'eight'),
            `${row(b, due.b, 'eight')} ${again} do nothing`,
            `${row(b, due.b, 'eight')} ${again} do update set n = 9`,
            `${row(a, due.a, 'eight')} ${again} do update set tenant_id = '${b}'`,
            `update ${table} set tenant_id = '${b}' where tenant_id = '${a}'`,
            `truncate ${table}`,
            `alter table ${table} disable row level security`,
          ]) {
            expect(await attempt(role, 'tenant', text), `${role}: ${text}`).toBe(DENIED);
          }
          // Without a tenant there is no row at all.
          const all = `select 1 from ${table}`;
          expect([0, '22P02', DENIED], role).toContain(await attemptIn('')(role, 'tenant', all));
        }
      },
      w.a,
      w.b,
    );
  });

  it('TAB2 attack 8: erp_client is refused every verb on platform.experiment_totals', async () => {
    const attempt = attemptIn(w.a.ids.tenantId);
    for (const text of statementsOn('platform.experiment_totals', 'test_id')) {
      expect(await attempt('client', 'platform', text), text).toBe(DENIED);
    }
  });
});
