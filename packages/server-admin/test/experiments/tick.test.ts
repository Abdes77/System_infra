// The fleet part `experiments` (TAB1S08): one lease, steps that fail or find no time, old units of the
// platform's tests, the closing of the tests of tenants without the feature, and their upkeep. Every
// part and step runs under this file's own cursors and only over its own tenants.
import { authDb, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { resetReportThrottle } from '@erp/jobs/testing';
import { readTenantTest, stopTenantTest } from '@erp/server/experiments';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asTenantOwner,
  copyTest,
  daysAgo,
  deleteIndexRows,
  endedAt,
  indexOf,
  plantIndexRow,
  plantTest,
  plantUnits,
  unitCounts,
} from '../../../server/test/experiments/planted-tests.ts';
import {
  deletePlatformTests,
  platformUnits,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import { closeTenantTests, closingStep } from '../../src/experiments/close.ts';
import { mendIndexRows, mendIndexStep } from '../../src/experiments/steps/mend-index.ts';
import { purgeUnitsStep } from '../../src/experiments/steps/purge-units.ts';
import { upkeepStep } from '../../src/experiments/steps/upkeep.ts';
import {
  experimentsPart,
  PLATFORM_TICK_STEPS,
  type PlatformTickStep,
} from '../../src/experiments/tick.ts';
import { readCursor, takeLease } from '../../src/fleet/cursors.ts';
import { defaultFleetParts, FLEET_STOP_MARGIN_MS, runFleetTick } from '../../src/fleet/tick.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const seam = vi.hoisted(() => ({
  /** The tenants whose features were asked for, in order. */
  asked: [] as string[],
  /** What stands in for the database of a tenant. */
  dbs: new Map<string, (real: unknown) => unknown>(),
  /** The reporter of the walk. */
  reported: vi.fn(),
}));
vi.mock('@erp/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erp/server')>()),
  reportError: seam.reported,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      const db = real.getTenantDb(...args);
      return seam.dbs.get(args[0])?.(db) ?? db;
    },
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        tenant_runtime: (id: string) => {
          seam.asked.push(id);
          return api.tenant_runtime(id);
        },
      };
    },
  };
});

const ROOT = `tab1s08_${newId().replaceAll('-', '').slice(-10)}`;
const DAY = 86_400_000;
const PLENTY = 60_000;
let prefix = '';
let files = 0;
const tenants: TestTenant[] = [];
/** Ids of tenants that were written by hand, or do not exist. */
const strays: string[] = [];

beforeEach(() => {
  files += 1;
  prefix = `${ROOT}_${files}`;
  seam.asked.length = 0;
  seam.reported.mockReset();
  resetReportThrottle();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  seam.dbs.clear();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await deletePlatformTests();
  const ids = tenants.map(({ tenantId }) => tenantId);
  await deleteIndexRows([...ids, ...strays]);
  for (const id of ids) await purgeTenant(id);
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.job_cursors where name like $1', [`${ROOT}%`]);
    await c.query('delete from platform.tenants where id = any($1::uuid[])', [strays]);
  });
});

async function newTenant(opts: Parameters<typeof createTestTenant>[0] = {}): Promise<TestTenant> {
  const t = await createTestTenant(opts);
  tenants.push(t);
  return t;
}
async function withFeature(opts: Parameters<typeof createTestTenant>[0] = {}): Promise<TestTenant> {
  const t = await newTenant(opts);
  await grantTenantFeature(t.tenantId, 'experiments.core');
  return t;
}
/** A running test of the tenant with the index row a start leaves. */
async function running(t: TestTenant): Promise<string> {
  const id = await plantTest(t);
  await plantIndexRow(t.tenantId, id, 'running', 2);
  return id;
}
const stateOf = async (t: TestTenant, id: string) =>
  (await readTenantTest(getTenantDb(t.tenantId, 'admin'), id))?.state;
const eventsOf = (t: TestTenant, id: string) =>
  asTenantOwner<{ event: string; origin: string }>(
    t,
    `select event, origin from tenant.experiment_events
      where tenant_id = $1::uuid and test_id = $2::uuid and event <> 'created'`,
    [t.tenantId, id],
  );
const CLOSED = { state: 'ended', outcome: 'stopped', rev: 3 };

/** Runs one step over `only`; `left` is the budget, the same all the time unless it is a function. */
const runStep = (
  step: PlatformTickStep,
  only: readonly (TestTenant | string)[],
  { now = new Date(), left = () => PLENTY }: { now?: Date; left?: () => number } = {},
) =>
  step.run({
    now,
    left,
    cursorPrefix: prefix,
    tenantIds: only.map((t) => (typeof t === 'string' ? t : t.tenantId)),
  });
/** A budget that is there `times` times it is asked for. */
const budgetFor = (times: number) => () => (times-- > 0 ? PLENTY : FLEET_STOP_MARGIN_MS - 1);
const later = (from: Date, ms: number) => new Date(from.getTime() + ms);

describe('the part', () => {
  const context = (now = new Date(), left = () => PLENTY) => ({ now, left, cursorPrefix: prefix });
  const step = (name: string, run: () => Promise<{ units: number; stopped?: 'budget' }>) => ({
    name,
    run,
  });

  it('is one of the tick, after the rules, with its steps in the order of the design', () => {
    expect(defaultFleetParts().map(({ name }) => name)).toEqual([
      'isolation',
      'rules',
      'experiments',
      'credits',
      'automations',
      'revenue',
      'health',
      'sweep',
    ]);
    expect(PLATFORM_TICK_STEPS.map(({ name }) => name)).toEqual([
      'closing',
      'due-units',
      'verdicts',
      'purge-units',
      'upkeep',
      'mend-index',
    ]);
  });

  it('never runs twice at once, and runs again two minutes after a kill', async () => {
    let inside = () => {};
    let go = () => {};
    const entered = new Promise<void>((r) => {
      inside = r;
    });
    const held = new Promise<void>((r) => {
      go = r;
    });
    let runs = 0;
    const part = experimentsPart({
      steps: [
        step('held', async () => {
          runs += 1;
          inside();
          await held;
          return { units: 2 };
        }),
      ],
    });
    const now = new Date();
    const first = part.run(context(now));
    await entered;
    expect(await part.run(context(now))).toEqual({ ran: false, units: 0 });
    go();
    expect(await first).toEqual({ ran: true, units: 2, detail: { held: 2 } });
    expect(await part.run(context(now))).toMatchObject({ ran: true });
    expect(runs).toBe(2);

    // A process that was killed leaves its lease behind.
    await takeLease(`${prefix}.experiments`, newId(), { now, seconds: 120 });
    expect(await part.run(context(later(now, 119_000)))).toMatchObject({ ran: false });
    expect(await part.run(context(later(now, 120_000)))).toMatchObject({ ran: true });
  });

  it('reports a step that throws by its code and runs the next one', async () => {
    const secret = Object.assign(new Error('a customer said no'), { code: 'away' });
    const part = experimentsPart({
      steps: [
        step('one', () => Promise.reject(secret)),
        step('two', async () => ({ units: 4 })),
        step('three', () => Promise.reject(new TypeError('a name'))),
      ],
    });
    const { parts, errors } = await runFleetTick({
      budgetMs: 10_000,
      cursorPrefix: prefix,
      parts: [part],
    });
    expect(parts.experiments).toEqual({
      ran: true,
      units: 4,
      detail: { two: 4, error: 'one:away three:TypeError' },
    });
    expect(errors).toEqual([]);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/customer|a name/);
    // The lease is free again.
    expect(await part.run(context())).toMatchObject({ ran: true });
  });

  it('starts no step with less than the margin left, and says that work is left', async () => {
    let left = FLEET_STOP_MARGIN_MS;
    const ran: string[] = [];
    const use = (name: string) =>
      step(name, async () => {
        ran.push(name);
        left -= 1;
        return { units: 1 };
      });
    const part = experimentsPart({ steps: [use('one'), use('two')] });
    expect(await part.run(context(new Date(), () => left))).toEqual({
      ran: true,
      units: 1,
      detail: { one: 1, stopped: 'budget' },
    });
    expect(ran).toEqual(['one']);
  });

  it('runs with its own steps and needs nothing set', async () => {
    const t = await newTenant();
    const id = await running(t);
    const { parts } = await runFleetTick({
      budgetMs: 20_000,
      cursorPrefix: prefix,
      tenantIds: [t.tenantId],
      parts: [experimentsPart()],
    });
    expect(parts.experiments).toMatchObject({ ran: true, detail: { closing: 1, upkeep: 0 } });
    expect(parts.experiments?.detail).not.toHaveProperty('error');
    expect(await stateOf(t, id)).toBe('ended');
  });
});

describe('purge-units', () => {
  /** Years before every other test, so that these are the first to go. */
  const YEARS = 9_000;
  /** `storedPlatformTest` answers open tests only, so the id is given. */
  async function endedTest(days: number, units: number): Promise<string> {
    const id = newId();
    await storedPlatformTest({ ...endedAt(daysAgo(days)), id });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.experiment_units (test_id, unit, version, stage, share, seen_at)
         select $1::uuid, 'visitor:' || i, 'a', 1, 5000, now() from generate_series(1, $2::int) i`,
        [id, units],
      ),
    );
    return id;
  }
  const left = async (id: string) => (await platformUnits(id)).length;

  it('deletes the units of a test that ended 31 days ago, not of one that ended 29 days ago', async () => {
    const old = await endedTest(31, 3);
    const recent = await endedTest(29, 3);
    const { units, stopped } = await runStep(purgeUnitsStep, []);
    expect(units).toBeGreaterThanOrEqual(3);
    expect(stopped).toBeUndefined();
    expect([await left(old), await left(recent)]).toEqual([0, 3]);
    const [kept] = await authDb('admin').query(
      'select state from platform.experiments where id = $1::uuid',
      [old],
    );
    expect(kept?.state).toBe('ended');
  });

  it('deletes 5,001 in two slices, and goes on after one that ended between them', async () => {
    const older = await endedTest(YEARS + 2, 3_000);
    const newer = await endedTest(YEARS + 1, 2_001);
    expect(await runStep(purgeUnitsStep, [], { left: budgetFor(0) })).toEqual({
      units: 5_000,
      stopped: 'budget',
    });
    expect([await left(older), await left(newer)]).toEqual([0, 1]);
    const { units } = await runStep(purgeUnitsStep, []);
    expect(units).toBeGreaterThanOrEqual(1);
    expect(await left(newer)).toBe(0);
  });
});

describe('closeTenantTests', () => {
  it('ends every open test once, as stopped by the system, and is safe to call again', async () => {
    const t = await newTenant({ database: tenantDatabases().at(-1)?.id });
    const now = new Date();
    const open = await running(t);
    const waits = await plantTest(t, { state: 'waits' });
    const watching = await plantTest(t, { state: 'watching', winner: 'b' });
    const draft = await plantTest(t, { state: 'draft', startedAt: null, intakeUntil: null });
    const before = await plantTest(t, endedAt(daysAgo(200)));

    expect(await closeTenantTests(t.tenantId, now)).toEqual({ closed: 3 });
    for (const id of [open, waits, watching]) {
      expect(await readTenantTest(getTenantDb(t.tenantId), id)).toMatchObject({
        state: 'ended',
        outcome: 'stopped',
        outcomeCode: 'feature_off',
        endedAt: now.toISOString(),
      });
    }
    expect(await stateOf(t, draft)).toBe('draft');
    expect(await indexOf(t.tenantId)).toEqual({
      [open]: CLOSED,
      [waits]: CLOSED,
      [watching]: CLOSED,
      [draft]: { state: 'draft', outcome: null, rev: 2 },
      [before]: { state: 'ended', outcome: 'stopped', rev: 3 },
    });

    expect(await closeTenantTests(t.tenantId, now)).toEqual({ closed: 0 });
    expect(await eventsOf(t, open)).toEqual([{ event: 'stopped', origin: 'kind' }]);
  });

  it('two at once, or one that was killed half-way, end each test once', async () => {
    const t = await newTenant();
    const first = await running(t);
    await copyTest(t, first, 5);
    // The process died after the first test.
    const db = getTenantDb(t.tenantId);
    await stopTenantTest(db, { userId: null, staffId: null, requestId: 'killed' }, first, {
      outcome: 'stopped',
      code: 'feature_off',
    });
    const both = await Promise.all([
      closeTenantTests(t.tenantId, new Date()),
      closeTenantTests(t.tenantId, new Date()),
    ]);
    expect(both.reduce((sum, { closed }) => sum + closed, 0)).toBe(5);
    const stops = await asTenantOwner(
      t,
      `select test_id from tenant.experiment_events
        where tenant_id = $1::uuid and event = 'stopped'`,
      [t.tenantId],
    );
    expect(stops).toHaveLength(6);
    expect(new Set(stops.map((row) => row.test_id)).size).toBe(6);
  });

  it('writes the index rows of more than one page', async () => {
    const t = await newTenant();
    const id = await plantTest(t, endedAt(daysAgo(400)));
    await copyTest(t, id, 500);
    await closeTenantTests(t.tenantId, new Date());
    expect(Object.keys(await indexOf(t.tenantId))).toHaveLength(501);
  });
});

describe('closing', () => {
  it('closes for a tenant that lost the feature and for a closed one, never for one that has it', async () => {
    const lost = await newTenant();
    const has = await withFeature();
    const closed = await withFeature({ status: 'closed' });
    const tests = new Map<TestTenant, string>();
    for (const t of [lost, has, closed]) tests.set(t, await running(t));
    expect(await runStep(closingStep, [lost, has, closed])).toEqual({ units: 2 });
    expect(await stateOf(lost, tests.get(lost) as string)).toBe('ended');
    expect(await stateOf(closed, tests.get(closed) as string)).toBe('ended');
    expect(await stateOf(has, tests.get(has) as string)).toBe('running');
    // The feature is taken away: closed by the next pass.
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.tenant_overrides where tenant_id = $1::uuid', [has.tenantId]),
    );
    const next = later(new Date(), 301_000);
    expect(await runStep(closingStep, [lost, has, closed], { now: next })).toEqual({ units: 1 });
    expect(await stateOf(has, tests.get(has) as string)).toBe('ended');
  });

  it('trusts the tenant and not the index: a row that says draft, and one that says running', async () => {
    const [behind, stale] = [await newTenant(), await newTenant()];
    const open = await plantTest(behind);
    await plantIndexRow(behind.tenantId, open, 'draft');
    const over = await plantTest(stale, endedAt(daysAgo(300)));
    await plantIndexRow(stale.tenantId, over, 'running', 2);
    const now = new Date();
    expect(await runStep(closingStep, [behind, stale], { now })).toEqual({ units: 1 });
    expect(await indexOf(behind.tenantId)).toEqual({ [open]: CLOSED });
    expect(await indexOf(stale.tenantId)).toEqual({ [over]: CLOSED });
    // Neither comes back with the next pass.
    seam.asked.length = 0;
    await runStep(closingStep, [behind, stale], { now: later(now, 300_000) });
    expect(seam.asked).toEqual([]);
  });

  it('goes on past a tenant that fails, that hangs or that is gone', async () => {
    const [fails, hangs, beside, last] = [
      await newTenant(),
      await newTenant(),
      await newTenant(),
      await newTenant(),
    ];
    const gone = newId();
    strays.push(gone);
    await plantIndexRow(gone, newId(), 'running');
    const tests: string[] = [];
    for (const t of [fails, hangs, beside, last]) tests.push(await running(t));
    const no = (read: TenantDb['read']) => (real: unknown) => ({ ...(real as TenantDb), read });
    seam.dbs.set(
      fails.tenantId,
      no(() => Promise.reject(new Error('connection refused at 10.0.0.1'))),
    );
    seam.dbs.set(
      hangs.tenantId,
      no(() => new Promise(() => {})),
    );
    const all = [fails, hangs, beside, last, gone];
    const now = new Date();
    // Of the database that hangs no other tenant is waited for in this tick.
    expect(await runStep(closingStep, all, { now })).toEqual({ units: 0 });
    const said = vi.mocked(console.error).mock.calls.map(([line]) => String(line));
    expect(said).toEqual([
      expect.stringMatching(new RegExp(`closing failed for the tenant ${fails.tenantId} `)),
      `experiments tick: closing failed for the tenant ${hangs.tenantId} (no_answer)`,
    ]);
    expect(said.join()).not.toContain('10.0.0.1');
    expect(await indexOf(gone)).toEqual({});

    seam.dbs.delete(hangs.tenantId);
    expect(await runStep(closingStep, all, { now: later(now, 300_000) })).toEqual({ units: 3 });
    expect(await stateOf(last, tests[3] as string)).toBe('ended');
  }, 20_000);

  it('passes by a tenant that is being moved without a report, and does it in the next pass', async () => {
    const [moving, silent, beside] = [await newTenant(), await newTenant(), await newTenant()];
    const tests: string[] = [];
    for (const t of [moving, silent, beside]) tests.push(await running(t));
    const setHosting = (state: string | null) =>
      asTenantOwner(moving, 'select hosting.set_state($1::uuid, $2, null)', [
        moving.tenantId,
        state,
      ]);
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    const tick = (now: Date) =>
      experimentsPart({ steps: [closingStep] }).run({
        now,
        left: () => PLENTY,
        cursorPrefix: prefix,
        tenantIds: [moving, silent, beside].map((t) => t.tenantId),
      });
    const now = new Date();
    await setHosting('read_only');
    try {
      expect(await tick(now)).toEqual({ ran: true, units: 2, detail: { closing: 2 } });
      expect(console.error).not.toHaveBeenCalled();
      expect(seam.reported).not.toHaveBeenCalled();
      expect(said.mock.calls).toEqual([
        [`experiments tick: closing passed by the tenant ${moving.tenantId}, which is moving`],
      ]);
      expect(await stateOf(moving, tests[0] as string)).toBe('running');
      expect(await stateOf(beside, tests[2] as string)).toBe('ended');
    } finally {
      await setHosting(null);
    }
    expect(await tick(later(now, 300_000))).toMatchObject({ units: 1, detail: { closing: 1 } });
    expect(await stateOf(moving, tests[0] as string)).toBe('ended');

    // A database that does not answer is still a failure, and reported.
    const again = await running(silent);
    seam.dbs.set(silent.tenantId, (real) => ({
      ...(real as TenantDb),
      read: () => Promise.reject(Object.assign(new Error('no answer'), { code: 'no_answer' })),
    }));
    await tick(later(now, 600_000));
    expect(console.error).toHaveBeenCalledWith(
      `experiments tick: closing failed for the tenant ${silent.tenantId} (no_answer)`,
    );
    expect(seam.reported).toHaveBeenCalledTimes(1);
    seam.dbs.delete(silent.tenantId);
    expect(await stateOf(silent, again)).toBe('running');
  });

  it('a budget that ends after page 1 goes on with page 2 at the next tick', async () => {
    // 100 tenants without the feature, each with an index row; the last one is on page 2.
    const model = await newTenant();
    const page1 = Array.from({ length: 100 }, () => newId()).sort();
    strays.push(...page1);
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `insert into platform.tenants
         select r.* from platform.tenants t cross join unnest($2::uuid[]) s(new_id)
          cross join lateral jsonb_populate_record(null::platform.tenants, to_jsonb(t)
            || jsonb_build_object('id', new_id, 'subdomain', 's' || right(replace(new_id::text, '-', ''), 20))) r
          where t.id = $1::uuid`,
        [model.tenantId, page1],
      );
      await c.query(
        `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
         select id, gen_random_uuid(), 'standin.tenant', 'running', 1 from unnest($1::uuid[]) id`,
        [page1],
      );
    });
    const last = await newTenant();
    const test = await running(last);
    const all = [...page1, last];
    const now = new Date();
    const first = await runStep(closingStep, all, {
      now,
      left: () => (new Set(seam.asked).size < 100 || seam.asked.at(-1) !== page1[99] ? PLENTY : 0),
    });
    expect(first).toEqual({ units: 0, stopped: 'budget' });
    expect(new Set(seam.asked)).toEqual(new Set(page1));
    expect(await stateOf(last, test)).toBe('running');
    expect(await readCursor(`${prefix}.experiments.closing`)).toEqual({
      start: now.toISOString(),
      after: page1[99],
      done: false,
    });

    seam.asked.length = 0;
    const next = later(now, 30_000);
    expect(await runStep(closingStep, all, { now: next })).toEqual({ units: 1 });
    expect(new Set(seam.asked)).toEqual(new Set([last.tenantId]));
    expect(await stateOf(last, test)).toBe('ended');

    // The pass is over: nothing until five minutes after its start.
    seam.asked.length = 0;
    await runStep(closingStep, all, { now: later(now, 299_000) });
    expect(seam.asked).toEqual([]);
    await runStep(closingStep, all, { now: later(now, 300_000) });
    expect(seam.asked).toContain(page1[0]);
  }, 60_000);

  it('a budget that ends in the middle of a page goes on with the first tenant not done', async () => {
    const [one, two] = [await newTenant(), await newTenant()];
    const tests = [await running(one), await running(two)];
    // Asked for: before the page, before the first tenant, before the second.
    expect(await runStep(closingStep, [one, two], { left: budgetFor(2) })).toEqual({
      units: 1,
      stopped: 'budget',
    });
    expect(await stateOf(two, tests[1] as string)).toBe('running');
    expect(await runStep(closingStep, [one, two])).toEqual({ units: 1 });
    expect(await eventsOf(one, tests[0] as string)).toHaveLength(1);
  });
});

describe('upkeep', () => {
  it('closes the test of a tenant that lost the feature, and its units are gone 31 days later', async () => {
    const t = await newTenant();
    const has = await withFeature();
    const now = new Date();
    const id = await running(t);
    await plantUnits(t, id, 4);
    const kept = await plantTest(has, endedAt(daysAgo(40)));
    await plantIndexRow(has.tenantId, kept, 'ended', 3);
    await plantUnits(has, kept, 4);

    expect(await runStep(closingStep, [t, has], { now })).toEqual({ units: 1 });
    expect(await runStep(upkeepStep, [t, has], { now })).toEqual({ units: 0 });
    // Once a day.
    seam.asked.length = 0;
    await runStep(upkeepStep, [t, has], { now: later(now, DAY - 1) });
    expect(seam.asked).toEqual([]);
    expect(await runStep(upkeepStep, [t, has], { now: later(now, 29 * DAY) })).toEqual({
      units: 0,
    });
    expect(await unitCounts(t)).toEqual({ [id]: 4 });
    expect(await runStep(upkeepStep, [t, has], { now: later(now, 31 * DAY) })).toEqual({
      units: 4,
    });
    expect(await unitCounts(t)).toEqual({});
    expect(await stateOf(t, id)).toBe('ended');
    // Those of a tenant with the feature are left to its own job.
    expect(await unitCounts(has)).toEqual({ [kept]: 4 });
  });

  it('finds an open test of which the index says that it ended', async () => {
    const t = await newTenant();
    const id = await plantTest(t);
    await plantIndexRow(t.tenantId, id, 'ended', 1);
    expect(await runStep(closingStep, [t])).toEqual({ units: 0 });
    expect(await stateOf(t, id)).toBe('running');
    expect(await runStep(upkeepStep, [t])).toEqual({ units: 1 });
    expect(await stateOf(t, id)).toBe('ended');
    expect(await indexOf(t.tenantId)).toEqual({ [id]: CLOSED });
  });

  it('goes on with the same tenant when the budget ends between two slices of its units', async () => {
    const t = await newTenant();
    const id = await plantTest(t, endedAt(daysAgo(60)));
    await plantIndexRow(t.tenantId, id, 'ended', 3);
    await plantUnits(t, id, 5_001);
    // Asked for: before the page, before the tenant, before the first slice, before the second.
    expect(await runStep(upkeepStep, [t], { left: budgetFor(3) })).toEqual({
      units: 5_000,
      stopped: 'budget',
    });
    expect(await unitCounts(t)).toEqual({ [id]: 1 });
    expect(await runStep(upkeepStep, [t])).toEqual({ units: 1 });
    expect(await unitCounts(t)).toEqual({});
  });

  it('costs two queries for a tenant with nothing left', async () => {
    const t = await newTenant();
    await plantIndexRow(t.tenantId, newId(), 'ended', 3);
    let queries = 0;
    seam.dbs.set(t.tenantId, (real) => {
      const db = real as TenantDb;
      const read: TenantDb['read'] = (fn) =>
        db.read((tx) =>
          fn({
            ...tx,
            query: (text, params) => {
              queries += 1;
              return tx.query(text, params);
            },
          }),
        );
      return { ...db, read };
    });
    expect(await runStep(upkeepStep, [t])).toEqual({ units: 0 });
    expect(queries).toBe(2);
  });
});

describe('mend-index', () => {
  it('writes what the tenant says over every row that differs, also with the feature, once a day', async () => {
    const has = await withFeature();
    const now = new Date();
    const tests = {
      ahead: await plantTest(has),
      sameRev: await plantTest(has),
      behind: await plantTest(has),
      right: await plantTest(has),
    };
    const none = newId();
    await plantIndexRow(has.tenantId, tests.ahead, 'ended', 2_147_483_647);
    await plantIndexRow(has.tenantId, tests.sameRev, 'waits', 2);
    await plantIndexRow(has.tenantId, tests.behind, 'draft', 1);
    await plantIndexRow(has.tenantId, tests.right, 'running', 2);
    await plantIndexRow(has.tenantId, none, 'running', 7);
    expect(await runStep(mendIndexStep, [has], { now })).toEqual({ units: 4 });
    const truth = { state: 'running', outcome: null, rev: 2 };
    expect(await indexOf(has.tenantId)).toEqual(
      Object.fromEntries(Object.values(tests).map((id) => [id, truth])),
    );
    seam.asked.length = 0;
    await runStep(mendIndexStep, [has], { now: later(now, DAY - 1) });
    expect(seam.asked).toEqual([]);
    expect(await runStep(mendIndexStep, [has], { now: later(now, DAY) })).toEqual({ units: 0 });
    expect(seam.asked).toEqual([has.tenantId]);
  });

  it('looks at more than one page of a tenant', async () => {
    const t = await newTenant();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
         select $1::uuid, gen_random_uuid(), 'standin.tenant', 'running', 1
           from generate_series(1, 501)`,
        [t.tenantId],
      ),
    );
    expect(await runStep(mendIndexStep, [t])).toEqual({ units: 501 });
    expect(await indexOf(t.tenantId)).toEqual({});
  });

  it('stops inside a tenant when the budget ends, and goes on with that tenant at the next tick', async () => {
    const [first, second] = [await newTenant(), await newTenant()].sort((x, y) =>
      x.tenantId < y.tenantId ? -1 : 1,
    ) as [TestTenant, TestTenant];
    for (let n = 0; n < 3; n += 1) await plantIndexRow(first.tenantId, newId(), 'running');
    await plantIndexRow(second.tenantId, newId(), 'running');
    // Asked for: before the page of tenants, before the tenant, before its page of rows, before
    // the first row and before the second; before the third the budget has ended.
    expect(await runStep(mendIndexStep, [first, second], { left: budgetFor(5) })).toEqual({
      units: 2,
      stopped: 'budget',
    });
    expect(Object.keys(await indexOf(first.tenantId))).toHaveLength(1);
    expect(Object.keys(await indexOf(second.tenantId))).toHaveLength(1);
    expect(await runStep(mendIndexStep, [first, second])).toEqual({ units: 2 });
    expect(await indexOf(first.tenantId)).toEqual({});
    expect(await indexOf(second.tenantId)).toEqual({});
  });

  it('reads no page of a tenant without a budget', async () => {
    const t = await newTenant();
    const none = newId();
    await plantIndexRow(t.tenantId, none, 'running');
    let asked = 0;
    seam.dbs.set(t.tenantId, (real) => {
      asked += 1;
      return real;
    });
    expect(await mendIndexRows(t.tenantId, () => false)).toEqual({ units: 0, left: true });
    expect(asked).toBe(0);
    expect(Object.keys(await indexOf(t.tenantId))).toEqual([none]);
    expect(await mendIndexRows(t.tenantId)).toEqual({ units: 1, left: false });
  });

  it('leaves a row alone that a move wrote after it was read', async () => {
    const t = await newTenant();
    const id = await plantTest(t);
    await plantIndexRow(t.tenantId, id, 'draft', 1);
    seam.dbs.set(t.tenantId, (real) => {
      const db = real as TenantDb;
      const read: TenantDb['read'] = async (fn) => {
        const answer = await db.read(fn);
        await plantIndexRow(t.tenantId, id, 'watching', 9);
        return answer;
      };
      return { ...db, read };
    });
    expect(await runStep(mendIndexStep, [t])).toEqual({ units: 0 });
    expect(await indexOf(t.tenantId)).toEqual({
      [id]: { state: 'watching', outcome: null, rev: 9 },
    });
  });

  it('passes by a tenant whose database fails, and takes away the rows of one that is gone', async () => {
    const [fails, beside] = [await newTenant(), await newTenant()];
    const gone = newId();
    strays.push(gone);
    await plantIndexRow(gone, newId(), 'running');
    const kept = newId();
    await plantIndexRow(fails.tenantId, kept, 'running');
    await plantIndexRow(beside.tenantId, newId(), 'running');
    seam.dbs.set(fails.tenantId, (real) => ({
      ...(real as TenantDb),
      read: () => Promise.reject(new Error('connection refused')),
    }));
    expect(await runStep(mendIndexStep, [fails, beside, gone])).toEqual({ units: 1 });
    // A tenant that did not answer has lost no row: nothing is known of its tests.
    expect(Object.keys(await indexOf(fails.tenantId))).toEqual([kept]);
    expect(await indexOf(beside.tenantId)).toEqual({});
    expect(await indexOf(gone)).toEqual({});
  });
});
