// The step `figures` of the hourly job of a tenant's tests, and the tick of one test for its kind (TAB2S07b): what
// is measured and judged, in which order and for how long, when the job asks to be run again, and what is told of
// missing results. What a slice and a verdict are is told by the stories.
// `pnpm test:split` runs it with the platform and the tenants in three databases.
import { type Actor, commitChange, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, tenantDatabases } from '@erp/db/testing';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  defineTestKind,
  putTenantTotals,
  readTenantTest,
  stopTenantTest,
  type TestKind,
  type TestRow,
  tenantReportOf,
  tickTenantTest,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  at,
  crowd,
  evenly,
  goal,
  iso,
  type PlannedUnit,
} from '../../../server-admin/test/experiments/figure-stories/home.ts';
import { figuresStep } from '../../src/experiments/figures.ts';
import { removeTestKindForTests } from '../../src/experiments/kinds.ts';
import { tenantTick } from '../../src/experiments/tenant-tick.ts';
import { jobContext } from './job-context.ts';
import {
  asTenantOwner,
  deleteIndexRows,
  plantPlanned,
  plantTest,
  tenantEvents,
  tenantTotals,
  tenantUnit,
} from './planted-tests.ts';
import { AHEAD } from './report-as-verdict.ts';
import { standIns } from './stand-in-kinds.ts';

type Measure = NonNullable<TestKind['measure']>;

const KEY = 'standin.tenant.ticked';
const NOW = at(5);
const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'tenant-figures-tick' };

const ones: Measure = async (_read, _goal, units) => new Map(units.map(({ unit }) => [unit, 1]));
const fails: Measure = async () => {
  throw new RangeError('someone@example.com owes 12');
};
/** What a kind that took too long is told by. */
const NO_ANSWER = { code: 'no_answer' };
const silent: Measure = () => new Promise(() => {});
/** What the two kinds with `measure` do; each case sets its own. */
let measure: Measure = ones;
let other: Measure = ones;
/** The tests whose units a kind was asked for, one entry per slice. */
let asked: string[] = [];
const testOf = new Map<string, string>();
const noting =
  (inner: () => Measure): Measure =>
  (read, aGoal, units) => {
    asked.push(testOf.get(units[0]?.unit ?? '') ?? 'unknown');
    return inner()(read, aGoal, units);
  };

const base = standIns().tenant;
const KINDS = {
  measured: { ...base, key: KEY, measure: noting(() => measure) },
  other: { ...base, key: `${KEY}.other`, measure: noting(() => other) },
  handed: { ...base, key: `${KEY}.handed` },
} satisfies Record<string, TestKind>;

interface Tenant extends TestTenant {
  db: TenantDb;
}
const tenants: Tenant[] = [];
async function newTenant(database?: string): Promise<Tenant> {
  const t = await createTestTenant(database === undefined ? {} : { database });
  const tenant = { ...t, db: getTenantDb(t.tenantId) };
  tenants.push(tenant);
  return tenant;
}
let t: Tenant;
let far: Tenant;
const reports: string[] = [];
/** The messages of the reports that name a kind of this file. */
const said = async (): Promise<string[]> => {
  await settleReports();
  return reports.flatMap((body) => body.match(/experiments: [^\n]*?\([A-Za-z0-9_]+\)/)?.[0] ?? []);
};

/**
 * A test of a kind that watches itself: the figures are the same, and the engine's watch, which runs in the same
 * job, decides nothing on them. What it does with them is in tenant-watch.test.ts, "the stored figures".
 */
async function open(
  units: readonly PlannedUnit[] = [],
  over: Partial<TestRow> = {},
  tenant = t,
): Promise<string> {
  const id = await plantTest(tenant, {
    ...evenly,
    ...{ kind: KEY, watchedBy: 'kind' },
    goals: [goal('chosen_1d')],
    ...over,
  });
  for (const { unit } of units) testOf.set(unit, id);
  if (units.length > 0) await plantPlanned(tenant, id, units);
  return id;
}
const tick = (now = NOW, over: Parameters<typeof jobContext>[1] = {}) =>
  tenantTick(jobContext(t.tenantId, over).ctx, { now });
/** The step alone, with another time for its slices. */
const tickFor = (forMs: number) => figuresStep({ forMs }).run(jobContext(t.tenantId).ctx, NOW);
const measuredOf = async (id: string, tenant = t) =>
  (await tenantTotals(tenant, id)).reduce((n, row) => n + row.n, 0);
const eventsOf = async (id: string, name = 'verdict') =>
  (await tenantEvents(t, id)).filter(({ event }) => event === name).map(({ detail }) => detail);

beforeAll(async () => {
  for (const kind of Object.values(KINDS)) defineTestKind(kind);
  far = await newTenant(tenantDatabases().at(-1)?.id);
});
beforeEach(async () => {
  t = await newTenant();
  measure = ones;
  other = ones;
  asked = [];
  reports.length = 0;
  resetReportThrottle();
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    reports.push(init.body);
    return new Response();
  });
});
afterEach(async () => {
  await settleReports();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  for (const kind of Object.values(KINDS)) removeTestKindForTests(kind.key);
  const ids = tenants.map(({ tenantId }) => tenantId);
  await deleteIndexRows(ids);
  for (const id of ids) await purgeTenant(id);
});

describe('tenant tick: a verdict', () => {
  /** 200 units of each version, of which 40 of `a` and 100 of `b` chose. */
  function proven(): PlannedUnit[] {
    const units = crowd('ab', 200, { from: at(0) });
    const chose = new Set([
      ...units.filter(({ version }) => version === 'a').slice(0, 40),
      ...units.filter(({ version }) => version === 'b').slice(0, 100),
    ]);
    const values = new Map(units.map((unit) => [unit.unit, chose.has(unit) ? 1 : 0]));
    measure = async (_read, _goal, list) =>
      new Map(list.map(({ unit }) => [unit, values.get(unit) ?? null]));
    return units;
  }

  it('is kept by the run that measured the units, once', async () => {
    const id = await open(proven(), { minDays: 1 });
    expect(await tick()).toBeUndefined();
    expect((await tenantTotals(t, id)).map(({ version, n, hits }) => [version, n, hits])).toEqual([
      ['a', 200, 40],
      ['b', 200, 100],
    ]);
    const kept = { state: 'winner', winner: 'b', drop: [], leadsDiffer: false };
    expect(await eventsOf(id)).toEqual([kept]);
    expect((await eventsOf(id, 'split_counts')).length).toBe(2);
    await tick(at(6));
    expect(await eventsOf(id)).toEqual([kept]);
    // No verdict moves a test.
    expect(await readTenantTest(t.db, id)).toMatchObject({ state: 'running', rev: 2 });
  });

  it('of a test whose results are handed in is kept too, and the end of the least days gives it', async () => {
    const id = await open([], { kind: KINDS.handed.key });
    await putTenantTotals(t.db, SYSTEM, { testId: id, source: 'account', seq: 1, rows: AHEAD });
    await tick(at(13, 23));
    expect(await eventsOf(id)).toMatchObject([{ state: 'too_early' }]);
    await tick(at(14));
    expect(await eventsOf(id)).toMatchObject([{ state: 'too_early' }, { state: 'winner' }]);
  });

  it('of an ended test closes its figures once', async () => {
    const id = await open(proven(), { minDays: 1 });
    await tick();
    await stopTenantTest(t.db, SYSTEM, id, { outcome: 'stopped', code: 'by_hand' }, { now: at(6) });
    for (const now of [at(6, 1), at(7)]) await tick(now);
    expect(await eventsOf(id, 'figures_closed')).toMatchObject([{ state: 'winner', days: 6 }]);
    expect(await eventsOf(id)).toHaveLength(1);
  });

  it('that cannot be kept does not keep the others', async () => {
    const bad = await open([], { kind: KINDS.handed.key });
    const good = await open([], { kind: KINDS.handed.key });
    const { ctx } = jobContext(t.tenantId);
    const commit: typeof ctx.commit = (change) =>
      change.object.id === bad
        ? Promise.reject(Object.assign(new Error('a secret'), { code: '57P01' }))
        : ctx.commit(change);
    expect(await tick(NOW, { commit })).toBeUndefined();
    expect(await eventsOf(good)).toMatchObject([{ state: 'too_early' }]);
    expect(await said()).toEqual(['experiments: the figures of a test (57P01)']);
    expect(reports.join()).not.toContain('a secret');
    await tick();
    expect(await eventsOf(bad)).toMatchObject([{ state: 'too_early' }]);
  });

  it('is not worked out for a kind this process does not know, which is reported', async () => {
    const id = await open(crowd('ab', 1, { from: at(0) }), { kind: `${KEY}.gone` });
    expect(await tick()).toBeUndefined();
    expect(await tenantEvents(t, id)).toEqual([]);
    expect(await said()).toEqual([
      `experiments: the figures of a test of the kind \\"${KEY}.gone\\" (kind_unknown)`,
    ]);
  });
});

describe('due units', () => {
  it('every test gets a slice before one gets two, the one that waits longest first', async () => {
    const second = await open(crowd('ab', 5, { from: at(2) }));
    const first = await open(crowd('a', 1_001, { from: at(1), step: 0 }));
    const third = await open(crowd('ab', 5, { from: at(3) }));
    expect(await tick()).toBeUndefined();
    expect(asked).toEqual([first, second, third, first, first]);
    expect(await measuredOf(first)).toBe(1_001);
  });

  it('goes on with the rest in the next run when the time is up, and counts each unit once', async () => {
    const id = await open(crowd('ab', 600, { from: at(1), step: 0 }));
    measure = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 1_100));
      return ones(...args);
    };
    // Time for one slice: the second would begin with less than two seconds.
    expect(await tickFor(3_000)).toEqual({ again: true });
    expect(await measuredOf(id)).toBe(500);
    // The verdict is not left to the last run.
    expect(await eventsOf(id)).toMatchObject([{ state: 'too_early' }]);
    expect(await tickFor(3_000)).toEqual({ again: true });
    expect(await tickFor(3_000)).toEqual({ again: false });
    expect(await measuredOf(id)).toBe(1_200);
    expect(asked).toEqual([id, id, id]);
  }, 20_000);

  it('that are only postponed are progress, and nothing is due any more', async () => {
    measure = async (_read, _goal, units) => new Map(units.map(({ unit }) => [unit, null]));
    const units = crowd('a', 501, { from: at(3), step: 0 });
    const id = await open(units);
    expect(await tick()).toBeUndefined();
    expect(asked).toEqual([id, id]);
    expect(await tenantUnit(t, id, units[0]?.unit ?? '')).toEqual({
      goalsDone: 0,
      dueAt: iso(5, 6),
    });
  });

  it('a kind that always throws ends the job, and the others are measured', async () => {
    other = fails;
    const bad = await open(crowd('ab', 2, { from: at(0) }), { kind: KINDS.other.key });
    expect(await tick()).toBeUndefined();
    expect(asked).toEqual([bad]);
    const good = await open(crowd('a', 501, { from: at(1), step: 0 }));
    asked = [];
    // There is progress now, and the units of the bad one are due all the same.
    expect(await tick()).toBeUndefined();
    expect(asked).toEqual([good, good, bad]);
    expect(await measuredOf(good)).toBe(501);
    expect(await measuredOf(bad)).toBe(0);
    expect(await said()).toEqual([
      `experiments: the figures of a test of the kind \\"${KINDS.other.key}\\" (measure_failed)`,
    ]);
    expect(reports.join()).not.toMatch(/someone@example|owes/);
    for (const name of [bad, good, t.tenantId]) expect(reports.join()).not.toContain(name);
  });

  it('a kind that never answers takes one run, and the next one measures the others first', async () => {
    other = silent;
    const hangs = await open(crowd('a', 1, { from: at(0) }), { kind: KINDS.other.key });
    const good = await open(crowd('ab', 2, { from: at(1) }));
    expect(await tickFor(3_000)).toEqual({ again: false });
    expect(asked).toEqual([hangs]);
    expect((await said()).join()).toContain('(no_answer)');
    asked = [];
    other = ones;
    expect(await tick(at(5, 1))).toBeUndefined();
    expect(asked).toEqual([good, hangs]);
    expect([await measuredOf(good), await measuredOf(hangs)]).toEqual([4, 1]);
    // It is one like the others again.
    asked = [];
    const late = await open(crowd('a', 1, { from: at(3) }));
    const early = await open(crowd('a', 1, { from: at(2) }), { kind: KINDS.other.key });
    await tick(at(5, 2));
    expect(asked).toEqual([early, late]);
  }, 20_000);

  it('a kind that is only slow is not taken for one that fails when others used the time', async () => {
    other = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 3_700));
      return ones(...args);
    };
    const quick = await open(crowd('ab', 2, { from: at(0) }));
    const slow = await open(crowd('ab', 2, { from: at(1) }), { kind: KINDS.other.key });
    expect(await tickFor(3_500)).toEqual({ again: true });
    expect(asked).toEqual([quick, slow]);
    expect(await said()).toEqual([]);
    expect(await tick()).toBeUndefined();
    expect(await measuredOf(slow)).toBe(4);
  }, 30_000);

  it('a kind that never answers after others were measured ends the job one run later', async () => {
    other = silent;
    const good = await open(crowd('ab', 2, { from: at(0) }));
    const hangs = await open(crowd('a', 1, { from: at(1) }), { kind: KINDS.other.key });
    expect(await tickFor(3_500)).toEqual({ again: true });
    expect(await tickFor(3_500)).toEqual({ again: false });
    expect(asked).toEqual([good, hangs, hangs]);
    expect((await said()).join()).toContain('(no_answer)');
    // It is known now: progress of the others does not bring another run for it.
    const next = await open(crowd('ab', 2, { from: at(2) }));
    asked = [];
    expect(await tickFor(3_500)).toEqual({ again: false });
    expect(asked).toEqual([next, hangs]);
  }, 30_000);

  it('a run that is cut off while a kind is asked leaves no mark on its test', async () => {
    const first = await open(crowd('ab', 2, { from: at(0) }));
    const second = await open(crowd('ab', 2, { from: at(1) }));
    const cut = new AbortController();
    measure = async (...args) => {
      cut.abort();
      return ones(...args);
    };
    // As the runner does: a run that is over commits nothing.
    const commit = () => Promise.reject(new Error('the run took too long'));
    const { ctx } = jobContext(t.tenantId, { signal: cut.signal, commit });
    expect(await figuresStep().run(ctx, NOW)).toEqual({ again: false });
    expect(asked).toEqual([first]);
    expect(await said()).toEqual([]);
    measure = ones;
    asked = [];
    await tick();
    expect(asked).toEqual([first, second]);
  });

  it('an open test without measure ends the job, though its units are due', async () => {
    const units = crowd('ab', 2, { from: at(0) });
    const id = await open(units, { kind: KINDS.handed.key });
    expect(await tick()).toBeUndefined();
    expect(asked).toEqual([]);
    expect(await tenantUnit(t, id, units[0]?.unit ?? '')).toEqual({ goalsDone: 0, dueAt: iso(1) });
    // Also one with a goal that cannot be measured, beside one that makes progress.
    const odd = await open(crowd('ab', 2, { from: at(0) }), { goals: [goal('chosen:1d')] });
    const good = await open(crowd('ab', 2, { from: at(1) }));
    expect(await tick()).toBeUndefined();
    expect([await measuredOf(odd), await measuredOf(good)]).toEqual([0, 4]);
  });

  it('begins no slice and no verdict once the run has ended', async () => {
    const id = await open(crowd('a', 1, { from: at(0) }));
    const { ctx } = jobContext(t.tenantId, { signal: AbortSignal.abort() });
    expect(await figuresStep().run(ctx, NOW)).toEqual({ again: false });
    expect(asked).toEqual([]);
    expect(await tenantEvents(t, id)).toEqual([]);
  });

  it('one query when nothing is there: no open test and no old units', async () => {
    const { ctx, statements } = jobContext(t.tenantId);
    expect(await tenantTick(ctx, { now: NOW })).toBeUndefined();
    expect(statements).toHaveLength(1);
  });
});

describe('missing results', () => {
  /** `gone` of `all` results of the winner goal never came, and many of the guard goal. */
  const plantMissing = async (id: string, gone: number, all: number) => {
    const rows: [string, string, number][] = [
      ['chosen_1d', 'a', 400],
      ['chosen_1d', 'b', all - gone - 400],
      ['chosen_1d:missing', 'a', gone - 1],
      ['chosen_1d:missing', 'b', 1],
      ['stayed_1d:missing', 'b', 300],
    ];
    for (const [name, version, n] of rows) {
      await asTenantOwner(
        t,
        `insert into tenant.experiment_totals
           (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
         values ($1::uuid, $2::uuid, $3, 1, $4, 'units', $5, 0, 0, 0)`,
        [t.tenantId, id, name, version, n],
      );
    }
  };
  const goals = [goal('chosen_1d'), goal('stayed_1d', { role: 'guard' })];
  const line = `experiments: more than 2 % of the results of a test of the kind \\"${KEY}\\" never came (experiment_figures_missing)`;

  it('missing results are reported once a day for each test, by the kind and a code', async () => {
    const id = await open([], { goals, name: 'Words nobody may read' });
    await plantMissing(id, 21, 1_000);
    for (const hour of [0, 1, 23]) await tick(at(5, hour));
    expect(await said()).toEqual([line]);
    const second = await open([], { goals });
    await plantMissing(second, 30, 1_000);
    await tick(at(5, 23));
    expect(await said()).toEqual([line, line]);
    await tick(at(6));
    expect(await said()).toEqual([line, line, line, line]);
    for (const secret of [id, second, t.tenantId, 'Words nobody']) {
      expect(reports.join(), secret).not.toContain(secret);
    }
  });

  it('are not reported at 2 %, nor of an ended test', async () => {
    const id = await open([], { goals });
    await plantMissing(id, 20, 1_000);
    const ended = await open([], {
      goals,
      ...{ state: 'ended', outcome: 'stopped', outcomeCode: 'by_hand', endedAt: iso(4) },
    });
    await plantMissing(ended, 21, 1_000);
    await tick();
    expect(await said()).toEqual([]);
  });
});

describe('one test', () => {
  const now = (id: string, opts: Parameters<typeof tickTenantTest>[4] = {}) =>
    tickTenantTest(t.db, SYSTEM, id, NOW, opts);

  it('tickTenantTest answers the report after the due units and the verdict', async () => {
    const id = await open(crowd('ab', 300, { from: at(0) }));
    const neighbour = await open(crowd('ab', 1, { from: at(0) }));
    const report = await now(id.toUpperCase());
    expect(report).toMatchObject({ units: { a: 300, b: 300 }, verdict: 'too_early', days: 5 });
    expect(report).toEqual(await tenantReportOf(t.db, id, NOW));
    expect(asked).toEqual([id, id]);
    expect(await eventsOf(id)).toMatchObject([{ state: 'too_early' }]);
    expect(await tenantEvents(t, neighbour)).toEqual([]);
  });

  it('counts totals a kind handed in just before', async () => {
    const id = await open([], { kind: KINDS.handed.key, minDays: 1 });
    await putTenantTotals(t.db, SYSTEM, { testId: id, source: 'account', seq: 1, rows: AHEAD });
    expect(await now(id)).toMatchObject({ verdict: 'winner', winner: 'b' });
    expect(await eventsOf(id)).toMatchObject([{ state: 'winner' }]);
  });

  it('measures ten slices at most, each as a change of the caller', async () => {
    const id = await open(crowd('a', 5_001, { from: at(1), step: 0 }));
    const actions: string[] = [];
    const commit: typeof commitChange = (db, change) => {
      actions.push(change.action);
      return commitChange(db, change);
    };
    expect((await now(id, { commit })).units).toEqual({ a: 5_000, b: 0 });
    expect(actions).toEqual([...Array(10).fill('experiments.figures'), 'experiments.verdict']);
    expect((await now(id)).units).toEqual({ a: 5_001, b: 0 });
  }, 30_000);

  it('a kind that fails is reported, and the report is that of the figures there are', async () => {
    measure = fails;
    const id = await open(crowd('ab', 2, { from: at(0) }));
    expect(await now(id)).toMatchObject({ verdict: 'too_early', units: { a: 0, b: 0 } });
    expect(asked).toEqual([id]);
    expect((await said()).join()).toContain('(measure_failed)');
    // A database that fails is no answer.
    measure = ones;
    const commit = () => Promise.reject(new Error('the connection is gone'));
    await expect(now(id, { commit })).rejects.toThrow('the connection is gone');
  });

  it('a slice the time is too short for is no failure of the kind', async () => {
    let calls = 0;
    measure = (...args) => {
      calls += 1;
      return calls === 1 ? ones(...args) : Promise.reject(Object.assign(new Error(), NO_ANSWER));
    };
    const id = await open(crowd('a', 501, { from: at(1), step: 0 }));
    expect(await now(id)).toMatchObject({ units: { a: 500, b: 0 } });
    expect(calls).toBe(2);
    expect(await said()).toEqual([]);
    // The first slice had all the time there is.
    expect(await now(id)).toMatchObject({ units: { a: 500, b: 0 } });
    expect((await said()).join()).toContain('(no_answer)');
  });

  it('measures nothing once its signal ended, and still answers', async () => {
    const id = await open(crowd('ab', 2, { from: at(0) }));
    expect(await now(id, { signal: AbortSignal.abort() })).toMatchObject({ units: { a: 0, b: 0 } });
    expect(asked).toEqual([]);
  });

  it('of another tenant, or of none, is not found, and a person of the tenant is refused', async () => {
    const theirs = await open(crowd('ab', 1, { from: at(0) }), {}, far);
    for (const id of [theirs, newId(), 'no id']) {
      await expect(now(id), id).rejects.toMatchObject({ code: 'not_found' });
    }
    expect(asked).toEqual([]);
    expect(await measuredOf(theirs, far)).toBe(0);
    const person = { ...SYSTEM, userId: newId() };
    await expect(tickTenantTest(far.db, person, theirs, NOW)).rejects.toMatchObject({
      name: 'ForbiddenError',
    });
    expect(asked).toEqual([]);
  });
});
