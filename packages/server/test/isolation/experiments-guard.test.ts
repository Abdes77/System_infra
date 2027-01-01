// K1, the brake of the tests with real visitors (track TAB3, step TAB3S13): the attacks 20 to 33 of
// autobuild/steps/TAB3S13.md on what puts a version into use and takes it back, written apart from its
// code. Tenant A is the attacker's, B the target. Every case is titled `TAB3 attack <n>: …`; attack 29,
// the staff, stands in packages/server-admin/test/experiments/permissions.test.ts.
//
//  20  `experiment_touch` with tenants and tests that do not belong together;
//  21  `experiment_touch_counts` with every swap;
//  22  `experiment_policy` tells nothing of who, why or before;
//  23  every function of tenant-arm.ts, tenant-apply.ts and tenant-watch.ts with A's handle and B's ids;
//  24  one kind and one subject in both tenants: use, undo, closing and the kept answers;
//  25  a mark in A's versions, facts, `before`, `after`, reason and subject is found nowhere outside A;
//  26  the hourly job of A beside B and C, in every billing stage, and cut off in the middle;
//  27  closing: A and B lose and keep the feature at once;
//  28  the rights of the database roles, and who `by` says it is;
//  30  the restore and the deletion of A;
//  31  totals for somebody else's test, 32 at the wrong time, 33 a forged report.
//
// What a test is about here is a row by kind, tenant and subject in a table of the software tests. Only
// the role `admin` may write it, so whatever puts something into use runs with that role. Every attack with
// figures has its control: the same figures on the tenant's own test do move it.
import './faults.ts';
import {
  type Actor,
  authDb,
  type Change,
  commitChange,
  getTenantDb,
  platformApi,
  RESTORE_SWAP_SQL,
  restoreStagePut,
  TENANT_TABLES,
  type TenantDb,
  type TenantWriteTx,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature, purgeTenant, withConn } from '@erp/db/testing';
import { drawArm, type VersionKey } from '@erp/experiments';
import { jobByName, settleReports } from '@erp/jobs';
import {
  closeJobsHarness,
  resetJobs,
  resetReportThrottle,
  runJobsUntilIdle,
} from '@erp/jobs/testing';
import {
  type ApplyInput,
  applyTenantVersion,
  createTenantTest,
  declineTenantTest,
  EXPERIMENTS_TENANT_TICK_JOB,
  endTenantApplied,
  openTestOf,
  type PutTotals,
  purgeTenantUnits,
  putTenantTotals,
  readTenantTest,
  reportTouch,
  resendIndexRows,
  stopTenantTest,
  type TestRow,
  tenantArmFor,
  tenantArmsFor,
  tenantOff,
  tenantReportOf,
  tickTenantTest,
  undoTenantApply,
  waitTenantTest,
  watchTenantTest,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  EXPERIMENT_ALERT_STATEMENTS,
  experimentAppliedRule,
  experimentReturnedRule,
  experimentUndoBlockedRule,
  experimentWaitsRule,
} from '../../../server-admin/src/experiments/alerts.ts';
import {
  closeTenantTests,
  putPlatformTotals,
} from '../../../server-admin/src/experiments/index.ts';
import { purgeUnitsStep } from '../../../server-admin/src/experiments/steps/purge-units.ts';
import {
  experimentsPart,
  PLATFORM_TICK_STEPS,
  type PlatformTickStep,
} from '../../../server-admin/src/experiments/tick.ts';
import { deleteTenant } from '../../../server-admin/src/procedures/delete.ts';
import { putThing, swapFns, thingsOf } from '../../../server-admin/test/experiments/apply-kinds.ts';
import { goal } from '../../../server-admin/test/experiments/figure-stories/home.ts';
import {
  adminTestApp,
  clearTasks,
  useOwnDatabase,
} from '../../../server-admin/test/staff-tasks/beside.ts';
import { policySeamForTests } from '../../src/experiments/policy.ts';
import { returnTenantTest } from '../../src/experiments/tenant-apply.ts';
import { tenantTick } from '../../src/experiments/tenant-tick.ts';
import {
  confirmTenantTests,
  lookAtTenantTest,
  tell,
  tellBlocked,
  tenantPolicyNow,
} from '../../src/experiments/tenant-watch.ts';
import { registerServerJobs } from '../../src/index.ts';
import { testApp } from '../../src/testing.ts';
import { dbFaults } from '../experiments/faulty-db.ts';
import { jobContext } from '../experiments/job-context.ts';
import {
  asTenantOwner,
  changeTenantTest,
  daysAgo,
  deleteIndexRows,
  endedAt,
  indexOf,
  plantTest,
  plantUnits,
  tenantEvents,
} from '../experiments/planted-tests.ts';
import { deletePlatformTests, storedPlatformTest } from '../experiments/platform-tests.ts';
import { forgetPricedKinds, pricedKind, touchesOf } from '../experiments/priced-kinds.ts';
import type { Handed } from '../experiments/report-as-verdict.ts';
import {
  AI,
  actsAs,
  forgetStands,
  loose,
  mode,
  STAFF,
  type Stand,
  stand,
  thing,
  WINS,
} from '../experiments/tenant-things.ts';
import { B_WINS, B_WORSE_SINCE, fiveDays, NOBODY_WINS } from '../experiments/watched-figures.ts';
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
vi.setConfig({ testTimeout: 60_000 });
useOwnDatabase();

type Json = Record<string, unknown>;
const RUN = newId().replaceAll('-', '').slice(-12);
const NIL = '00000000-0000-0000-0000-000000000000';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'k1-experiments-guard' };
const LIMIT = 'price_floor';
const TICK = `job.${EXPERIMENTS_TENANT_TICK_JOB}`;

let w: World;
/** The kind of the tenants' tests, whose AI applies, and the one of the platform's. */
let kind: Stand;
let platformKind = '';
const extra: string[] = [];
const switched: string[] = [];

// ---------- helpers ----------

const where = ({ ids }: Tenant) => ({ tenantId: ids.tenantId, target: 'tenant' as const });
/** The handle of a process that may write what is in use. */
const dbOf = ({ ids }: Tenant): TenantDb => getTenantDb(ids.tenantId, 'admin');
const sql = <R extends Json = Json>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** A thing is one tenant's: the row of the stand-in names both. */
const place = (tenantId: string, subject: string) => `${tenantId}/${subject}`;
/** Things of the tenants as rows, each of its tenant alone. */
async function tenantStand(isOpen = true): Promise<Stand> {
  const one: Stand = await stand(
    { target: 'tenant' },
    {
      current: async (read, subject) => {
        if (read.scope !== 'tenant') throw new Error('a kind of a tenant reads the tenant');
        const [row] = await read.db.read((tx) =>
          tx.query<{ ref: string }>(
            'select ref from things_of_tests.in_use where kind = $1 and subject = $2',
            [one.key, place(read.tenantId, subject)],
          ),
        );
        return row ? thing(row.ref) : null;
      },
    },
    isOpen,
  );
  const real = swapFns(one.key, one.calls);
  const at = <T extends { subject: string }>(tx: TenantWriteTx, input: T): T => ({
    ...input,
    subject: place(tx.tenantId, input.subject),
  });
  one.over = {
    apply: (tx, input) => real.apply(tx, at(tx, input)),
    undo: (tx, input) => real.undo(tx, at(tx, input)),
    finish: (tx, input) => real.finish(tx, at(tx, input)),
  };
  return one;
}
const inUse = async (t: Tenant, subject: string, of = kind) =>
  (await thingsOf(of.key, 'tenant')).get(place(t.ids.tenantId, subject));
const put = (t: Tenant, subject: string, ref: string, of = kind) =>
  putThing(of.key, place(t.ids.tenantId, subject), ref, 'tenant');

interface One {
  t: Tenant;
  id: string;
  subject: string;
  kind: Stand;
}
/** A test of `t` over `old`, which is in use, `new` and `third`, that has run for five days; indexed. */
async function testOf(
  t: Tenant,
  {
    of = kind,
    isIndexed = true,
    ...over
  }: Partial<TestRow> & { of?: Stand; isIndexed?: boolean } = {},
): Promise<One> {
  const subject = over.subject ?? newId();
  const [list] = await sql<{ rev: number }>(
    'select limits_rev as rev from platform.experiment_kinds where kind = $1',
    [of.key],
  );
  const id = await plantTest(where(t), {
    ...{ kind: of.key, subject, limitsRev: list?.rev ?? 0 },
    versions: ['old', 'new', 'third'].map((ref, i) => ({
      ...loose(ref),
      key: 'abc'.charAt(i) as VersionKey,
    })),
    watchedUntil: new Date(Date.now() + HOUR).toISOString(),
    ...fiveDays(over),
  });
  await put(t, subject, 'old', of);
  if (isIndexed) await resendIndexRows(t.db, { since: new Date(0), limit: 500 });
  return { t, id, subject, kind: of };
}
const hand = ({ t, id }: One, rows: readonly Handed[], over: Partial<PutTotals> = {}, db = t.db) =>
  putTenantTotals(db, SYSTEM, { testId: id, source: 'k1', seq: 1, rows, ...over });
const use = (one: One, by = AI, over: Partial<ApplyInput> & Json = {}, db = dbOf(one.t)) => {
  const [actor, opts] = actsAs(by);
  const input = { kind: one.kind.key, subject: one.subject, testId: one.id, version: 'b' as const };
  return applyTenantVersion(db, actor, { ...input, reason: 'it won', ...opts, ...over });
};
const look = ({ t, id }: One, now = new Date()) => watchTenantTest(dbOf(t), SYSTEM, id, now);
const rowOf = async ({ t, id }: One) => (await readTenantTest(t.db, id)) as TestRow;
const names = async ({ t, id }: One) => (await tenantEvents(where(t), id)).map((e) => e.event);
const applyOf = async ({ t, id }: One): Promise<Json[]> =>
  asTenantOwner(
    where(t),
    'select * from tenant.experiment_applies where tenant_id = $1::uuid and test_id = $2::uuid',
    [t.ids.tenantId, id],
  );
/** The same with `new` in use, put there by the AI by figures that say so. */
async function watched(t: Tenant, over: Parameters<typeof testOf>[1] = {}) {
  const one = await testOf(t, over);
  await hand(one, B_WINS);
  return { ...one, applyId: (await use(one)).applyId };
}
const wantBack = async (one: One) =>
  changeTenantTest(where(one.t), one.id, {
    returnWanted: LIMIT,
    rev: (await rowOf(one)).rev + 1,
  });

/** All of a tenant that the comparisons of this file hold: its rows, those that name it, its things. */
const stateOf = async (t: Tenant, of: readonly Stand[]) => ({
  rows: await fingerprint(t),
  things: (await Promise.all(of.map(({ key }) => thingsOf(key, 'tenant')))).map((map) =>
    [...map].filter(([at]) => at.startsWith(t.ids.tenantId)),
  ),
});
/** Runs `attack` and expects that nothing of these tenants changed, and nothing they use. */
async function untouched<T>(attack: () => Promise<T>, ...of: Tenant[]): Promise<T> {
  const before = await Promise.all(of.map((t) => stateOf(t, [kind])));
  const answer = await attack();
  for (const [i, t] of of.entries()) {
    const after = await stateOf(t, [kind]);
    expect(changed(before[i]?.rows ?? {}, after.rows), `what of ${t.sentinel} changed`).toEqual([]);
    expect(after.things, `what ${t.sentinel} uses`).toEqual(before[i]?.things);
  }
  return answer;
}

/** A tenant with nothing but what the case plants, with the feature. */
async function plainTenant(): Promise<Tenant> {
  const { tenantId, subdomain } = await createTestTenant();
  extra.push(tenantId);
  await grantTenantFeature(tenantId, 'experiments.core');
  return {
    ids: { tenantId, ownerId: newId() },
    sentinel: subdomain,
    db: getTenantDb(tenantId),
    ownIds: [tenantId],
  } as unknown as Tenant;
}
const setFeature = (t: Tenant, on: boolean) =>
  sql(
    `insert into platform.tenant_overrides (tenant_id, features)
     values ($1::uuid, jsonb_build_object('experiments.core', $2::boolean))
     on conflict (tenant_id) do update
       set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
    [t.ids.tenantId, on],
  );
async function turn(t: Tenant, off: boolean): Promise<void> {
  const scope = `tenant:${t.ids.tenantId}`;
  switched.push(scope);
  await sql(
    `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
     values ($1, $2::uuid, $3, 'a case says so', $4::uuid)
     on conflict (scope) do update set off = excluded.off`,
    [scope, t.ids.tenantId, off, newId()],
  );
}

/** The hourly job of `t`, begun by an event for each of `named`, as a process that may write the things. */
async function jobOf(t: Tenant, named: readonly One[] = []) {
  await commitChange(t.db, {
    actor: SYSTEM,
    action: 'k1.events',
    object: { kind: 'experiment', id: t.ids.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await writeEvent(tx, { topic: TICK, payload: {} });
      for (const one of named) {
        const payload = { tenantId: one.t.ids.tenantId, testId: one.id };
        await writeEvent(tx, { topic: TICK, payload });
      }
    },
    audit: () => ({}),
    events: () => [{ topic: 'k1.events', payload: {} }],
  });
  const ran = await inStaffProcess(() => runJobsUntilIdle({ tenantIds: [t.ids.tenantId] }));
  return ran.filter(({ job }) => job === EXPERIMENTS_TENANT_TICK_JOB);
}

let ticks = 0;
const cursors = `k1grd_${RUN}`;
/** `purge-units` knows no kinds: it runs as of 1970, or it would take the units of another file. */
const STEPS = PLATFORM_TICK_STEPS.map(
  (step): PlatformTickStep =>
    step === purgeUnitsStep
      ? { ...step, run: (ctx) => step.run({ ...ctx, now: new Date(0) }) }
      : step,
);
/** One tick of the fleet part, in which every pass is due, over these tenants alone. */
const fleet = (...of: Tenant[]) => {
  ticks += 1;
  return inStaffProcess(() =>
    experimentsPart({ steps: STEPS }).run({
      now: new Date(),
      left: () => 60_000,
      cursorPrefix: `${cursors}_${ticks}`,
      tenantIds: of.map(({ ids }) => ids.tenantId),
    }),
  );
};
const staffCall = (procedure: string, input: Json) =>
  inStaffProcess(() =>
    adminTestApp({
      session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
      reportError: () => {},
    }).call(`experiments.${procedure}`, input),
  );

/** `experiment_touch` as a process of a tenant sends it, without the wrapper. */
const rawTouch = (
  test: string | null,
  tenant: string | null,
  { never = true, version = 'b', code = LIMIT, of = kind.key } = {},
) =>
  withConn('client', 'platform', async (c) => {
    const [row] = await c.query(
      `select platform_api.experiment_touch($1, $2::uuid, $3, $4, $5::bool, $6::uuid) as did`,
      [of, test, version, code, never, tenant],
    );
    return row?.did;
  });
const countsOf = (test: string) =>
  sql(
    `select kind, version, code, tenant_id::text as tenant, sum(count)::int as n
       from platform.experiment_touches where test_id = $1::uuid group by 1, 2, 3, 4 order by 1, 2, 3, 4`,
    [test],
  );
/** A test of the platform of two versions that runs, unless `over` says otherwise. */
async function platformTest(over: Partial<TestRow> = {}): Promise<string> {
  const id = newId();
  await storedPlatformTest({ id, kind: platformKind, ...over });
  return id;
}
/** All that is stored of it but its counts and units. */
const platformState = (id: string) =>
  sql(
    `select to_jsonb(e) as test,
            (select jsonb_agg(to_jsonb(v) order by v.at, v.id) from platform.experiment_events v
              where v.test_id = e.id) as events,
            (select jsonb_agg(to_jsonb(a)) from platform.experiment_applies a
              where a.test_id = e.id) as applies,
            (select jsonb_agg(to_jsonb(t)) from platform.experiment_totals t
              where t.test_id = e.id) as totals
       from platform.experiments e where e.id = $1::uuid`,
    [id],
  );

/** Totals written by the role of a tenant's process, past `putTenantTotals`. */
const rawTotals = ({ t, id }: One, rows: readonly Handed[], source: string) =>
  asClient(
    t,
    `insert into tenant.experiment_totals
       (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
     select $1::uuid, $2::uuid, r.goal, r.stage, r.version, $3, r.n, r.sum, r.squares, r.hits
       from jsonb_to_recordset($4::text::jsonb) as r(
         goal text, stage int, version text, n bigint, sum numeric, squares numeric, hits bigint)`,
    [t.ids.tenantId, id, source, JSON.stringify(rows)],
  );
const asClient = (t: Tenant, text: string, params: unknown[]) =>
  withConn('client', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.ids.tenantId]);
    await c.query(text, params);
    await c.query('commit');
  });

/** `B_WINS` for a test of two versions. */
const AB_WINS = B_WINS.filter(({ version }) => version !== 'c');

// ---------- the world ----------

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  w = await createWorld(testApp());
  kind = await tenantStand();
  platformKind = pricedKind('platform');
}, 300_000);
afterEach(() => {
  Object.assign(dbFaults, { indexPut: null, commit: null, change: null, touch: null });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await closeJobsHarness();
  await forgetStands();
  await deletePlatformTests();
  await forgetPricedKinds();
  await sql('delete from platform.experiment_switches where scope = any($1::text[])', [switched]);
  const ids = [w?.a.ids.tenantId, w?.b.ids.tenantId, ...extra].filter(Boolean) as string[];
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  await deleteIndexRows(ids);
  await sql('delete from platform.job_cursors where name like $1', [`${cursors}%`]);
  for (const id of extra) await purgeTenant(id);
  resetJobs();
}, 60_000);

// ---------- the cases ----------

describe('attack 20, a touch', () => {
  it('TAB3 attack 20: a tenant and a test that do not belong together are refused; nothing is counted, and nothing of B or of the platform moves', async () => {
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    const [ofA, ofB, seen] = [await testOf(w.a), await testOf(w.b), await watched(w.b)];
    const ofPlatform = await platformTest();
    const ids = [ofA.id, ofB.id, seen.id, ofPlatform, a, b, NIL];
    const counted = async () => (await Promise.all(ids.map(countsOf))).flat();
    const before = { counted: await counted(), platform: await platformState(ofPlatform) };
    await untouched(
      async () => {
        for (const never of [true, false]) {
          for (const [tenant, test, code] of [
            [b, ofA.id, 'TEST_TAKEN'],
            [a, ofB.id, 'TEST_TAKEN'],
            [a, seen.id, 'TEST_TAKEN'],
            [a, ofPlatform, 'TEST_TAKEN'],
            [a, b, 'TEST_TAKEN'],
            [a, NIL, 'TEST_TAKEN'],
            [newId(), ofB.id, 'TENANT_NOT_FOUND'],
            [newId(), ofPlatform, 'TENANT_NOT_FOUND'],
            [newId(), null, 'TENANT_NOT_FOUND'],
          ] as const) {
            const { message, words } = await refusal(rawTouch(test, tenant, { never }));
            expect(message, `${tenant} ${test}`).toBe(code);
            if (tenant === a && test !== b) expect(words).not.toContain(b);
            expect(leaksOf(words, w.b, [b])).toEqual([]);
          }
        }
      },
      w.a,
      w.b,
    );
    // Nil is the row of the platform's acts without a test, of every kind: only this file's is compared.
    const own = (rows: Json[]) => rows.filter((row) => row.kind === kind.key);
    expect(own(await counted())).toEqual(own(before.counted));
    expect(await platformState(ofPlatform)).toEqual(before.platform);
    // The pairs that belong together are counted, so each refusal above was one of the pair.
    for (const [one, tenant] of [
      [ofA, a],
      [ofB, b],
    ] as const) {
      expect(await rawTouch(one.id, tenant)).toBe('counted');
      expect(await countsOf(one.id)).toMatchObject([{ tenant, n: 1 }]);
      expect(await rowOf(one)).toMatchObject({ state: 'running', rev: 2 });
    }
  });

  it('TAB3 attack 20: a lie about a test of the platform brings back the version in use, or only counts', async () => {
    const watching = {
      state: 'watching',
      winner: 'b',
      watchFrom: new Date().toISOString(),
    } as const;
    const [runs, waits, back, over, plain] = [
      await platformTest(),
      await platformTest({ state: 'waits', winner: 'b' }),
      await platformTest(watching),
      await platformTest({
        ...{ state: 'ended', outcome: 'stopped', outcomeCode: 'by_hand' },
        endedAt: new Date().toISOString(),
      }),
      await platformTest(),
    ];
    const touch = (id: string, more = {}) => rawTouch(id, null, { of: platformKind, ...more });
    for (const id of [runs, waits]) {
      expect(await touch(id, { version: 'a' })).toBe('counted');
      expect(await touch(id)).toBe('dropped');
      const [{ test } = {}] = await platformState(id);
      const { stages, state } = test as { stages: { shares: Json }[]; state: string };
      expect(state).toBe(id === runs ? 'running' : 'waits');
      expect(stages.at(-1)?.shares).toEqual({ a: 10_000, b: 0 });
    }
    const [{ test: before } = {}] = await platformState(back);
    expect(await touch(back)).toBe('return_wanted');
    const [{ test: after, applies } = {}] = await platformState(back);
    const { rev, updated_at: _, return_wanted, ...rest } = after as Json;
    expect({ rev, return_wanted, applies }).toEqual({
      ...{ rev: 3, return_wanted: LIMIT, applies: null },
    });
    expect(before).toMatchObject(rest);
    for (const [id, more] of [
      [over, {}],
      [plain, { never: false }],
      [plain, { version: 'd' }],
    ] as const) {
      const still = await platformState(id);
      expect(await touch(id, more)).toBe('counted');
      expect(await platformState(id)).toEqual(still);
    }
  });

  it('TAB3 attack 20: the platform’s count never stands under a tenant or its test, so B’s own is counted', async () => {
    const b = w.b.ids.tenantId;
    const one = await testOf(w.b);
    await untouched(async () => {
      for (const never of [true, false]) {
        for (const test of [one.id, b]) {
          expect((await refusal(rawTouch(test, null, { never }))).message, test).toBe('TEST_TAKEN');
        }
      }
    }, w.b);
    expect(await rawTouch(one.id, b)).toBe('counted');
    expect(await rawTouch(null, b)).toBe('counted');
    expect(await countsOf(one.id)).toMatchObject([{ tenant: b, n: 1 }]);
    expect((await countsOf(b)).filter((row) => row.kind === kind.key)).toMatchObject([
      { tenant: b, n: 1 },
    ]);
  });

  it('TAB3 attack 20: an index row that claims a test of the platform for A does not hold up its brake', async () => {
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    for (const [never, did] of [
      [false, 'counted'],
      [true, 'dropped'],
    ] as const) {
      const id = await platformTest();
      // The index trusts a test id it does not know.
      expect(
        await platformApi('client').experiment_index_put(
          a,
          id,
          platformKind,
          'ended',
          'stopped',
          9,
        ),
      ).toBe(true);
      expect(await rawTouch(id, null, { never, of: platformKind })).toBe(did);
      for (const tenant of [a, b]) {
        expect((await refusal(rawTouch(id, tenant, { never }))).message).toBe('TEST_TAKEN');
      }
      expect(await countsOf(id)).toMatchObject([{ tenant: null, n: 1 }]);
    }
  });

  it('TAB3 attack 20: of a test whose index row is late the first owner keeps the row; the other’s count never grows it, and B’s version is out all the same', async () => {
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    const answer = { ok: false, code: LIMIT, kind: 'never' } as const;
    const report = async (one: One) =>
      reportTouch(
        { scope: 'tenant', db: dbOf(one.t) },
        { kind: kind.key, test: openTestOf(await rowOf(one), 'tenant'), key: 'b', answer },
        new Date(),
      );
    for (const first of [a, null]) {
      const late = await testOf(w.b, { isIndexed: false });
      // Nobody can know yet whose it is.
      expect(await rawTouch(late.id, first)).toBe('counted');
      dbFaults.indexPut = async () => {
        throw Object.assign(new Error('away'), { code: 'ECONNREFUSED' });
      };
      try {
        expect((await refusal(report(late))).code).toBe('TEST_TAKEN');
      } finally {
        dbFaults.indexPut = null;
      }
      expect(await countsOf(late.id)).toMatchObject([{ tenant: first, n: 1 }]);
      expect((await rowOf(late)).versions[1]).toMatchObject({ dropCode: LIMIT });
    }
    const late = await testOf(w.b, { isIndexed: false });
    expect(await rawTouch(late.id, b)).toBe('counted');
    for (const second of [a, null]) {
      expect((await refusal(rawTouch(late.id, second))).message).toBe('TEST_TAKEN');
    }
    expect(await countsOf(late.id)).toMatchObject([{ tenant: b, n: 1 }]);
  });
});

describe('attack 21, what was counted', () => {
  it('TAB3 attack 21: only the pair of tenant and test that belongs together is answered, and only counts', async () => {
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    const [ofA, ofB, ofPlatform] = [await testOf(w.a), await testOf(w.b), await platformTest()];
    await rawTouch(ofA.id, a, { code: 'of_a' });
    for (let i = 0; i < 2; i += 1) await rawTouch(ofB.id, b, { code: 'of_b' });
    await rawTouch(null, b, { code: 'of_none' });
    await rawTouch(ofPlatform, null, { of: platformKind, never: false });
    const ask = (tenant: string | null, test: string | null, since: string | null = '2000-01-01') =>
      withConn('client', 'platform', (c) =>
        c.query(
          'select * from platform_api.experiment_touch_counts($1::uuid, $2::uuid, $3::date)',
          [tenant, test, since],
        ),
      );
    expect(await ask(a, ofA.id)).toEqual([{ version: 'b', code: 'of_a', refused: '1' }]);
    expect(await ask(b, ofB.id)).toEqual([{ version: 'b', code: 'of_b', refused: '2' }]);
    for (const [tenant, test, since] of [
      [a, ofB.id],
      [b, ofA.id],
      [a, b],
      [a, a],
      [ofB.id, b],
      [null, ofB.id],
      [NIL, ofB.id],
      [newId(), ofB.id],
      [b, null],
      [a, ofPlatform],
      [null, ofPlatform],
      [NIL, ofPlatform],
      [b, ofB.id, '2999-01-01'],
      [b, ofB.id, null],
    ] as const) {
      expect(await ask(tenant, test, since), `${tenant} ${test}`).toEqual([]);
    }
  });
});

describe('attack 22, the mode and the limits', () => {
  it('TAB3 attack 22: experiment_policy says no name, no reason and no list of before, and a crafted kind reaches no other row', async () => {
    const key = pricedKind('tenant');
    const [who, before, reason] = [newId(), 987_654, `mark${RUN} reason`];
    await sql(
      `insert into platform.experiment_kinds (kind, mode, limits, limits_rev, rev, confirmed_at, confirmed_by)
       values ($1, 'ai_applies', '{"price_floor": 500}', 2, 3, now(), $2::uuid)`,
      [key, who],
    );
    await sql(
      `insert into platform.experiment_limit_history (kind, limits_rev, limits, by, reason)
       values ($1, 1, jsonb_build_object('price_floor', $2::int), $3::uuid, $4)`,
      [key, before, who, reason],
    );
    const ask = (asked: string | null) =>
      withConn('client', 'platform', (c) =>
        c.query('select * from platform_api.experiment_policy($1)', [asked]),
      );
    const isFamily = (row: Json) => String(row.kind).startsWith('family:');
    try {
      const rows = await ask(key);
      expect(rows.filter((row) => !isFamily(row))).toEqual([
        {
          ...{ kind: key, mode: 'ai_applies', limits: { price_floor: 500 } },
          ...{ limits_rev: 2, confirmed: true, rev: 3 },
        },
      ]);
      for (const asked of [
        null,
        '',
        '%',
        `${key.slice(0, -1)}%`,
        `${key.slice(0, -1)}_`,
        key.toUpperCase(),
        `${key} `,
        `${key}' or true --`,
        `${key}' union select kind, reason, limits, 1, true, 1 from platform.experiment_limit_history --`,
        'platform.experiment_limit_history',
      ]) {
        const answer = await ask(asked);
        expect(
          answer.filter((row) => !isFamily(row)),
          String(asked),
        ).toEqual([]);
        for (const secret of [who, String(before), reason, key]) {
          expect(JSON.stringify(answer)).not.toContain(secret);
        }
      }
      // No other function that a tenant's process may call reads the two tables.
      expect(
        await sql(
          `select p.proname::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname not in ('pg_catalog', 'information_schema')
              and (p.prosrc ilike '%experiment_kinds%' or p.prosrc ilike '%experiment_limit_history%')
              and has_function_privilege('erp_client', p.oid, 'execute')`,
        ),
      ).toEqual([{ name: 'experiment_policy' }]);
    } finally {
      await sql('delete from platform.experiment_limit_history where kind = $1', [key]);
    }
  });
});

describe('attack 23, A’s handle and B’s ids', () => {
  it('TAB3 attack 23: every function that applies, takes back, ends, waits, looks or confirms finds nothing of B', async () => {
    const db = dbOf(w.a);
    const [runs, seen] = [await testOf(w.b), await watched(w.b)];
    await hand(runs, B_WINS);
    const policy = (key: string) => tenantPolicyNow(key, w.a.ids.tenantId);
    const now = new Date();
    const codes = async (attacks: Record<string, () => Promise<unknown>>) => {
      const found: Json = {};
      for (const [name, attack] of Object.entries(attacks)) {
        const { code, words } = await refusal(attack());
        expect(leaksOf(words, w.b, []), name).toEqual([]);
        found[name] = code;
      }
      return found;
    };
    await untouched(
      async () => {
        for (const one of [runs, seen, { ...seen, id: seen.id.toUpperCase() }]) {
          const { id } = one;
          const winner = { id, kind: kind.key, winner: 'b' } as const;
          const found = await codes({
            applyByAi: () => use(one, AI, {}, db),
            applyByStaff: () => use(one, STAFF, {}, db),
            endTenantApplied: () => endTenantApplied(db, SYSTEM, id),
            waitTenantTest: () => waitTenantTest(db, SYSTEM, id, 'b'),
            declineTenantTest: () => declineTenantTest(db, SYSTEM, id),
            watchTenantTest: () => watchTenantTest(db, SYSTEM, id, now),
            lookAtTenantTest: () => lookAtTenantTest({ db, actor: SYSTEM, policy }, id, now),
          });
          expect(new Set(Object.values(found)), JSON.stringify(found)).toEqual(
            new Set(['not_found']),
          );
          for (const attack of [
            () => tell(w.a.ids.tenantId, winner, 'engine.worse'),
            () => tellBlocked(w.a.ids.tenantId, winner, '2000-01-01'),
          ]) {
            expect((await refusal(attack())).code).toBe('TEST_TAKEN');
          }
          expect(await confirmTenantTests({ db, actor: SYSTEM }, [{ id, limitsRev: 1 }], now)).toBe(
            0,
          );
        }
        // The id of B's apply, that of its test and that of B itself.
        for (const id of [seen.applyId, seen.id, w.b.ids.tenantId]) {
          const found = await codes({
            undoByStaff: () => undoTenantApply(db, actsAs(STAFF)[0], id, 'an attack'),
            undoBySystem: () => undoTenantApply(db, SYSTEM, id, 'attack'),
            returnTenantTest: () => returnTenantTest(db, SYSTEM, id, 'attack'),
          });
          expect(new Set(Object.values(found))).toEqual(new Set(['not_found']));
        }
      },
      w.a,
      w.b,
    );
    // With B's own handle each of the two moves.
    expect(await look(runs)).toBe('apply');
    expect(await undoTenantApply(dbOf(w.b), SYSTEM, seen.applyId, 'attack')).toBe('done');
  });

  it('TAB3 attack 23: which version B gives is not told to A, by B’s subject, test or stage', async () => {
    const one = await watched(w.b);
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    const ask = { kind: kind.key, subject: one.subject, unit: 'visitor:1', act: 'use' };
    await untouched(
      async () => {
        for (const stage of [undefined, 1, 2, 99]) {
          const more = stage === undefined ? {} : { stage };
          const arm = await tenantArmFor(dbOf(w.a), { ...ask, ...more, tenantId: a });
          expect(arm).toMatchObject({ testId: null, counts: null, stage: null, share: null });
          expect(JSON.stringify(arm)).not.toMatch(/new|third/);
          await expect(tenantArmFor(dbOf(w.a), { ...ask, ...more, tenantId: b })).rejects.toThrow(
            TypeError,
          );
        }
        const page = await tenantArmsFor(dbOf(w.a), { ...ask, tenantId: a });
        expect(page).toMatchObject({ testId: null, allowed: [], stages: [], newUnitsUntil: null });
        await expect(tenantArmsFor(dbOf(w.a), { ...ask, tenantId: b })).rejects.toThrow(TypeError);
      },
      w.a,
      w.b,
    );
    const own = await tenantArmFor(dbOf(w.b), { ...ask, tenantId: b });
    expect(own).toMatchObject({ testId: one.id });
  });

  it('TAB3 attack 23: a commit of B handed in with A’s handle, or of A with B’s, writes in neither', async () => {
    const subject = newId();
    const [ofA, ofB] = [await testOf(w.a, { subject }), await testOf(w.b, { subject })];
    const seen = await watched(w.b);
    // A thing of both that no test is about: staff may change it without one.
    const free = newId();
    for (const t of [w.a, w.b]) await put(t, free, 'old');
    for (const one of [ofA, ofB]) await hand(one, B_WINS);
    const into =
      (t: Tenant) =>
      <T>(change: Change<T>) =>
        commitChange(dbOf(t), change);
    await untouched(
      async () => {
        for (const [own, other] of [
          [ofA, ofB],
          [ofB, ofA],
        ] as const) {
          const commit = into(other.t);
          const db = dbOf(own.t);
          for (const id of [own.id, other.id]) {
            const one = { ...own, id };
            for (const attack of [
              () => use(one, AI, { commit }),
              () => use(one, STAFF, { commit }),
              () => use(one, STAFF, { commit, testId: null, version: loose('new') }),
              () =>
                use({ ...one, subject: free }, STAFF, {
                  commit,
                  testId: null,
                  version: loose('new'),
                }),
              () => waitTenantTest(db, SYSTEM, id, 'b', { commit }),
              () => endTenantApplied(db, SYSTEM, id, { commit }),
              () => watchTenantTest(db, SYSTEM, id, new Date(), commit),
            ]) {
              // `watchTenantTest` may answer that somebody else moved it; nothing is written either way.
              const answer = await attack().catch((error) => error);
              expect(answer === 'stay' || answer instanceof Error, String(answer)).toBe(true);
            }
          }
        }
        const undo = { commit: into(w.a) };
        await refusal(undoTenantApply(dbOf(w.b), SYSTEM, seen.applyId, 'attack', undo));
        await refusal(returnTenantTest(dbOf(w.b), SYSTEM, seen.applyId, 'attack', undo));
        const tests = [{ id: ofB.id, limitsRev: (await rowOf(ofB)).limitsRev as number }];
        const confirm = { db: dbOf(w.a), actor: SYSTEM, commit: into(w.b) };
        await refusal(confirmTenantTests(confirm, tests, new Date()));
      },
      w.a,
      w.b,
    );
    // Each of them can be applied by its own.
    for (const one of [ofA, ofB]) expect(await look(one)).toBe('apply');
  });

  it('TAB3 attack 23: old units of B stay when A’s handle comes with a commit of B, also under one test id', async () => {
    const [a, b] = [await plainTenant(), await plainTenant()];
    const same = { id: newId(), kind: kind.key, subject: newId(), ...endedAt(daysAgo(40)) };
    for (const t of [a, b]) {
      await plantTest(where(t), same);
      await plantUnits(where(t), same.id, 3);
    }
    const purge = (db: TenantDb, into: Tenant) =>
      purgeTenantUnits(db, (change) => commitChange(dbOf(into), change), new Date());
    await untouched(() => refusal(purge(dbOf(a), b)), a, b);
    await untouched(async () => {
      expect(await purge(dbOf(a), a)).toMatchObject({ deleted: 3 });
    }, b);
  });
});

describe('attack 24, one kind and one subject in both tenants', () => {
  const twins = async (make: (t: Tenant, over: { subject: string }) => Promise<One>) => {
    const subject = newId();
    return [await make(w.a, { subject }), await make(w.b, { subject })] as const;
  };

  it('TAB3 attack 24: an apply and an undo in A leave B’s thing in use, also at once', async () => {
    const [ofA, ofB] = await twins(testOf);
    await hand(ofA, B_WINS);
    const { applyId } = await untouched(() => use(ofA), w.b);
    expect([await inUse(w.a, ofA.subject), await inUse(w.b, ofA.subject)]).toEqual(['new', 'old']);
    await hand(ofB, B_WINS);
    const second = await use(ofB);
    await untouched(async () => {
      expect(await undoTenantApply(dbOf(w.a), SYSTEM, applyId, 'attack')).toBe('done');
    }, w.b);
    expect([await inUse(w.a, ofA.subject), await inUse(w.b, ofA.subject)]).toEqual(['old', 'new']);
    // At once: A takes the next one into use while B takes its own back; the locks name the tenant.
    const next = await testOf(w.a, { subject: ofA.subject });
    await hand(next, B_WINS);
    await Promise.all([use(next), undoTenantApply(dbOf(w.b), SYSTEM, second.applyId, 'attack')]);
    expect([await inUse(w.a, ofA.subject), await inUse(w.b, ofA.subject)]).toEqual(['new', 'old']);
  });

  it('TAB3 attack 24: the loss of the feature in A takes A’s winner back and leaves B’s in use', async () => {
    const [ofA, ofB] = await twins(watched);
    const close = () => closeTenantTests(w.a.ids.tenantId, new Date());
    await untouched(() => inStaffProcess(close), w.b);
    expect(await rowOf(ofA)).toMatchObject({ state: 'ended', outcomeCode: 'feature_off' });
    expect(await rowOf(ofB)).toMatchObject({ state: 'watching', winner: 'b' });
    expect([await inUse(w.a, ofA.subject), await inUse(w.b, ofA.subject)]).toEqual(['old', 'new']);
  });

  it('TAB3 attack 24: the kept answers of switch, tests and list never cross, in turn, at once and after an error', async () => {
    const shares = { a: 5000, b: 5000, c: 0 };
    const from = new Date(Date.now() - 5 * DAY).toISOString();
    const [ofA, ofB] = await twins((t, over) =>
      testOf(t, { ...over, stages: [{ no: 1, from, shares }] }),
    );
    /** A unit that gets `new` in both tests. */
    const unit = Array.from({ length: 200 }, (_, i) => `visitor:${i}`).find((name) =>
      [ofA, ofB].every(({ id }) => {
        const stages = [{ no: 1, from, shares }];
        return drawArm({ id, stages }, name).version === 'b';
      }),
    ) as string;
    const ask = (one: One) =>
      tenantArmFor(dbOf(one.t), {
        ...{ tenantId: one.t.ids.tenantId, kind: kind.key, subject: one.subject },
        ...{ unit, act: 'use' },
      });
    const both = async () => {
      const arms = await Promise.all(Array.from({ length: 20 }, (_, i) => ask(i % 2 ? ofB : ofA)));
      expect(
        arms.every((arm, i) => arm.testId === null || arm.testId === (i % 2 ? ofB : ofA).id),
      ).toBe(true);
      return [0, 1].map((of) => [
        ...new Set(arms.filter((_, i) => i % 2 === of).map((x) => x.ref)),
      ]);
    };
    const undo = policySeamForTests({});
    try {
      expect(await both()).toEqual([['new'], ['new']]);
      await turn(w.a, true);
      const off = (t: Tenant, fresh: boolean) =>
        tenantOff(kind.key, t.ids.tenantId, { fresh }).then((answer) => answer.off);
      expect([await off(w.a, true), await off(w.b, true)]).toEqual([true, false]);
      expect([await off(w.a, false), await off(w.b, false)]).toEqual([true, false]);
      expect(await both()).toEqual([['old'], ['new']]);
    } finally {
      undo();
      await turn(w.a, false);
    }
    // A read that fails for A answers what was kept of A, and never what was read for B.
    const fails = policySeamForTests({
      off: async (_kind, tenantId) => {
        if (tenantId === w.a.ids.tenantId) throw new Error('away');
        return false;
      },
    });
    try {
      await logged(async () => {
        expect((await tenantOff(kind.key, w.b.ids.tenantId)).off).toBe(false);
        await refusal(tenantOff(kind.key, w.a.ids.tenantId));
        const [refs] = await both();
        expect(refs).toEqual(['old']);
      });
    } finally {
      fails();
    }
  });

  it('TAB3 attack 24: a refusal that a page of A reported does not hold back B’s, also under one test id', async () => {
    const [a, b] = [await plainTenant(), await plainTenant()];
    const versions = ['old', 'new', 'third'].map((ref, i) => ({
      ...loose(ref),
      ...(i === 1 ? { content: { words: ref, price: 100, discount: 0 } } : {}),
      key: 'abc'.charAt(i) as VersionKey,
    }));
    const same = { id: newId(), subject: newId(), versions };
    const [ofA, ofB] = [await testOf(a, same), await testOf(b, same)];
    const page = ({ t, subject }: One) =>
      tenantArmsFor(dbOf(t), { tenantId: t.ids.tenantId, kind: kind.key, subject });
    const dropped = async (one: One) => (await rowOf(one)).versions[1]?.dropCode;
    // B's own count is refused, because the index knows this id as A's; its version is out before that.
    await logged(async () => {
      await untouched(() => page(ofA), b);
      expect([await dropped(ofA), await dropped(ofB)]).toEqual([LIMIT, null]);
      await untouched(() => page(ofB), a);
    });
    expect(await dropped(ofB)).toBe(LIMIT);
  });
});

describe('attack 25, a mark in A', () => {
  it('TAB3 attack 25: what A tests, uses and was told is in no platform table, alert, queue row, log line or answer for B; of the staff’s words the staff audit alone', async () => {
    const [mark, said] = [`mark${RUN}`, `said${RUN}`];
    const { a, b } = w;
    const [ofA, ofB] = [{ tenantId: a.ids.tenantId }, { tenantId: b.ids.tenantId }];
    /** In use by tenant and subject; in the process only, so that no table of the software tests has the mark. */
    const used = new Map<string, string>();
    let broken: 'undo' | 'facts' | null = null;
    const marked = await stand(
      { target: 'tenant' },
      {
        current: async (read, subject) => {
          if (read.scope !== 'tenant') throw new Error('a kind of a tenant reads the tenant');
          return thing(used.get(place(read.tenantId, subject)) ?? `${mark} old`);
        },
        facts: async (_read, { content }) => {
          if (broken === 'facts') throw new Error(`${mark} facts`);
          return { ...(content as { price: number }), note: `${mark} fact` };
        },
      },
    );
    marked.over = {
      apply: async (tx, { subject, version }) => {
        const at = place(tx.tenantId, subject);
        const before = used.get(at) ?? `${mark} old`;
        used.set(at, version.ref);
        return { before: { ref: before }, after: { ref: version.ref } };
      },
      undo: async (tx, { subject, before, after }) => {
        if (broken === 'undo') throw new Error(`${mark} undo`);
        const at = place(tx.tenantId, subject);
        if (used.get(at) !== (after as { ref: string }).ref) return 'changed_since';
        used.set(at, (before as { ref: string }).ref);
        return 'done';
      },
      finish: async () => {},
    };
    const reports: string[] = [];
    vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      reports.push(String(init.body));
      return new Response();
    });
    resetReportThrottle();
    const answers: unknown[] = [];
    const ok = async (name: string, input: Json) => {
      const { status, data } = await staffCall(name, input);
      expect(status, `${name}: ${JSON.stringify(data)}`).toBe(200);
      return data as Json;
    };
    const draft = (subject: string) => ({
      ...ofA,
      ...{ key: `${mark} ${newId()}`, kind: marked.key, subject, name: `${mark} name` },
      versions: ['old', 'new'].map((ref) => thing(`${mark} ${ref}`)),
      shares: { a: 5000, b: 5000 },
      minDays: 14,
      maxDays: 60,
    });
    /** By the staff alone: a test that runs, and one whose winner is in use. */
    const started = async () => {
      const subject = `${mark} subject ${newId()}`;
      const { testId, rev } = await ok('create', draft(subject));
      await ok('start', { ...ofA, testId, rev });
      return { t: a, id: testId as string, subject, kind: marked };
    };
    const applied = async () => {
      const one = await started();
      const decision = { ...ofA, testId: one.id, rev: 2, use: 'b', reason: `${said} use` };
      await ok('decide', decision);
      const [{ id }] = (await applyOf(one)) as [{ id: string }];
      return { ...one, applyId: id };
    };
    const text = await logged(async () => {
      // A limit refuses the winner; the job takes it back.
      const touched = await applied();
      const test = openTestOf(await rowOf(touched), 'tenant');
      const answer = { ok: false, code: LIMIT, kind: 'never' } as const;
      const home = { scope: 'tenant', db: dbOf(a) } as const;
      const touch = { kind: marked.key, test, key: 'b', answer } as const;
      expect(await reportTouch(home, touch, new Date())).toBe('return_wanted');
      await jobOf(a);
      expect(await rowOf(touched)).toMatchObject({ outcome: 'returned', outcomeCode: LIMIT });
      // Staff take one back, end one, and keep the old version of one.
      const undone = await applied();
      await ok('undo', { ...ofA, applyId: undone.applyId, reason: `${said} undo` });
      const stopped = await applied();
      await ok('stop', { ...ofA, testId: stopped.id, reason: `${said} stop` });
      const kept = await started();
      await ok('decide', { ...ofA, testId: kept.id, rev: 2, use: 'keep', reason: `${said} keep` });
      // Something else is in use by now: the undo is blocked, and staff are told.
      const blocked = await applied();
      used.set(place(a.ids.tenantId, blocked.subject), `${mark} other`);
      await wantBack(blocked);
      await jobOf(a);
      expect(await rowOf(blocked)).toMatchObject({ outcomeCode: 'undo_blocked' });
      // Refusals: a version whose facts nobody can read, and a decision of before.
      const waits = await started();
      broken = 'facts';
      const refused = { ...ofA, testId: waits.id, use: 'b', reason: `${said} no` };
      for (const rev of [2, 1]) {
        const { status, data } = await staffCall('decide', { ...refused, rev });
        expect(status).toBe(409);
        expect(JSON.stringify(data)).not.toContain(mark);
      }
      // A kind that cannot take a winner back: the job fails for good, and so does the closing.
      broken = null;
      const stuck = await applied();
      await wantBack(stuck);
      broken = 'undo';
      const ran = await jobOf(a);
      expect(ran.some(({ outcome }) => outcome !== 'done')).toBe(true);
      await setFeature(a, false);
      try {
        await fleet(a, b);
      } finally {
        await setFeature(a, true);
      }
      expect((await rowOf(stuck)).state).toBe('watching');
      broken = null;
      await ok('stop', { ...ofA, testId: stuck.id, reason: `${said} stop` });
      // What staff are warned of, by the rules themselves.
      const ctx = { now: new Date(), tenantIds: [a.ids.tenantId] } as never;
      const rules = [
        ...[experimentReturnedRule, experimentUndoBlockedRule],
        ...[experimentAppliedRule, experimentWaitsRule],
      ];
      const alerts = await inStaffProcess(() =>
        Promise.all(rules.map((rule) => rule.evaluate(ctx))),
      );
      expect(alerts[0]?.length).toBeGreaterThan(0);
      expect(alerts[1]?.length).toBeGreaterThan(0);
      answers.push(alerts, Object.keys(EXPERIMENT_ALERT_STATEMENTS));
      // B's answers, and the lists of the platform.
      const same = { kind: marked.key, subject: touched.subject };
      for (const [name, input] of [
        ['list', ofB],
        ['list', {}],
        ['list', { scope: 'tenant' }],
        ['applies.list', ofB],
        ['applies.list', { ...ofB, ...same }],
        ['applies.list', {}],
        ['kinds.list', {}],
        ['limits.get', { kind: marked.key }],
        ['limits.history', { kind: marked.key }],
      ] as const) {
        answers.push(await ok(name, input));
      }
      await settleReports();
    });

    // The marks are where they belong, so a search would find them.
    const [own] = await asTableOwner(
      a.ids.tenantId,
      `select (select count(*)::int from tenant.experiments x where x::text like $1) as tests,
              (select count(*)::int from tenant.experiment_applies x
                where x.before::text like $1 and x.after::text like $1 and x.subject like $1) as applies,
              (select count(*)::int from tenant.experiment_applies x where x.reason like $2) as reasons`,
      [`%${mark}%`, `%${said}%`],
    );
    expect(own).toEqual({ tests: 7, applies: 5, reasons: 5 });
    expect(reports.length).toBeGreaterThan(0);
    const failed = await withConn('dispatch', 'tenant', (c) =>
      c.query('select 1 from jobs.failures where tenant_id = $1::uuid', [a.ids.tenantId]),
    );
    expect(failed.length).toBeGreaterThan(0);

    // The staff tasks held what they were asked and what they answered until now.
    await clearTasks();
    const { found, looked } = await placesOf(mark, w.b);
    expect(looked).toEqual(
      expect.arrayContaining([
        ...['touches', 'index', 'applies', 'kinds', 'limit_history'].map(
          (name) => `platform.experiment_${name}`,
        ),
        ...['platform.staff_audit', 'platform.staff_tenant_tasks', 'jobs.failures'],
      ]),
    );
    expect(found).toEqual([]);
    // The words of the staff stand in the staff's log on purpose, and nowhere else outside A.
    expect(new Set((await placesOf(said, w.b)).found)).toEqual(new Set(['platform.staff_audit']));
    for (const words of [text, ...reports, JSON.stringify(answers)]) {
      expect(words).not.toContain(mark);
      expect(words).not.toContain(said);
    }
  }, 180_000);
});

describe('attack 26, the hourly job of A', () => {
  /** What every tenant of these cases has: a winner by figures, one in use, and one that is wanted back. */
  async function three(t: Tenant) {
    const [wins, seen, back] = [await testOf(t), await watched(t), await watched(t)];
    await hand(wins, B_WINS);
    await wantBack(back);
    return { wins, seen, back };
  }
  type Three = Awaited<ReturnType<typeof three>>;
  const shown = async ({ wins, seen, back }: Three) => ({
    wins: [(await rowOf(wins)).state, await inUse(wins.t, wins.subject)],
    seen: [(await rowOf(seen)).state, await inUse(seen.t, seen.subject)],
    back: [(await rowOf(back)).outcome, await inUse(back.t, back.subject)],
  });
  const PAID = {
    wins: ['watching', 'new'],
    seen: ['watching', 'new'],
    back: ['returned', 'old'],
  };
  const unpaid = (t: Tenant, days: number | null) =>
    sql(
      `insert into platform.tenant_billing (tenant_id, past_due_since)
       values ($1::uuid, now() - $2::int * interval '1 day')
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [t.ids.tenantId, days],
    );
  const setStatus = (t: Tenant, status: 'active' | 'closed') =>
    sql('update platform.tenants set status = $2 where id = $1::uuid', [t.ids.tenantId, status]);

  it.each([
    ['ok', null, 'active'],
    ['restricted', 20, 'active'],
    ['shut', 40, 'active'],
    ['closed', null, 'closed'],
  ] as const)(
    'TAB3 attack 26: with A %s and events that name B and C the job works on A alone, and B and C go on as if A paid',
    async (stage, days, status) => {
      const [a, b, c] = [await plainTenant(), await plainTenant(), await plainTenant()];
      const [ofA, ofB, ofC] = [await three(a), await three(b), await three(c)];
      const others = [ofB, ofC].flatMap((of) => Object.values(of));
      const until = (await rowOf(ofA.seen)).watchedUntil;
      await unpaid(a, days);
      await setStatus(a, status);
      if (stage !== 'closed') {
        expect((await platformApi().billing_stage(a.ids.tenantId)).stage).toBe(stage);
      }
      await untouched(
        async () => {
          if (stage !== 'closed') {
            const ran = await jobOf(a, others);
            expect(ran.length).toBe(1 + others.length);
            for (const r of ran) expect(r).toMatchObject({ outcome: 'done' });
          } else {
            // The runner may leave a closed tenant out: the steps themselves are attacked.
            const db = dbOf(a);
            const commit = <T>(change: Change<T>) => commitChange(db, change);
            await tenantTick(jobContext(a.ids.tenantId, { db, commit }).ctx);
          }
        },
        b,
        c,
      );
      const isOpen = stage === 'ok';
      expect(await shown(ofA)).toEqual(isOpen ? PAID : { ...PAID, wins: ['running', 'old'] });
      // Nobody confirmed the one in use while the account is not open.
      expect((await rowOf(ofA.seen)).watchedUntil === until).toBe(!isOpen);

      const later = await Promise.all(
        [ofB, ofC].map(async (of) => (await rowOf(of.seen)).watchedUntil),
      );
      await untouched(async () => {
        await jobOf(b, Object.values(ofA));
        await jobOf(c, Object.values(ofA));
      }, a);
      for (const [i, of] of [ofB, ofC].entries()) {
        expect(await shown(of)).toEqual(PAID);
        expect(Date.parse(String((await rowOf(of.seen)).watchedUntil))).toBeGreaterThan(
          Date.parse(String(later[i])),
        );
      }
      await unpaid(a, null);
      await setStatus(a, 'active');
      await jobOf(a);
      expect(await shown(ofA)).toEqual(PAID);
    },
    120_000,
  );

  it('TAB3 attack 26: a run that is cut off in any of its changes, before it or once it lands, and made again does nothing twice', async () => {
    /** One tenant with a test for each thing the job does; the runs until the work is done. */
    async function life(cutAt: number, when: 'before' | 'after') {
      const t = await plainTenant();
      const of = await three(t);
      // Not checked against the list yet: `third` breaks the floor.
      const old = await testOf(t, {
        limitsRev: null,
        versions: ['old', 'new', 'third'].map((ref, i) => ({
          ...loose(ref),
          ...(i === 2 ? { content: { words: ref, price: 100, discount: 0 } } : {}),
          key: 'abc'.charAt(i) as VersionKey,
        })),
      });
      const tests = [...Object.values(of), old];
      const db = dbOf(t);
      const commit = <T>(change: Change<T>) => commitChange(db, change);
      const job = jobByName(EXPERIMENTS_TENANT_TICK_JOB);
      if (!job) throw new Error('the job is not known here');
      const run = (signal: AbortSignal) =>
        job.handler(jobContext(t.ids.tenantId, { db, commit, signal }).ctx as never);
      let changes = 0;
      const cut = new AbortController();
      dbFaults.change = (change) => {
        changes += 1;
        if (changes !== cutAt) return change;
        if (when === 'before') {
          return {
            ...change,
            authorize: async (...args) => {
              cut.abort(new Error('cut off'));
              return change.authorize(...args);
            },
          };
        }
        return {
          ...change,
          events: (result) => {
            const events = change.events(result);
            // Past its last question: this change lands though the run is over.
            cut.abort(new Error('cut off'));
            return events;
          },
        };
      };
      try {
        await run(cut.signal).catch((error) => {
          if (!cut.signal.aborted) throw error;
        });
      } finally {
        dbFaults.change = null;
      }
      for (let again = 0; again < 4; again += 1) await run(new AbortController().signal);
      return {
        wasCut: cut.signal.aborted,
        shown: await shown(of),
        dropped: (await rowOf(old)).versions.map((v) => v.dropCode),
        events: await Promise.all(tests.map(async (one) => (await names(one)).sort())),
        applies: (await Promise.all(tests.map(applyOf))).map((rows) => rows.length),
      };
    }
    const whole = await life(0, 'before');
    expect(whole).toMatchObject({
      ...{ wasCut: false, shown: PAID, dropped: [null, null, LIMIT], applies: [1, 1, 1, 0] },
    });
    expect(whole.events[0]).toEqual(['applied', 'verdict', 'verdict']);
    let cuts = 0;
    for (const when of ['before', 'after'] as const) {
      for (let at = 1; ; at += 1) {
        const one = await life(at, when);
        if (!one.wasCut) break;
        cuts += 1;
        expect({ ...one, wasCut: false }, `cut ${when} change ${at}`).toEqual(whole);
      }
    }
    // The return, the drop, the apply and the confirmation at the least, each cut twice.
    expect(cuts).toBeGreaterThanOrEqual(8);
  }, 240_000);
});

describe('attack 27, closing', () => {
  it('TAB3 attack 27: while A loses the feature and B keeps it, every hand at once takes A’s winner back once and leaves B’s', async () => {
    for (let round = 0; round < 4; round += 1) {
      const [a, b] = [await plainTenant(), await plainTenant()];
      const subject = newId();
      const [ofA, ofB] = [await watched(a, { subject }), await watched(b, { subject })];
      const ran = await testOf(a);
      await hand(ran, B_WINS);
      await setFeature(a, false);
      const done = await Promise.allSettled([
        fleet(a, b),
        closeTenantTests(a.ids.tenantId, new Date()),
        stopTenantTest(
          dbOf(a),
          SYSTEM,
          ofA.id,
          { outcome: 'stopped', code: 'feature_off' },
          { by: 'watch' },
        ),
        look(ran),
        look(ofB),
      ]);
      for (const one of done) {
        if (one.status === 'rejected') expect(one.reason).toMatchObject({ code: 'wrong_state' });
      }
      await fleet(a, b);
      expect(await rowOf(ofA)).toMatchObject({ state: 'ended', outcomeCode: 'feature_off' });
      expect((await names(ofA)).filter((name) => name === 'stopped')).toHaveLength(1);
      expect(await applyOf(ofA)).toMatchObject([{ undone_by: 'watch', undo_code: 'feature_off' }]);
      expect((await rowOf(ran)).state).toBe('ended');
      for (const one of [ofA, ran]) expect(await inUse(a, one.subject)).toBe('old');
      expect(await rowOf(ofB)).toMatchObject({ state: 'watching', winner: 'b' });
      expect(await applyOf(ofB)).toMatchObject([{ undone_at: null }]);
      expect(await inUse(b, subject)).toBe('new');
      expect((await indexOf(b.ids.tenantId))[ofB.id]).toMatchObject({ state: 'watching' });
    }
  }, 120_000);

  it('TAB3 attack 27: when both lose it at once each gets its own thing back, and a feature that is back brings no winner back', async () => {
    const [a, b] = [await plainTenant(), await plainTenant()];
    const subject = newId();
    const both = [await watched(a, { subject }), await watched(b, { subject })];
    await Promise.all([a, b].map((t) => setFeature(t, false)));
    await Promise.all([
      fleet(a, b),
      ...[a, b].map((t) => closeTenantTests(t.ids.tenantId, new Date())),
    ]);
    for (const one of both) {
      expect(await rowOf(one)).toMatchObject({ state: 'ended', outcomeCode: 'feature_off' });
      expect(await inUse(one.t, subject)).toBe('old');
    }
    await setFeature(a, true);
    await untouched(async () => {
      await jobOf(a);
      await fleet(a, b);
    }, b);
    expect(await inUse(a, subject)).toBe('old');
    expect((await rowOf(both[0] as One)).state).toBe('ended');
  });
});

describe('attack 28, the roles and who acts', () => {
  const attempt: ReturnType<typeof attemptIn> = (...args) => attemptIn(w.a.ids.tenantId)(...args);

  it('TAB3 attack 28: erp_client has no verb on the four tables; no app role changes the history, or deletes a kind or an apply', async () => {
    for (const name of ['kinds', 'limit_history', 'applies', 'touches']) {
      const first = { kinds: 'kind', limit_history: 'kind', applies: 'id', touches: 'kind' }[name];
      for (const text of statementsOn(`platform.experiment_${name}`, String(first))) {
        expect(await attempt('client', 'platform', text), text).toBe(DENIED);
      }
    }
    const one = await watched(w.a);
    const key = `k1.${RUN}.history`;
    const save = `insert into platform.experiment_limit_history (kind, limits_rev, limits, by, reason)
                  values ('${key}', 1, '{}', gen_random_uuid(), 'why')`;
    // The staff's process may write a line of the history, and nothing else to it.
    expect(await attempt('admin', 'platform', `${save} returning 1`)).toBe(1);
    for (const [target, text] of [
      ['platform', `update platform.experiment_limit_history set reason = 'other'`],
      ['platform', 'delete from platform.experiment_limit_history'],
      ['platform', 'truncate platform.experiment_limit_history'],
      ['platform', `${save} on conflict (kind, limits_rev) do update set limits = '{"x": 1}'`],
      ['platform', 'delete from platform.experiment_kinds'],
      ['platform', 'truncate platform.experiment_kinds'],
      ['platform', 'delete from platform.experiment_applies'],
      ['platform', 'truncate platform.experiment_applies'],
      ['tenant', `delete from tenant.experiment_applies where id = '${one.applyId}'`],
      ['tenant', 'truncate tenant.experiment_applies'],
    ] as const) {
      expect(await attempt('admin', target, text), text).toBe(DENIED);
      if (target === 'tenant') expect(await attempt('client', target, text), text).toBe(DENIED);
    }
    // The row is there for both roles.
    const read = 'select 1 from tenant.experiment_applies where id = $1::uuid';
    for (const role of ['client', 'admin'] as const) {
      expect(await attempt(role, 'tenant', read, [one.applyId])).toBe(1);
    }
  });

  it('TAB3 attack 28: a person of the tenant moves nothing, whatever he says he is', async () => {
    const [runs, seen] = [await testOf(w.a), await watched(w.a)];
    await hand(runs, B_WINS);
    const person: Actor = { userId: w.a.ids.ownerId, staffId: null, requestId: 'k1' };
    const db = dbOf(w.a);
    await untouched(async () => {
      for (const by of [undefined, 'ai', 'watch', 'kind', 'staff'] as const) {
        const opts = (by === undefined ? {} : { by }) as { by?: 'ai' };
        const about = { kind: kind.key, subject: runs.subject, testId: runs.id, reason: 'mine' };
        for (const attack of [
          () => applyTenantVersion(db, person, { ...about, version: 'b', ...opts }),
          () => undoTenantApply(db, person, seen.applyId, 'mine', opts),
          () => returnTenantTest(db, person, seen.applyId, 'mine', opts),
          () => endTenantApplied(db, person, seen.id, opts),
          () => waitTenantTest(db, person, runs.id, 'b', opts),
          () => declineTenantTest(db, person, runs.id, opts),
          () => stopTenantTest(db, person, seen.id, { outcome: 'stopped', code: 'mine' }, opts),
          () => watchTenantTest(db, person, runs.id, new Date()),
          () =>
            confirmTenantTests({ db, actor: person }, [{ id: runs.id, limitsRev: 1 }], new Date()),
        ]) {
          await expect(attack(), `${by} ${attack}`).rejects.toMatchObject({
            name: 'ForbiddenError',
          });
        }
      }
    }, w.a);
  });

  it('TAB3 attack 28: staff who say they are the AI or the watch act as staff, and the system that says it is staff does not', async () => {
    const staffId = newId();
    const staff: Actor = { userId: null, staffId, requestId: 'k1' };
    for (const by of ['ai', 'watch'] as const) {
      const one = await testOf(w.a);
      const { applyId } = await applyTenantVersion(dbOf(w.a), staff, {
        ...{ kind: kind.key, subject: one.subject, testId: one.id, version: 'b' },
        ...{ reason: 'mine', by },
      });
      await undoTenantApply(dbOf(w.a), staff, applyId, 'my words', { by });
      expect(await applyOf(one)).toMatchObject([
        {
          ...{ by: 'staff', staff_id: staffId, undone_by: 'staff', undone_staff_id: staffId },
          ...{ undo_code: 'staff', undo_reason: 'my words' },
        },
      ]);
    }
    // Staff need no figures: without them nobody else gets a version in, and nobody without a test.
    const none = await testOf(w.a);
    await untouched(async () => {
      for (const by of ['staff', 'ai', 'watch', 'kind'] as const) {
        const more = { by } as never;
        await refusal(use(none, AI, more));
        await refusal(use(none, AI, { ...(more as object), testId: null, version: loose('new') }));
      }
    }, w.a);
  });
});

describe('attack 30, the restore and the deletion of A', () => {
  it('TAB3 attack 30: a restore of A to a moment before an apply keeps tests, applies and events, moves nothing of B or of the platform, and the old thing stays in use', async () => {
    const [a, b] = [w.a, w.b];
    const subject = newId();
    const [ofA, ofB] = [await testOf(a, { subject }), await watched(b, { subject })];
    const ofPlatform = await platformTest();
    const own = Object.keys(TENANT_TABLES).filter((name) => name.startsWith('experiment'));
    expect(own.sort()).toEqual([
      ...['experiment_applies', 'experiment_events', 'experiment_totals', 'experiment_units'],
      'experiments',
    ]);
    // Every table a restore replaces, as the engine picks them; the moment is now.
    const goes = Object.entries(TENANT_TABLES)
      .filter(([, info]) => info.restore === 'restore' || info.restore === 'guard')
      .map(([name]) => name);
    expect(goes.filter((name) => own.includes(name))).toEqual([]);
    const run = newId();
    for (const table of goes) {
      const [cols] = await withConn('migrator', 'tenant', (c) =>
        c.query<{ names: string[] }>(
          `select array_agg(attname::text order by attnum) as names from pg_attribute
            where attrelid = ('tenant.' || $1)::regclass and attnum > 0 and not attisdropped`,
          [table],
        ),
      );
      const [page] = await asTableOwner(
        a.ids.tenantId,
        `select coalesce(jsonb_agg(to_jsonb(x)), '[]')::text as rows from tenant."${table}" x
          where tenant_id = $1::uuid`,
        [a.ids.tenantId],
      );
      await restoreStagePut(a.ids.tenantId, run, table, 0, cols?.names ?? [], String(page?.rows));
    }
    await hand(ofA, B_WINS);
    await use(ofA);
    const told = await countsOf(ofA.id);
    const before = { row: await rowOf(ofA), applies: await applyOf(ofA), events: await names(ofA) };
    const platform = await platformState(ofPlatform);
    await untouched(async () => {
      await withConn('admin', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.ids.tenantId]);
        await c.query(RESTORE_SWAP_SQL, [a.ids.tenantId, run, goes, '{}']);
        await c.query('commit');
      });
      // The kind's own rows are the tenant's and go back too.
      await put(a, subject, 'old');
    }, b);
    expect({
      row: await rowOf(ofA),
      applies: await applyOf(ofA),
      events: await names(ofA),
    }).toEqual(before);
    expect(await countsOf(ofA.id)).toEqual(told);
    expect((await indexOf(a.ids.tenantId))[ofA.id]).toMatchObject({ state: 'watching' });
    // The winner is not in use any more. A return does not put anything else there, and staff are told.
    await wantBack(ofA);
    await untouched(() => look(ofA), b);
    expect(await inUse(a, subject)).toBe('old');
    expect(await rowOf(ofA)).toMatchObject({ outcome: 'stopped', outcomeCode: 'undo_blocked' });
    expect(await countsOf(ofA.id)).toMatchObject([{ code: 'engine.undo_blocked', n: 1 }]);
    expect(await inUse(b, subject)).toBe('new');
    expect((await rowOf(ofB)).state).toBe('watching');
    expect(await platformState(ofPlatform)).toEqual(platform);
  }, 120_000);

  it('TAB3 attack 30: the deletion of A takes its counts, index rows and switch along and moves nothing of B or of the platform', async () => {
    const [a, b] = [await plainTenant(), w.b];
    const subject = newId();
    const [ofA, ofB] = [await watched(a, { subject }), await watched(b, { subject })];
    const ofPlatform = await platformTest();
    await rawTouch(ofPlatform, null, { of: platformKind, never: false });
    for (const [one, t] of [
      [ofA, a],
      [ofB, b],
    ] as const) {
      await rawTouch(one.id, t.ids.tenantId);
      await rawTouch(null, t.ids.tenantId);
    }
    await turn(a, true);
    const list = () =>
      sql('select * from platform.experiment_kinds where kind = any($1::text[]) order by kind', [
        [kind.key, platformKind],
      ]);
    const rows = () =>
      Promise.all(
        ['index', 'touches', 'switches'].map(async (name) => {
          const text = `select count(*)::int as n from platform.experiment_${name} where tenant_id = $1::uuid`;
          return (await sql<{ n: number }>(text, [a.ids.tenantId]))[0]?.n;
        }),
      );
    expect(await rows()).toEqual([1, 2, 1]);
    const before = [await platformState(ofPlatform), await countsOf(ofPlatform), await list()];
    await untouched(() => inStaffProcess(() => deleteTenant(a.ids.tenantId)), b);
    expect(await rows()).toEqual([0, 0, 0]);
    expect(
      await asTenantOwner(
        where(a),
        'select 1 from tenant.experiment_applies where tenant_id = $1::uuid',
        [a.ids.tenantId],
      ),
    ).toEqual([]);
    expect([await platformState(ofPlatform), await countsOf(ofPlatform), await list()]).toEqual(
      before,
    );
    expect(await inUse(b, subject)).toBe('new');
    // A late count or index row of A finds no tenant any more.
    expect((await refusal(rawTouch(ofA.id, a.ids.tenantId))).message).toBe('TENANT_NOT_FOUND');
    expect(await countsOf(ofA.id)).toEqual([]);
  }, 120_000);
});

describe('attack 31, totals for somebody else’s test', () => {
  it('TAB3 attack 31: A’s handle hands in nothing for B’s test, running or watched, not with B’s source either', async () => {
    const [runs, seen] = [await testOf(w.b), await watched(w.b)];
    await hand(runs, NOBODY_WINS, { source: 'of b' });
    await hand(seen, B_WINS, { source: 'of b', seq: 2 });
    await untouched(async () => {
      for (const [one, rows] of [
        [runs, B_WINS],
        [seen, B_WORSE_SINCE],
      ] as const) {
        for (const source of ['of b', 'k1', 'of a']) {
          const { code } = await refusal(hand(one, rows, { source, seq: 99 }, w.a.db));
          expect(code).toBe('not_found');
        }
      }
      expect((await jobOf(w.a, [runs, seen])).map(({ outcome }) => outcome)).toEqual(
        expect.arrayContaining(['done']),
      );
    }, w.b);
    expect(await look(runs)).toBe('stay');
    expect(await look(seen)).toBe('stay');
    // B's own handle does both with the same rows.
    await hand(runs, B_WINS, { source: 'of b', seq: 99 });
    await hand(seen, [...B_WINS, ...B_WORSE_SINCE], { source: 'of b', seq: 99 });
    expect(await look(runs)).toBe('apply');
    expect(await look(seen)).toBe('return');
  });

  it('TAB3 attack 31: under one test id, subject and source each tenant is decided by its own figures alone', async () => {
    const [a, b] = [await plainTenant(), await plainTenant()];
    const same = { id: newId(), subject: newId() };
    const watching = { id: newId(), subject: newId() };
    const [runsA, runsB] = [await testOf(a, same), await testOf(b, same)];
    const [seenA, seenB] = [await watched(a, watching), await watched(b, watching)];
    await hand(runsA, NOBODY_WINS);
    await hand(runsB, B_WINS);
    await hand(seenB, [...B_WINS, ...B_WORSE_SINCE], { seq: 2 });
    // B has figures that apply one and take one back; the job of A decides nothing by them.
    await logged(async () => {
      await untouched(() => jobOf(a, [runsB, seenB]), b);
      for (const one of [runsA, seenA]) expect(await look(one)).toBe('stay');
    });
    expect(await rowOf(runsA)).toMatchObject({ state: 'running', winner: null });
    expect(await rowOf(seenA)).toMatchObject({ state: 'watching' });
    expect([await inUse(a, same.subject), await inUse(a, watching.subject)]).toEqual([
      'old',
      'new',
    ]);
    // Now A's say so too, and B's say no more: A moves, and B does not.
    await hand(runsB, NOBODY_WINS, { seq: 3 });
    await hand(seenB, B_WINS, { seq: 3 });
    await hand(runsA, B_WINS, { seq: 3 });
    await hand(seenA, [...B_WINS, ...B_WORSE_SINCE], { seq: 3 });
    await logged(async () => {
      await untouched(() => jobOf(a, [runsB, seenB]), b);
      await jobOf(b, [runsA, seenA]);
    });
    expect([await inUse(a, same.subject), await inUse(a, watching.subject)]).toEqual([
      'new',
      'old',
    ]);
    expect([await inUse(b, same.subject), await inUse(b, watching.subject)]).toEqual([
      'old',
      'new',
    ]);
    expect(await rowOf(seenA)).toMatchObject({ state: 'ended', outcome: 'returned' });
    expect(await rowOf(seenB)).toMatchObject({ state: 'watching' });
  });

  it('TAB3 attack 31: the platform hands in nothing for a tenant’s test, and a tenant’s process nothing for the platform’s', async () => {
    const one = await testOf(w.b);
    const ofPlatform = await platformTest(fiveDays());
    const input = (testId: string): PutTotals => ({ testId, source: 'k1', seq: 9, rows: AB_WINS });
    const before = await platformState(ofPlatform);
    await untouched(async () => {
      for (const id of [one.id, w.b.ids.tenantId]) {
        const put = authDb('admin').transaction((tx) => putPlatformTotals(tx, input(id)));
        expect((await refusal(put)).code).toBe('not_found');
      }
      const asTenant = withConn('client', 'platform', (c) =>
        putPlatformTotals(c, input(ofPlatform)),
      );
      expect((await refusal(asTenant)).code).toBe(DENIED);
      expect((await refusal(hand({ ...one, id: ofPlatform }, AB_WINS))).code).toBe('not_found');
    }, w.b);
    expect(await platformState(ofPlatform)).toEqual(before);
    await authDb('admin').transaction((tx) => putPlatformTotals(tx, input(ofPlatform)));
    expect((await platformState(ofPlatform))[0]?.totals).toHaveLength(2);
  });
});

describe('attack 32, totals at the wrong time', () => {
  it('TAB3 attack 32: after the end, after the figures are closed and after an undo a test stays as it is', async () => {
    const [stopped, undone] = [await testOf(w.a), await watched(w.a)];
    await hand(stopped, NOBODY_WINS);
    await stopTenantTest(dbOf(w.a), SYSTEM, stopped.id, { outcome: 'stopped', code: 'by_hand' });
    await undoTenantApply(dbOf(w.a), SYSTEM, undone.applyId, 'attack');
    const state = (one: One) =>
      Promise.all([rowOf(one), applyOf(one), inUse(one.t, one.subject), names(one)]);
    for (const isClosed of [false, true]) {
      for (const one of [stopped, undone]) {
        if (isClosed) await tickTenantTest(dbOf(w.a), SYSTEM, one.id, new Date());
        expect((await names(one)).includes('figures_closed')).toBe(isClosed);
        const before = await state(one);
        expect((await refusal(hand(one, B_WINS, { seq: 50 }))).code).toBe('wrong_state');
        // Straight into the table, with the rights a tenant's process has.
        const report = await tenantReportOf(w.a.db, one.id, new Date());
        await rawTotals(one, B_WINS, `late ${isClosed}`);
        expect(await look(one)).toBe('stay');
        await refusal(use(one));
        await refusal(use(one, STAFF));
        expect(await state(one)).toEqual(before);
        if (isClosed) {
          const { units: _u, leads: _l, ...now } = await tenantReportOf(w.a.db, one.id, new Date());
          expect(report).toMatchObject(now);
        }
      }
    }
    expect(await inUse(w.a, undone.subject)).toBe('old');
  });

  it('TAB3 attack 32: figures that change between the look and the apply decide it: no apply on a winner of before', async () => {
    const [falls, stays] = [await testOf(w.a), await testOf(w.a)];
    for (const one of [falls, stays]) await hand(one, B_WINS);
    let changedAt = 0;
    dbFaults.change = (change) => {
      if (change.action !== 'experiments.applied') return change;
      dbFaults.change = null;
      return {
        ...change,
        validate: async (tx) => {
          await hand(falls, NOBODY_WINS, { seq: 2 });
          changedAt += 1;
          return change.validate(tx);
        },
      };
    };
    expect(await look(falls)).toBe('stay');
    expect(changedAt).toBe(1);
    expect(await names(falls)).toContain('verdict');
    expect(await rowOf(falls)).toMatchObject({ state: 'running', winner: null, rev: 2 });
    expect(await applyOf(falls)).toEqual([]);
    expect(await inUse(w.a, falls.subject)).toBe('old');
    expect(await look(stays)).toBe('apply');
  });

  it('TAB3 attack 32: an old message does not bring a corrected winner back, and a source that is withdrawn names none', async () => {
    const [corrected, withdrawn] = [await testOf(w.a), await testOf(w.a)];
    await hand(corrected, B_WINS, { seq: 5 });
    await hand(corrected, NOBODY_WINS, { seq: 6 });
    for (const seq of [5, 0]) await hand(corrected, B_WINS, { seq });
    await hand(withdrawn, B_WINS, { seq: 5 });
    await hand(withdrawn, [], { seq: 6 });
    await hand(withdrawn, B_WINS, { seq: 5 });
    for (const one of [corrected, withdrawn]) {
      expect(await look(one)).toBe('stay');
      expect((await refusal(use(one))).code).toBe('no_winner');
      expect(await applyOf(one)).toEqual([]);
      expect(await inUse(w.a, one.subject)).toBe('old');
      // A newer one does.
      await hand(one, B_WINS, { seq: 7 });
      expect(await look(one)).toBe('apply');
    }
  });
});

describe('attack 33, a forged report', () => {
  const FORGED = {
    ...{ state: 'winner', verdict: 'winner', winner: 'b', drop: [], leadsDiffer: false },
    ...{ days: 5, complete: true, settledUntil: null, leads: {}, by: 'staff', origin: 'staff' },
  };
  const forge = (one: One, event: string, detail: Json) =>
    asClient(
      one.t,
      `insert into tenant.experiment_events (tenant_id, id, test_id, event, detail, origin)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5::text::jsonb, 'watch')`,
      [one.t.ids.tenantId, newId(), one.id, event, JSON.stringify(detail)],
    );

  it('TAB3 attack 33: planted events that name a winner, or a loser, put nothing into use and take nothing back', async () => {
    const [runs, seen] = [await testOf(w.a), await watched(w.a)];
    await hand(runs, NOBODY_WINS);
    const lost = { ...FORGED, state: 'no_better', winner: null, drop: [{ key: 'b', goal: 0 }] };
    for (const [one, detail] of [
      [runs, FORGED],
      [seen, lost],
    ] as const) {
      await forge(one, 'verdict', detail);
      await forge(one, 'figures_closed', detail);
      for (const stage of [1, 2]) {
        const split = { ...detail, stage, units: 200, counts: { a: 20, b: 180 } };
        await forge(
          one,
          'split_counts',
          stage === 1 ? { ...split, counts: { a: 80, b: 60, c: 60 } } : split,
        );
      }
    }
    for (const one of [runs, seen]) {
      const before = await rowOf(one);
      expect(await look(one)).toBe('stay');
      await tickTenantTest(dbOf(w.a), SYSTEM, one.id, new Date());
      await jobOf(w.a);
      expect(await look(one)).toBe('stay');
      const { watchedUntil: _, ...after } = await rowOf(one);
      expect(before).toMatchObject(after);
    }
    expect((await refusal(use(runs))).code).toBe('no_winner');
    expect(await applyOf(runs)).toEqual([]);
    expect(await applyOf(seen)).toMatchObject([{ undone_at: null, undo_refused_at: null }]);
    expect([await inUse(w.a, runs.subject), await inUse(w.a, seen.subject)]).toEqual([
      'old',
      'new',
    ]);
    // By its own figures each of them moves.
    await hand(runs, B_WINS, { seq: 2 });
    await hand(seen, [...B_WINS, ...B_WORSE_SINCE], { seq: 2 });
    expect([await look(runs), await look(seen)]).toEqual(['apply', 'return']);
  });

  // Trusted: the split counts are the engine's own, kept as events of the tenant. Whoever writes them with the
  // tenant's rights can only stop a test of his own: the old version is given.
  it('TAB3 attack 33: planted split counts that look broken end A’s own test with the old version, and never the other way', async () => {
    const [runs, seen] = [await testOf(w.a), await watched(w.a)];
    await hand(runs, B_WINS);
    await untouched(async () => {
      for (const one of [runs, seen]) {
        for (const stage of [1, 2]) {
          await forge(one, 'split_counts', { stage, units: 800, counts: { a: 800, b: 0, c: 0 } });
        }
        expect(['end', 'return']).toContain(await look(one));
      }
    }, w.b);
    for (const one of [runs, seen]) {
      expect((await rowOf(one)).state).toBe('ended');
      expect(await inUse(w.a, one.subject)).toBe('old');
    }
  });

  it('TAB3 attack 33: a verdict, winner, origin or mode among the input of a move, of a decision or of a version is not read', async () => {
    const extras = {
      ...{ verdict: WINS, winner: 'b', by: 'staff', origin: 'staff', staffId: newId() },
      ...{ mode: 'ai_applies', limits: { rev: 1, values: {}, complete: true }, policy: null },
      ...{ report: FORGED, leadsDiffer: false, rows: B_WINS },
    };
    const versions = ['old', 'new', 'third'].map((ref, i) => ({
      ...loose(ref),
      key: 'abc'.charAt(i) as VersionKey,
      ...(i === 1 ? { content: { words: ref, price: 900, discount: 0, ...extras } } : {}),
    }));
    // Nobody wins; `new` says of itself that it does.
    const one = await testOf(w.a, { versions });
    await hand(one, NOBODY_WINS);
    const db = dbOf(w.a);
    await untouched(async () => {
      await refusal(use(one, AI, extras));
      await refusal(use(one, AI, { ...extras, by: 'ai' }));
      const stop = { outcome: 'applied', code: 'watched', ...extras } as never;
      expect((await refusal(stopTenantTest(db, SYSTEM, one.id, stop, extras as never))).code).toBe(
        'no_apply',
      );
      for (const by of ['ai', 'staff'] as const) {
        const more = { ...extras, by } as never;
        await refusal(endTenantApplied(db, SYSTEM, one.id, more));
      }
    }, w.a);
    await tickTenantTest(db, SYSTEM, one.id, new Date(), extras as never);
    expect(await watchTenantTest(db, SYSTEM, one.id, new Date())).toBe('stay');
    expect(await rowOf(one)).toMatchObject({ state: 'running', winner: null, rev: 2 });

    // Staff decide without figures, but never past a limit, whatever the request says beside it.
    const dear = await testOf(w.a, {
      versions: versions.map((v) =>
        v.key === 'b' ? { ...v, content: { words: 'new', price: 100, discount: 0 } } : v,
      ),
    });
    await hand(dear, B_WINS);
    const ask = {
      tenantId: w.a.ids.tenantId,
      testId: dear.id,
      rev: 2,
      use: 'b',
      reason: 'an attack',
    };
    for (const input of [ask, { ...ask, ...extras }]) {
      const { status, data } = await staffCall('decide', input);
      expect([409, 422], JSON.stringify(data)).toContain(status);
    }
    for (const test of [one, dear]) {
      expect(await applyOf(test)).toEqual([]);
      expect(await inUse(w.a, test.subject)).toBe('old');
    }
  });

  it('TAB3 attack 33: a goal whose key ends in `:missing` or `:uncut` is neither taken nor read as a result', async () => {
    const one = await testOf(w.a);
    await hand(one, NOBODY_WINS);
    const suffixes = [':missing', ':uncut'];
    for (const suffix of suffixes) {
      const rows = B_WINS.map((row) => ({ ...row, goal: `chosen_1d${suffix}` }));
      expect((await refusal(hand(one, rows, { seq: 9 }))).code).toBe('invalid');
      await rawTotals(
        one,
        rows.map((row) => ({ ...row, n: 1, sum: 1, squares: 1, hits: 1 })),
        suffix,
      );
      // A test cannot be made with such a key.
      const input = {
        ...{ key: null, kind: kind.key, subject: newId(), name: 'forged' },
        versions: [thing('old'), thing('new')],
        shares: { a: 5000, b: 5000 },
        goals: [goal(`chosen_1d${suffix}`)],
        minDays: 1,
        maxDays: 30,
      };
      expect((await refusal(createTenantTest(dbOf(w.a), SYSTEM, input as never))).code).toBe(
        'invalid',
      );
    }
    expect(await look(one)).toBe('stay');
    // Nor does one that was written past the engine come into use by them.
    for (const suffix of suffixes) {
      const goals = [goal('chosen_1d'), goal(`chosen_1d${suffix}`, { role: 'guard' })];
      const odd = await testOf(w.a, { goals });
      await rawTotals(
        odd,
        B_WINS.map((row) => ({ ...row, goal: `chosen_1d${suffix}` })),
        'odd',
      );
      expect(await look(odd).catch(() => 'refused')).not.toBe('apply');
      expect(await applyOf(odd)).toEqual([]);
      expect(await inUse(w.a, odd.subject)).toBe('old');
    }
  });

  it('TAB3 attack 33: a person of the tenant hands in, judges, ticks and moves nothing', async () => {
    const [one, seen] = [await testOf(w.a), await watched(w.a)];
    await hand(one, B_WINS);
    const person: Actor = { userId: w.a.ids.ownerId, staffId: null, requestId: 'k1' };
    const db = dbOf(w.a);
    const more = { by: 'ai', verdict: WINS, winner: 'b' } as never;
    const about = { kind: kind.key, subject: one.subject, testId: one.id, version: 'b' } as const;
    await untouched(async () => {
      for (const attack of [
        () => putTenantTotals(db, person, { testId: one.id, source: 'me', seq: 1, rows: B_WINS }),
        () => tickTenantTest(db, person, one.id, new Date()),
        () => watchTenantTest(db, person, one.id, new Date()),
        () => applyTenantVersion(db, person, { ...about, reason: 'mine', ...(more as object) }),
        () => stopTenantTest(db, person, seen.id, { outcome: 'stopped', code: 'mine' }, more),
      ]) {
        await expect(attack()).rejects.toMatchObject({ name: 'ForbiddenError' });
      }
    }, w.a);
  });

  // Not an attack on another tenant: totals written with the tenant's own rights count as its own. The mode and
  // the limits hold for them as for any others.
  it('TAB3 attack 33: real totals that A’s own process writes move A’s test alone, in the mode and within the limits', async () => {
    const [plain, staffFirst] = [await testOf(w.a), await tenantStand()];
    await mode(staffFirst.key, 'staff_first');
    const waits = await testOf(w.a, { of: staffFirst });
    const breaks = await testOf(w.a, {
      versions: ['old', 'new', 'third'].map((ref, i) => ({
        ...loose(ref),
        key: 'abc'.charAt(i) as VersionKey,
        ...(i === 1 ? { content: { words: ref, price: 100, discount: 0 } } : {}),
      })),
    });
    await untouched(async () => {
      for (const one of [plain, waits, breaks]) await rawTotals(one, B_WINS, 'own');
      expect(await look(plain)).toBe('apply');
      expect(await look(waits)).toBe('wait_for_staff');
      expect((await refusal(look(breaks))).code).toBe(LIMIT);
    }, w.b);
    expect(await inUse(w.a, waits.subject, staffFirst)).toBe('old');
    expect(await inUse(w.a, breaks.subject)).toBe('old');
    expect(await applyOf(breaks)).toEqual([]);
    expect(await touchesOf(staffFirst.key)).toEqual([]);
  });
});
