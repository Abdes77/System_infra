// The steps `due-units` and `verdicts` of the platform's tick, and the alert for missing results (TAB2S07a).
//
// erp_test is shared: the kinds here are this file's own. The steps judge only tests of a kind their process knows,
// so they never touch a test of another file, and what they count is this file's alone.
import { randomUUID } from 'node:crypto';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import { defineTestKind, type TestKind, type TestRow } from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { idFromAhead } from '../../../server/test/experiments/planted-tests.ts';
import {
  changePlatformTest,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import {
  AHEAD,
  chose,
  type Handed,
  ONE_WORSE,
  THREE,
} from '../../../server/test/experiments/report-as-verdict.ts';
import { standIns } from '../../../server/test/experiments/stand-in-kinds.ts';
import { dueUnitsStep, figuresMissingRule, verdictsStep } from '../../src/experiments/figures.ts';
import {
  experimentsPart,
  PLATFORM_TICK_STEPS,
  type PlatformTickStep,
  putPlatformTotals,
  stopPlatformTest,
} from '../../src/experiments/index.ts';
import { type AlertRule, defineAlertRule, evaluateRules } from '../../src/fleet/alerts.ts';
import { readCursor } from '../../src/fleet/cursors.ts';
import { alertText } from '../../src/fleet/text.ts';
import { FLEET_STOP_MARGIN_MS } from '../../src/fleet/tick.ts';
import { at, crowd, evenly, goal, iso, type PlannedUnit, planned } from './figure-stories/home.ts';
import {
  deleteFigures,
  dropVersion,
  eventsOf,
  plantUnits,
  STOPPED,
  totalsOf,
} from './figures-platform-home.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What the steps asked of the two files below them, in order. */
const asked = vi.hoisted(() => ({
  slices: [] as { testId: string; limitMs?: number }[],
  verdicts: [] as string[],
  /** `keepVerdict` of these tests throws. */
  broken: new Set<string>(),
}));
vi.mock('../../src/experiments/measure.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/experiments/measure.ts')>();
  const measurePlatformSlice: typeof real.measurePlatformSlice = (testId, now, deps) => {
    asked.slices.push({ testId, limitMs: deps?.limitMs });
    return real.measurePlatformSlice(testId, now, deps);
  };
  return { ...real, measurePlatformSlice };
});
vi.mock('../../src/experiments/report.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/experiments/report.ts')>();
  const keepVerdict: typeof real.keepVerdict = async (testId, ...rest) => {
    asked.verdicts.push(testId);
    if (asked.broken.has(testId)) throw Object.assign(new Error('a secret'), { code: 'away' });
    return real.keepVerdict(testId, ...rest);
  };
  return { ...real, keepVerdict };
});

type Measure = NonNullable<TestKind['measure']>;

const db = authDb('admin');
const RUN = randomUUID().slice(0, 8);
const KEY = `standin.figures.r${RUN}`;
const ROOT = `tab2s07a_${RUN}`;
const PLENTY = 60_000;
const MINUTE = 60_000;
const later = (from: Date, ms: number) => new Date(from.getTime() + ms);

/** 1 for every unit. */
const ones: Measure = async (_read, _goal, units) => new Map(units.map(({ unit }) => [unit, 1]));
/** What the two kinds with `measure` do; each case sets its own. */
let measure: Measure = ones;
let other: Measure = ones;

const base = standIns().platform;
const KINDS = {
  measured: { ...base, key: KEY, measure: (...args) => measure(...args) },
  other: { ...base, key: `${KEY}.other`, measure: (...args) => other(...args) },
  handed: { ...base, key: `${KEY}.handed` },
  watchesItself: { ...base, key: `${KEY}.itself`, watchedBy: 'kind' },
} satisfies Record<string, TestKind>;

const made: string[] = [];
async function open(
  { units = [], rows }: { units?: readonly PlannedUnit[]; rows?: readonly Handed[] } = {},
  over: Partial<TestRow> = {},
): Promise<string> {
  const { id = newId() } = over;
  made.push(id);
  await storedPlatformTest({ ...evenly, kind: KEY, goals: [goal('chosen_1d')], ...over, id });
  if (units.length > 0) await plantUnits(id, units);
  if (rows) await put(id, rows);
  return id;
}
/** A test whose results are handed in: b is proven ahead from day 14 on. */
const ahead = (over: Partial<TestRow> = {}) =>
  open({ rows: AHEAD }, { kind: KINDS.handed.key, ...over });
const put = (testId: string, rows: readonly Handed[], source = 'account', seq = 1) =>
  db.transaction((tx) => putPlatformTotals(tx, { testId, source, seq, rows }));
const stop = (id: string, now: Date) =>
  db.transaction((tx) => stopPlatformTest(tx, id, STOPPED, { origin: 'kind' }, now));
const namesOf = async (id: string) => (await eventsOf(id)).map(({ event }) => event);
const verdictsOf = async (id: string) =>
  (await eventsOf(id)).filter(({ event }) => event === 'verdict').map((e) => e.detail);

let prefix = '';
const run = (
  step: PlatformTickStep,
  now: Date,
  left: () => number = () => PLENTY,
): ReturnType<PlatformTickStep['run']> => step.run({ now, left, cursorPrefix: prefix });
/** A budget that is there `times` times it is asked for. */
const budgetFor = (times: number) => () => (times-- > 0 ? PLENTY : FLEET_STOP_MARGIN_MS - 1);
const cursorOf = (step: PlatformTickStep) => readCursor(`${prefix}.experiments.${step.name}`);
/** The ids `verdicts` worked out since the last call. */
const workedOut = () => asked.verdicts.splice(0);
const said = () =>
  vi
    .mocked(console.error)
    .mock.calls.map(([line]) => String(line))
    .filter((line) => line.includes(RUN));

beforeAll(() => {
  for (const kind of Object.values(KINDS)) defineTestKind(kind);
});
beforeEach(() => {
  prefix = `${ROOT}_${newId().slice(-8)}`;
  measure = ones;
  other = ones;
  asked.slices.length = 0;
  asked.verdicts.length = 0;
  asked.broken.clear();
  resetReportThrottle();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await settleReports();
  vi.restoreAllMocks();
  await deleteFigures(made.splice(0));
});
afterAll(async () => {
  for (const kind of Object.values(KINDS)) removeTestKindForTests(kind.key);
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.job_cursors where name like $1', [`${ROOT}%`]);
    await c.query('delete from platform.alerts where rule like $1', [`${ROOT}%`]);
  });
});

describe('due units', () => {
  const NOW = at(5);
  const order = () => asked.slices.map(({ testId }) => testId);
  const fails: Measure = async () => {
    throw new RangeError('someone@example.com owes 12');
  };

  it('every test gets a slice before one gets two, the one that waits longest first', async () => {
    const second = await open({ units: crowd('ab', 5, { from: at(2) }) });
    const first = await open({ units: crowd('a', 1_001, { from: at(1), step: 0 }) });
    const third = await open({ units: crowd('ab', 5, { from: at(3) }) });
    expect(await run(dueUnitsStep, NOW)).toEqual({ units: 1_021 });
    expect(order()).toEqual([first, second, third, first, first]);
    expect((await totalsOf(first)).map(({ n }) => n)).toEqual([1_001]);
    // Nothing is due any more, and nothing is asked.
    asked.slices.length = 0;
    expect(await run(dueUnitsStep, NOW)).toEqual({ units: 0 });
    expect(order()).toEqual([]);
  });

  it('a kind that fails does not stop the others, and is asked once', async () => {
    other = vi.fn(fails);
    const bad = await open({ units: crowd('ab', 2, { from: at(0) }) }, { kind: KINDS.other.key });
    const good = await open({ units: crowd('a', 501, { from: at(1), step: 0 }) });
    expect(await run(dueUnitsStep, NOW)).toEqual({ units: 501 });
    expect(order()).toEqual([bad, good, good]);
    expect(said()).toEqual([
      `experiments tick: due-units of the kind ${KINDS.other.key} failed for the test ${bad} (measure_failed)`,
    ]);
    expect(await totalsOf(bad)).toEqual([]);
  });

  it('a test whose slice failed is asked again five minutes later', async () => {
    other = vi.fn(fails);
    const bad = await open({ units: crowd('ab', 2, { from: at(0) }) }, { kind: KINDS.other.key });
    await run(dueUnitsStep, NOW);
    other = vi.fn(ones);
    for (const ms of [30_000, 299_999]) {
      expect(await run(dueUnitsStep, later(NOW, ms))).toEqual({ units: 0 });
    }
    expect(other).not.toHaveBeenCalled();
    expect(await run(dueUnitsStep, later(NOW, 300_000))).toEqual({ units: 4 });
    expect((await totalsOf(bad)).map(({ n }) => n)).toEqual([2, 2]);
  });

  it('a kind that never answers takes one tick, and the next one measures the others', async () => {
    other = () => new Promise(() => {});
    const hangs = await open({ units: crowd('a', 1, { from: at(0) }) }, { kind: KINDS.other.key });
    const good = await open({ units: crowd('ab', 2, { from: at(1) }) });
    // What is left of the tick, of a clock that really runs: just enough for one slice.
    const until = performance.now() + FLEET_STOP_MARGIN_MS + 2_100;
    const left = () => until - performance.now();
    expect(await run(dueUnitsStep, NOW, left)).toEqual({ units: 0, stopped: 'budget' });
    expect(order()).toEqual([hangs]);
    expect(said().join()).toContain('(no_answer)');
    // Its limit ended before the margin began.
    expect(left()).toBeGreaterThan(FLEET_STOP_MARGIN_MS - 500);
    asked.slices.length = 0;
    expect(await run(dueUnitsStep, later(NOW, 30_000))).toEqual({ units: 4 });
    expect(order()).toEqual([good]);
  });

  it('a slice starts with two seconds above the margin, and gets the rest, at most ten', async () => {
    const id = await open({ units: crowd('ab', 2, { from: at(0) }) });
    expect(await run(dueUnitsStep, NOW, () => FLEET_STOP_MARGIN_MS + 1_999)).toEqual({
      units: 0,
      stopped: 'budget',
    });
    expect(order()).toEqual([]);
    expect(await run(dueUnitsStep, NOW, () => FLEET_STOP_MARGIN_MS + 2_000)).toEqual({ units: 4 });
    const again = await open({ units: crowd('ab', 2, { from: at(0) }) });
    await run(dueUnitsStep, NOW, () => 20_000);
    expect(asked.slices).toEqual([
      { testId: id, limitMs: 2_000 },
      { testId: again, limitMs: 10_000 },
    ]);
  });

  it('a slow kind gets no slice it has no time for, and is not taken for one that fails', async () => {
    // A clock on which each slice takes four seconds.
    let rest = 12_000;
    measure = async (...args) => {
      rest -= 4_000;
      return ones(...args);
    };
    const id = await open({ units: crowd('a', 1_501, { from: at(0), step: 0 }) });
    expect(await run(dueUnitsStep, NOW, () => rest)).toEqual({ units: 1_000, stopped: 'budget' });
    expect(asked.slices.map(({ limitMs }) => limitMs)).toEqual([10_000, 6_000]);
    // The two seconds that are left are for the verdicts.
    expect(await run(verdictsStep, NOW, () => rest)).toEqual({ units: 1 });
    expect(said()).toEqual([]);
    // It does not rest: the next tick goes on with it.
    rest = 12_000;
    expect(await run(dueUnitsStep, later(NOW, 30_000), () => rest)).toEqual({ units: 501 });
    expect((await totalsOf(id)).map(({ n }) => n)).toEqual([1_501]);
  });

  it('tests without measure do not block the others, nor does a goal nobody can measure', async () => {
    const units = () => crowd('ab', 2, { from: at(0) });
    const handed = await open({ units: units() }, { kind: KINDS.handed.key });
    const badGoal = await open({ units: units() }, { goals: [goal('chosen:1d')] });
    const good = await open({ units: crowd('ab', 2, { from: at(1) }) });
    expect(await run(dueUnitsStep, NOW)).toEqual({ units: 4 });
    expect(order()).toEqual([badGoal, good]);
    expect(await totalsOf(handed)).toEqual([]);
    expect((await totalsOf(good)).map(({ n }) => n)).toEqual([2, 2]);
  });

  it('units another call holds are left to the next tick, not asked for until the time is gone', async () => {
    const id = await open({ units: crowd('ab', 2, { from: at(0) }) });
    await db.transaction(async (tx) => {
      await tx.query(
        'select 1 from platform.experiment_units where test_id = $1::uuid for update',
        [id],
      );
      expect(await run(dueUnitsStep, NOW)).toEqual({ units: 0 });
    });
    expect(order()).toEqual([id]);
    expect(await run(dueUnitsStep, later(NOW, 30_000))).toEqual({ units: 4 });
  });

  it('a unit without a value is postponed and not asked for twice in a tick', async () => {
    const nothing = vi.fn<Measure>(
      async (_read, _goal, units) => new Map(units.map(({ unit }) => [unit, null])),
    );
    measure = nothing;
    await open({ units: crowd('ab', 2, { from: at(3) }) });
    expect(await run(dueUnitsStep, NOW)).toEqual({ units: 4 });
    expect(nothing).toHaveBeenCalledTimes(1);
  });
});

describe('in the tick, before the watch', () => {
  const NOW = at(5);
  const step = (name: string) =>
    PLATFORM_TICK_STEPS.find((one) => one.name === name) as PlatformTickStep;

  it('a kind that takes all the time there is leaves the verdicts and the watch their part', async () => {
    const id = await open({ units: crowd('ab', 2, { from: at(0) }) });
    const none = { units: 0, stopped: 'budget' };
    // Two seconds for a slice, one for the verdicts and two for the watch.
    expect(await run(step('due-units'), NOW, () => FLEET_STOP_MARGIN_MS + 4_999)).toEqual(none);
    expect(asked.slices).toEqual([]);
    // The cron route has 12 seconds.
    await run(step('due-units'), NOW, () => 12_000);
    expect(asked.slices).toEqual([{ testId: id, limitMs: 7_000 }]);
    expect(await run(step('verdicts'), NOW, () => FLEET_STOP_MARGIN_MS + 1_999)).toEqual(none);
    expect(await run(step('verdicts'), NOW, () => FLEET_STOP_MARGIN_MS + 2_000)).toEqual({
      units: 1,
    });
  });
});

describe('verdicts', () => {
  const START = at(14);
  const pass = (n: number) => later(START, n * 5 * MINUTE);

  it('a verdict within five minutes of the results, by ticks of 30 seconds', async () => {
    // All 400 are seen on day 13 at 00:01, so they are due a minute after the first tick.
    const units = crowd('ab', 200, { from: at(13, 0, 1), step: 0 });
    const chosen = new Set(
      ['a', 'b'].flatMap((version) =>
        units
          .filter((unit) => unit.version === version)
          .slice(0, version === 'a' ? 40 : 100)
          .map(({ unit }) => unit),
      ),
    );
    measure = async (_read, _goal, due) =>
      new Map(due.map(({ unit }) => [unit, chosen.has(unit) ? 1 : 0]));
    const id = await open({ units });
    const part = experimentsPart({ steps: [dueUnitsStep, verdictsStep] });
    const told: unknown[] = [];
    for (let tick = 0; tick <= 12; tick += 1) {
      const now = later(START, tick * 30_000);
      const report = await part.run({ now, left: () => PLENTY, cursorPrefix: prefix });
      expect(report.detail).not.toHaveProperty('error');
      told.push((await verdictsOf(id)).at(-1));
    }
    const states = told.map((detail) => (detail as { state: string }).state);
    expect(states.slice(0, 10)).toEqual(Array(10).fill('too_early'));
    expect(told[10]).toEqual({ state: 'winner', winner: 'b', drop: [], leadsDiffer: false });
    // The first look, and the one after the results.
    expect(workedOut()).toEqual([id, id]);
    const [, winner] = (await eventsOf(id)).filter(({ event }) => event === 'verdict');
    expect(Date.parse(winner?.at ?? '') - at(14, 0, 1).getTime()).toBeLessThanOrEqual(5 * MINUTE);
  });

  it('nothing changed, nothing worked out; and never twice within five minutes', async () => {
    const id = await ahead();
    expect(await run(verdictsStep, START)).toEqual({ units: 1 });
    expect(workedOut()).toEqual([id]);
    expect(await run(verdictsStep, pass(1))).toEqual({ units: 0 });

    await put(id, [chose('a', 200, 100), chose('b', 200, 100)], 'account', 2);
    expect(await run(verdictsStep, later(pass(2), -1))).toEqual({ units: 0 });
    expect(workedOut()).toEqual([]);
    expect(await run(verdictsStep, pass(2))).toEqual({ units: 1 });
    expect(await verdictsOf(id)).toMatchObject([{ state: 'winner' }, { winner: null }]);
  });

  it('a change that is older than the newest total is seen too', async () => {
    const id = await ahead();
    await put(id, [chose('a', 1, 0), chose('b', 1, 0)], 'other');
    const move = (source: string, seconds: number) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.experiment_totals set updated_at = $3::timestamptz + make_interval(secs => $4)
            where test_id = $1::uuid and source = $2`,
          [id, source, iso(14), seconds],
        ),
      );
    await move('account', 0);
    await move('other', 60);
    await run(verdictsStep, START);
    // A transaction that began before the one of `other` and was committed after it.
    await move('account', 30);
    expect(await run(verdictsStep, pass(1))).toEqual({ units: 1 });
  });

  it('a drop brings a new verdict at the next pass, though no total changed', async () => {
    const id = await ahead({ ...THREE });
    await put(id, ONE_WORSE, 'account', 2);
    await run(verdictsStep, at(3));
    expect(await verdictsOf(id)).toMatchObject([{ drop: [{ key: 'b', goal: 0 }] }]);
    await dropVersion(id, 'b', at(3, 0, 1));
    // The drop alone is to be seen, not the `rev` a move leaves.
    await changePlatformTest(id, { rev: 2 });
    expect(await run(verdictsStep, at(3, 0, 5))).toEqual({ units: 1 });
    expect(await verdictsOf(id)).toMatchObject([{ drop: [{ key: 'b' }] }, { drop: [] }]);
  });

  it('the end of min_days gives the verdict without a new total', async () => {
    const id = await ahead();
    await run(verdictsStep, at(13, 23, 50));
    await run(verdictsStep, at(13, 23, 55));
    expect(await verdictsOf(id)).toMatchObject([{ state: 'too_early' }]);
    expect(workedOut()).toEqual([id]);
    await run(verdictsStep, at(14));
    expect(await verdictsOf(id)).toMatchObject([{ state: 'too_early' }, { state: 'winner' }]);
  });

  it('so do the last unit that waits after intake is over, and a new rev', async () => {
    const intakeUntil = iso(16, 12);
    const waits = planned('a', iso(16, 11));
    const id = await open({ units: [waits] }, { intakeUntil });
    await run(verdictsStep, at(16, 12));
    const settle = (due: string | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          'update platform.experiment_units set due_at = $2::timestamptz where test_id = $1::uuid',
          [id, due],
        ),
      );
    await settle(null);
    expect(await run(verdictsStep, at(16, 12, 5))).toEqual({ units: 1 });
    expect(await verdictsOf(id)).toMatchObject([{ state: 'too_early' }, { state: 'undecided' }]);
    await changePlatformTest(id, { rev: 7 });
    expect(await run(verdictsStep, at(16, 12, 10))).toEqual({ units: 1 });
    expect(await run(verdictsStep, at(16, 12, 15))).toEqual({ units: 0 });
  });

  it('the end of intake alone does it where the results are handed in', async () => {
    const id = await ahead({ intakeUntil: iso(16, 12) });
    await run(verdictsStep, at(16, 11));
    expect(await run(verdictsStep, at(16, 11, 55))).toEqual({ units: 0 });
    expect(await run(verdictsStep, at(16, 12))).toEqual({ units: 1 });
    expect(workedOut()).toEqual([id, id]);
  });

  it('a kind that watches itself is summed and judged in the same way', async () => {
    const id = await ahead({ kind: KINDS.watchesItself.key, watchedBy: 'kind' });
    expect(await run(verdictsStep, START)).toEqual({ units: 1 });
    expect(await verdictsOf(id)).toMatchObject([{ state: 'winner', winner: 'b' }]);
  });

  it('a budget that ends does the rest at the next tick', async () => {
    // Behind the tests of every other file: the position moves on past those too, so one that another file plants
    // between the second and the third would stand in it.
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) ids.push(await ahead({ id: idFromAhead() }));
    ids.sort();
    expect(await run(verdictsStep, START, budgetFor(2))).toEqual({ units: 2, stopped: 'budget' });
    expect(workedOut()).toEqual(ids.slice(0, 2));
    expect(await cursorOf(verdictsStep)).toMatchObject({
      start: START.toISOString(),
      after: ids[1],
      done: false,
    });
    expect(await run(verdictsStep, later(START, 30_000))).toEqual({ units: 1 });
    expect(workedOut()).toEqual(ids.slice(2));
    const { done, seen } = (await cursorOf(verdictsStep)) as { done: boolean; seen: object };
    expect(done).toBe(true);
    expect(Object.keys(seen).sort()).toEqual(ids);
    // Five minutes count from the start of the pass, not from its end.
    await changePlatformTest(ids[0] as string, { rev: 9 });
    expect(await run(verdictsStep, pass(1))).toEqual({ units: 1 });
  });

  it('a tick that is killed keeps nothing twice, and goes on where the position was written', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 30; i += 1) ids.push(await ahead());
    ids.sort();
    let turns = 0;
    const killed = () => {
      turns += 1;
      if (turns > 28) throw new Error('killed');
      return PLENTY;
    };
    await expect(run(verdictsStep, START, killed)).rejects.toThrow('killed');
    expect(workedOut()).toEqual(ids.slice(0, 28));
    expect(await run(verdictsStep, later(START, 30_000))).toEqual({ units: 5 });
    expect(workedOut()).toEqual(ids.slice(25));
    for (const id of ids) expect(await namesOf(id)).toEqual(['verdict']);
  }, 30_000);

  it('a test that fails does not stop the others, and is tried again at the next pass', async () => {
    const [bad, good] = [await ahead(), await ahead()].sort() as [string, string];
    asked.broken.add(bad);
    expect(await run(verdictsStep, START)).toEqual({ units: 1 });
    expect(workedOut()).toEqual([bad, good]);
    expect(said()).toEqual([
      `experiments tick: verdicts of the kind ${KINDS.handed.key} failed for the test ${bad} (away)`,
    ]);
    asked.broken.clear();
    expect(await run(verdictsStep, pass(1))).toEqual({ units: 1 });
    expect(workedOut()).toEqual([bad]);
  });

  it('an ended test is closed once, and leaves the cursor', async () => {
    const [id, stays] = [await ahead(), await ahead()];
    await run(verdictsStep, START);
    workedOut();
    const seen = async () =>
      Object.keys((await cursorOf(verdictsStep))?.seen as Record<string, string>).sort();
    expect(await seen()).toEqual([id, stays].sort());
    await stop(id, later(START, MINUTE));
    expect(await run(verdictsStep, pass(1))).toEqual({ units: 1 });
    expect(await run(verdictsStep, pass(2))).toEqual({ units: 0 });
    expect(workedOut()).toEqual([id]);
    expect((await namesOf(id)).filter((name) => name === 'figures_closed')).toHaveLength(1);
    expect(await seen()).toEqual([stays]);
  });

  it('a test of a kind this process does not know is not judged, and that is reported', async () => {
    const kind = `${KEY}.unknown`;
    const id = await ahead({ kind });
    const good = await ahead();
    expect(await run(verdictsStep, START)).toEqual({ units: 1 });
    expect(workedOut()).toEqual([good]);
    expect(await namesOf(id)).toEqual([]);
    expect(said()).toEqual([
      `experiments tick: verdicts of the kind ${kind} failed (kind_unknown)`,
    ]);
  });
});

describe('two ticks at once', () => {
  const units = () => crowd('ab', 600, { from: at(1), step: 0 });

  it('as a part: one works and the other does nothing', async () => {
    const id = await open({ units: units() });
    const part = experimentsPart({ steps: [dueUnitsStep, verdictsStep] });
    const context = { now: at(3), left: () => PLENTY, cursorPrefix: prefix };
    const both = await Promise.all([part.run(context), part.run(context)]);
    expect(both.map(({ ran }) => ran).sort()).toEqual([false, true]);
    expect(both.find(({ ran }) => ran)?.detail).toEqual({ 'due-units': 1_200, verdicts: 1 });
    expect((await totalsOf(id)).map(({ n }) => n)).toEqual([600, 600]);
  });

  it('when a lease ran out: each unit counts once, and one verdict is kept', async () => {
    const id = await open({ units: units() });
    for (const step of [dueUnitsStep, verdictsStep]) {
      await Promise.all([run(step, at(3)), run(step, at(3))]);
    }
    // What two slices held for each other is left to the next tick.
    await run(dueUnitsStep, at(3, 0, 1));
    expect((await totalsOf(id)).map(({ n }) => n)).toEqual([600, 600]);
    expect((await namesOf(id)).filter((name) => name === 'verdict')).toHaveLength(1);
  });
});

describe('the alert', () => {
  /** `missing` of `all` results of the winner goal never came. */
  async function missing(id: string, gone: number, all: number): Promise<void> {
    await withConn('migrator', 'platform', async (c) => {
      await c.query('delete from platform.experiment_totals where test_id = $1::uuid', [id]);
      const rows: [string, string, number][] = [
        ['chosen_1d', 'a', 400],
        ['chosen_1d', 'b', all - gone - 400],
        // Of both versions together, and of the winner goal alone.
        ['chosen_1d:missing', 'a', gone - 1],
        ['chosen_1d:missing', 'b', 1],
        ['stayed_1d:missing', 'b', 300],
      ];
      for (const [name, version, n] of rows) {
        await c.query(
          `insert into platform.experiment_totals (test_id, goal, stage, version, source, n, sum, squares, hits)
           values ($1::uuid, $2, 1, $3, 'units', $4, 0, 0, 0)`,
          [id, name, version, n],
        );
      }
    });
  }
  const goals = [goal('chosen_1d'), goal('stayed_1d', { role: 'guard' })];
  /** The rule under a code of this file: another file that evaluates the real one would resolve its alerts. */
  const CODE = `${ROOT}_missing`;
  const mine: AlertRule = defineAlertRule({
    ...figuresMissingRule,
    code: CODE,
    evaluate: async (ctx) =>
      (await figuresMissingRule.evaluate(ctx)).map((condition) => ({
        ...condition,
        key: condition.key.replace(figuresMissingRule.code, CODE),
      })),
  });
  const evaluate = (now: Date) => evaluateRules({ rules: [mine], now, deps: { env: {} } });
  const conditions = () => figuresMissingRule.evaluate({ now: at(3) });

  it('missing results raise the alert at 2.1 %, not at 2 %, and it resolves', async () => {
    const id = await open({}, { goals });
    await missing(id, 20, 1_000);
    expect(await conditions()).toEqual([]);
    expect(await evaluate(at(3))).toMatchObject({ opened: 0 });

    await missing(id, 21, 1_000);
    const params = { test: id, count: 21, percent: 2.1 };
    expect(await conditions()).toEqual([
      { key: `experiment_figures_missing:${id}`, subjectId: null, params },
    ]);
    expect(await evaluate(at(3, 1))).toMatchObject({ opened: 1, resolved: 0 });
    expect(await evaluate(at(3, 2))).toMatchObject({ opened: 0, updated: 1 });
    const { title, body } = alertText(figuresMissingRule.code, params);
    expect(title).toBe('A test is missing 2.1 % of its results');
    expect(body).toContain(id);
    expect(body).not.toContain('{{');

    await missing(id, 20, 1_000);
    expect(await evaluate(at(3, 3))).toMatchObject({ opened: 0, resolved: 1 });
  });

  it('a little over 2 % is not called 2, and an ended test has none', async () => {
    const id = await open({}, { goals });
    await missing(id, 21, 1_049);
    expect(await conditions()).toMatchObject([{ params: { count: 21, percent: 2.1 } }]);
    await stop(id, at(3));
    expect(await conditions()).toEqual([]);
  });

  it('is a warning about the platform, looked for every hour', () => {
    expect(figuresMissingRule).toMatchObject({
      severity: 'warning',
      subjectKind: 'platform',
      everySeconds: 3600,
    });
  });
});
