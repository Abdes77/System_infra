// The time the steps of one tick share (TAB2S11b), what it leaves to the verdicts, and that the split is counted
// by the new statement as by the old one.
//
// erp_test is shared: the kinds here are this file's own, as in figures.test.ts.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { VersionKey } from '@erp/experiments';
import { defineTestKind, sizesToKeep, type TestKind } from '@erp/server/experiments';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { idFromAhead } from '../../../server/test/experiments/planted-tests.ts';
import { storedPlatformTest } from '../../../server/test/experiments/platform-tests.ts';
import { standIns } from '../../../server/test/experiments/stand-in-kinds.ts';
import { dueUnitsStep, verdictsStep } from '../../src/experiments/figures.ts';
import {
  experimentsPart,
  keepVerdict,
  type PlatformTickStep,
} from '../../src/experiments/index.ts';
import {
  endingAt,
  goingOnAfter,
  LATE_MS,
  leaving,
  leftOf,
  PART_UNTIL_MS,
  paced,
  TICK_MS,
} from '../../src/experiments/pace.ts';
import { PLATFORM_TICK_STEPS } from '../../src/experiments/tick.ts';
import { readCursor } from '../../src/fleet/cursors.ts';
import { FLEET_STOP_MARGIN_MS, runFleetTick } from '../../src/fleet/tick.ts';
import { at, crowd, evenly, goal, iso, planned, stage } from './figure-stories/home.ts';
import { deleteFigures, detailsOf, eventsOf, plantUnits } from './figures-platform-home.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The clock every tick of this file runs on, and what the work of a tick takes on it. */
const clock = vi.hoisted(() => ({ ms: 0, sliceMs: 0, verdictMs: 0, judged: [] as string[] }));
vi.mock('../../src/experiments/report.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/experiments/report.ts')>();
  const judge: typeof real.keepVerdict = (testId, ...rest) => {
    clock.ms += clock.verdictMs;
    clock.judged.push(testId);
    return real.keepVerdict(testId, ...rest);
  };
  return { ...real, keepVerdict: judge };
});

type StepContext = Parameters<PlatformTickStep['run']>[0];

const RUN = newId().slice(-12);
const ROOT = `tab2s11b_pace_${RUN}`;
const KIND = `standin.pace.r${RUN}`;
const BUDGET = 20_000;
const TICK_EVERY = 30_000;
const PASS = 300_000;

const base = standIns().platform;
const KINDS: TestKind[] = [
  {
    ...base,
    key: KIND,
    measure: async (_read, _goal, units) => {
      clock.ms += clock.sliceMs;
      return new Map(units.map(({ unit }) => [unit, 1]));
    },
  },
  { ...base, key: `${KIND}.handed` },
];

let prefix = '';
const made: string[] = [];
beforeAll(() => {
  for (const kind of KINDS) defineTestKind(kind);
});
beforeEach(() => {
  prefix = `${ROOT}_${newId().slice(-8)}`;
  Object.assign(clock, { ms: 0, sliceMs: 0, verdictMs: 0, judged: [] });
});
afterAll(async () => {
  for (const kind of KINDS) removeTestKindForTests(kind.key);
  await deleteFigures(made);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name like $1', [`${ROOT}%`]),
  );
});

async function open(over: Parameters<typeof storedPlatformTest>[0] = {}): Promise<string> {
  const { id = newId() } = over;
  made.push(id);
  await storedPlatformTest({ ...evenly, kind: KIND, goals: [goal('chosen_1d')], ...over, id });
  return id;
}
/**
 * An id behind the tests of every other file, and before those figures.test.ts puts at the very end, so neither file's
 * tests come between the other's.
 */
const idBehindOthers = () => idFromAhead().replace(/^f{8}/, 'fffffffe');

/** One fleet tick on the clock of this file; answers what it took and what the part said. */
async function tick(now: Date, steps: readonly PlatformTickStep[]) {
  const { parts, elapsedMs } = await runFleetTick({
    budgetMs: BUDGET,
    now,
    clock: () => clock.ms,
    cursorPrefix: prefix,
    parts: [experimentsPart({ steps })],
  });
  expect(parts.experiments?.detail).not.toHaveProperty('error');
  return { ms: elapsedMs, detail: parts.experiments?.detail };
}
const cursor = () => readCursor(`${prefix}.experiments.verdicts`);

describe('the time of the tick', () => {
  /** A tick with `left` to give, and how often it was asked. */
  function context(left = BUDGET) {
    const seen = { left, asked: 0 };
    const ctx: StepContext = {
      now: new Date(),
      cursorPrefix: prefix,
      left: () => {
        seen.asked += 1;
        return seen.left;
      },
    };
    return { ctx, seen };
  }

  it('leftOf answers the budget and notes what the first step saw, once per tick', () => {
    const { ctx, seen } = context();
    expect(leftOf(ctx)).toBe(BUDGET);
    seen.left -= TICK_MS - 1;
    expect(leftOf(ctx)).toBe(BUDGET - TICK_MS + 1);
    expect(seen.asked).toBe(2);
    // A step that has had its own share goes on while the tick is young, and not a millisecond longer.
    const goesOn = paced(ctx, 0);
    expect(seen.asked).toBe(2);
    expect(goesOn()).toBe(true);
    seen.left -= 1;
    expect(goesOn()).toBe(false);
    expect(seen.asked).toBe(4);
    // Another tick begins anew.
    expect(paced(context(BUDGET - 10_000).ctx, 0)()).toBe(true);
  });

  it('a step has its least share in a tick whose time is over, from its first question on', () => {
    const { ctx, seen } = context();
    leftOf(ctx);
    const first = paced(ctx, 50);
    seen.left -= 5_000;
    expect(first()).toBe(true);
    seen.left -= 49;
    expect(first()).toBe(true);
    seen.left -= 1;
    expect(first()).toBe(false);
    // The next step has a share of its own.
    const second = paced(ctx, 50);
    expect(second()).toBe(true);
    expect(first()).toBe(false);
  });

  it('no share is worth more than the margin of the budget', () => {
    const { ctx, seen } = context(FLEET_STOP_MARGIN_MS);
    expect(paced(ctx, 400)()).toBe(true);
    seen.left -= 1;
    expect(paced(ctx, 400)()).toBe(false);
    expect(paced(context(FLEET_STOP_MARGIN_MS - 1).ctx, 400)()).toBe(false);
  });

  it('a step that leaves some of the budget to others has the time of the tick, not one of its own', () => {
    const { ctx, seen } = context();
    leftOf(ctx);
    seen.left -= TICK_MS - 1;
    const own = leaving(ctx, 3_000);
    expect(own.left()).toBe(BUDGET - TICK_MS + 1 - 3_000);
    const goesOn = paced(own, 0);
    expect(goesOn()).toBe(true);
    seen.left -= 1;
    expect(goesOn()).toBe(false);
    // Its margin begins earlier than that of the steps after it.
    seen.left = FLEET_STOP_MARGIN_MS + 3_000;
    expect(paced(leaving(ctx, 3_000), 400)()).toBe(true);
    seen.left -= 1;
    expect(paced(leaving(ctx, 3_000), 400)()).toBe(false);
    expect(paced(ctx, 400)()).toBe(true);

    // Also when it is the first that asks.
    const young = context();
    expect(leftOf(leaving(young.ctx, 3_000))).toBe(BUDGET - 3_000);
    young.seen.left -= TICK_MS;
    const next = paced(young.ctx, 50);
    expect(next()).toBe(true);
    young.seen.left -= 50;
    expect(next()).toBe(false);
  });

  it('a share that gives way is short in a tick that is late, and in no other', () => {
    const { ctx, seen } = context();
    leftOf(ctx);
    seen.left -= LATE_MS - 30;
    const early = paced(ctx, 50, { givesWay: true });
    expect(early()).toBe(true);
    seen.left -= 29;
    expect(early()).toBe(true);
    // The tick is late now, and the step has had more than the short share.
    seen.left -= 1;
    expect(early()).toBe(false);
    const late = paced(ctx, 50, { givesWay: true });
    expect(late()).toBe(true);
    seen.left -= 14;
    expect(late()).toBe(true);
    seen.left -= 1;
    expect(late()).toBe(false);
    // One that does not give way has its whole share however late it is, and each step does some work.
    const whole = paced(ctx, 50);
    expect(whole()).toBe(true);
    seen.left -= 5_000;
    expect(paced(ctx, 50, { givesWay: true })()).toBe(true);
  });

  it('a part that is not done goes on until its own end of the tick, and never under the margin', () => {
    const { ctx, seen } = context();
    leftOf(ctx);
    seen.left -= TICK_MS;
    let isDue = true;
    const goesOn = paced(ctx, 200, { isDue: () => isDue });
    expect(goesOn()).toBe(true);
    seen.left -= 200;
    expect(goesOn()).toBe(true);
    isDue = false;
    expect(goesOn()).toBe(false);
    isDue = true;
    seen.left = BUDGET - PART_UNTIL_MS + 1;
    expect(goesOn()).toBe(true);
    seen.left -= 1;
    expect(goesOn()).toBe(false);
    // The least share is there also after that end.
    const late = paced(ctx, 200, { isDue: () => isDue });
    expect(late()).toBe(true);
    seen.left -= 199;
    expect(late()).toBe(true);
    seen.left -= 1;
    expect(late()).toBe(false);
    seen.left = FLEET_STOP_MARGIN_MS - 1;
    expect(paced(ctx, 200, { isDue: () => true })()).toBe(false);
  });

  it('a step that ends early has done some pieces, and the piece that runs keeps its time', () => {
    const { ctx, seen } = context();
    leftOf(ctx);
    const own = leaving(ctx, 3_000);
    const ending = endingAt(own, 750, 2);
    seen.left -= 749;
    expect(ending.left()).toBe(BUDGET - 749 - 3_000);
    seen.left -= 1_000;
    // Late already, but it was asked once only.
    expect(ending.left()).toBe(BUDGET - 1_749 - 3_000);
    expect(ending.left()).toBe(0);
    const young = endingAt(context().ctx, 750, 2);
    for (let i = 0; i < 5; i += 1) expect(young.left()).toBe(BUDGET);
  });

  it('goes on behind the last one, and with the first after the last of all', () => {
    const items = ['b', 'd', 'f'].map((id) => ({ id }));
    const from = (after: unknown) =>
      goingOnAfter(items, after)
        .map(({ id }) => id)
        .join('');
    expect(['a', 'b', 'c', 'd', 'f', 'g'].map(from)).toEqual([
      ...['bdf', 'dfb', 'dfb', 'fbd', 'bdf', 'bdf'],
    ]);
    expect([undefined, null, 7].map(from)).toEqual(['bdf', 'bdf', 'bdf']);
    expect(goingOnAfter([], 'a')).toEqual([]);
  });
});

describe('verdicts', () => {
  const START = at(14);
  const later = (ms: number) => new Date(START.getTime() + ms);

  it('verdicts have their share in a tick that due units filled', async () => {
    // The position moves on past the tests of other files too: one that is planted between the fourth and the fifth
    // would stand in it.
    const ids: string[] = [];
    for (let i = 0; i < 6; i += 1) ids.push(await open({ id: idBehindOthers() }));
    ids.sort();
    for (const id of ids) await plantUnits(id, crowd('ab', 1, { from: at(3) }));
    // Each slice takes a second, so the tick is over long before the verdicts begin.
    Object.assign(clock, { sliceMs: 1_000, verdictMs: 100 });
    const first = await tick(START, [dueUnitsStep, verdictsStep]);
    expect(first).toEqual({
      ms: 6_400,
      detail: { 'due-units': 12, verdicts: 4, stopped: 'budget' },
    });
    expect(clock.judged).toEqual(ids.slice(0, 4));
    expect(await cursor()).toMatchObject({ after: ids[3], done: false });
    const second = await tick(later(TICK_EVERY), [dueUnitsStep, verdictsStep]);
    expect(second).toEqual({ ms: 200, detail: { 'due-units': 0, verdicts: 2 } });
    expect(clock.judged).toEqual(ids);

    // In a tick nothing else filled they go on until its time is over, and no longer.
    const all = await tick(later(PASS), [verdictsStep]);
    expect(all.detail).toEqual({ verdicts: 0 });
    clock.verdictMs = 400;
    prefix = `${prefix}_2`;
    expect(await tick(START, [verdictsStep])).toEqual({
      ms: 1_600,
      detail: { verdicts: 4, stopped: 'budget' },
    });
  });

  it('as steps of the product they share one time, with what they leave to the watch', async () => {
    const steps = PLATFORM_TICK_STEPS.filter(({ name }) =>
      ['due-units', 'verdicts'].includes(name),
    );
    for (let i = 0; i < 6; i += 1) {
      await plantUnits(await open({ id: idBehindOthers() }), crowd('ab', 1, { from: at(3) }));
    }
    Object.assign(clock, { sliceMs: 300, verdictMs: 100 });
    // The slices take 1,800 ms; verdicts that counted from their own beginning would go on for 1,400 more.
    expect(await tick(START, steps)).toEqual({
      ms: 2_200,
      detail: { 'due-units': 12, verdicts: 4, stopped: 'budget' },
    });
  });

  it('due units of many tests end early in a tick, and the next one begins with those that wait longest', async () => {
    const steps = PLATFORM_TICK_STEPS.filter(({ name }) =>
      ['due-units', 'verdicts'].includes(name),
    );
    const ids: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      ids.push(await open({ id: idBehindOthers() }));
      // Each test's units are due a minute after those of the one before.
      await plantUnits(ids[i] as string, crowd('ab', 1, { from: at(3, 0, i) }));
    }
    const settled = async () => {
      const rows = await authDb('admin').query<{ id: string }>(
        `select distinct test_id::text as id from platform.experiment_units
          where test_id = any($1::uuid[]) and goals_done = 1`,
        [ids],
      );
      const done = new Set(rows.map(({ id }) => id));
      return ids.filter((id) => done.has(id));
    };
    Object.assign(clock, { sliceMs: 70, verdictMs: 30 });
    const first = await tick(START, steps);
    // 11 slices of 70 ms bring the tick over 750; the verdicts have the time until it is 1,350 ms old.
    expect(first.detail).toMatchObject({ 'due-units': 22, stopped: 'budget' });
    expect(first.ms).toBeLessThanOrEqual(TICK_MS + 30);
    expect(await settled()).toEqual(ids.slice(0, 11));
    const second = await tick(later(TICK_EVERY), steps);
    expect(second.detail).toMatchObject({ 'due-units': 18 });
    expect(await settled()).toEqual(ids);
  });

  it('a pass over several ticks judges each test once', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 200; i += 1) ids.push(await open({ kind: `${KIND}.handed` }));
    ids.sort();
    // Every tick is full before the verdicts begin, and a verdict takes more than the 10 ms that were measured.
    const full: PlatformTickStep = {
      name: 'full',
      run: async (ctx) => {
        leftOf(ctx);
        clock.ms += TICK_MS;
        return { units: 0 };
      },
    };
    clock.verdictMs = 15;
    let ticks = 0;
    do {
      const { ms } = await tick(later(ticks * TICK_EVERY), [full, verdictsStep]);
      expect(ms).toBeLessThanOrEqual(2_000);
      ticks += 1;
    } while (!(await cursor())?.done && ticks < 100);
    // Of this file's kinds are the tests of the case before too; they are done in the same pass.
    const mine = clock.judged.filter((id) => ids.includes(id));
    expect(mine).toEqual(ids);
    expect(new Set(clock.judged).size).toBe(clock.judged.length);
    expect(ticks).toBeGreaterThan(1);
    expect(ticks * TICK_EVERY).toBeLessThanOrEqual(PASS);
    expect(await cursor()).toMatchObject({ start: START.toISOString(), done: true });
  }, 60_000);
});

describe('the split', () => {
  type Kept = { stage: number; units: number; counts: Record<string, number> };
  /** What the statement of TAB2S04c counts, which compared each unit with each size. */
  async function countedBefore(
    testId: string,
    no: number,
    sizes: readonly number[],
  ): Promise<Kept[]> {
    const rows = await authDb('admin').query<{ size: number; version: VersionKey; n: number }>(
      `select s.size, u.version, count(*)::int as n
         from (select version, row_number() over (order by seen_at, unit) as place
                 from platform.experiment_units
                where test_id = $1::uuid and stage = $2::int and counted
                order by seen_at, unit limit $3::int) u
         join unnest($4::int[]) as s(size) on u.place <= s.size
        group by s.size, u.version`,
      [testId, no, Math.max(...sizes), sizes],
    );
    return sizes.map((size) => ({
      stage: no,
      units: size,
      counts: Object.fromEntries(
        rows.filter((row) => row.size === size).map(({ version, n }) => [version, n]),
      ),
    }));
  }

  it('the first units of a stage are read in their order, and nobody sorts them', async () => {
    const id = await open();
    await plantUnits(id, crowd('ab', 200, { from: at(1) }));
    const plan = await authDb('admin').transaction(async (tx) => {
      // The table of the tests is small, so the planner is told what it finds out by itself at 50,000 units a test.
      await tx.query('set local enable_seqscan = off');
      await tx.query('set local enable_sort = off');
      const rows = await tx.query<{ 'QUERY PLAN': string }>(
        `explain select version, row_number() over (order by seen_at, unit) as place
           from platform.experiment_units
          where test_id = '${id}'::uuid and stage = 1 and counted
          order by seen_at, unit limit 200`,
      );
      return rows.map((row) => row['QUERY PLAN']).join('\n');
    });
    expect(plan).toContain('Index Only Scan using experiment_units_split_idx');
    expect(plan).not.toMatch(/\bSort\b/);
  });

  it('the split is counted as before', async () => {
    const id = await open({
      stages: [
        stage(1, 0, { a: 5000, b: 5000 }),
        stage(2, 3, { a: 3000, b: 3000, c: 4000 }),
        stage(3, 6, { a: 3000, b: 3000, c: 4000 }),
      ],
      versions: (['a', 'b', 'c'] as const).map((key) => ({
        key,
        ref: `ref ${key}`,
        content: null,
        droppedAt: null,
        dropCode: null,
      })),
    });
    // The versions change with the time, so each size has another split. Stage 2 is one crowd at one moment: only
    // the names of the units order it. Stage 3 is one short of its second size.
    const none = Array.from({ length: 300 }, (_, i) =>
      planned('b', iso(i % 2 ? 1 : 4), { stage: i % 2 ? 1 : 2, counted: false }),
    );
    await plantUnits(id, [
      ...crowd('aab', 70, { from: at(1) }),
      ...crowd('abbb', 400, { from: at(1, 6) }),
      ...crowd('a', 13, { from: at(2, 20) }),
      ...crowd('abcc', 217, { stage: 2, from: at(4), step: 0 }),
      ...crowd('acb', 133, { stage: 3, from: at(7) }),
      ...none,
    ]);
    const drawn = new Map([
      [1, 210 + 1_600 + 13],
      [2, 868],
      [3, 399],
    ]);
    const wanted: Kept[] = [];
    for (const [no, units] of drawn) {
      wanted.push(...(await countedBefore(id, no, sizesToKeep(units, []))));
    }
    expect(wanted.map(({ stage: no, units }) => [no, units])).toEqual([
      [1, 200],
      [1, 400],
      [1, 800],
      [1, 1_600],
      [2, 200],
      [2, 400],
      [2, 800],
      [3, 200],
    ]);
    await keepVerdict(id, at(8));
    const kept = async () =>
      detailsOf<Kept>(await eventsOf(id), 'split_counts').sort(
        (x, y) => x.stage - y.stage || x.units - y.units,
      );
    expect(await kept()).toEqual(wanted);

    // Later only the sizes that are new are counted: one of stage 3 alone.
    await plantUnits(id, crowd('b', 1, { stage: 3, from: at(8, 1) }));
    await keepVerdict(id, at(8, 2));
    expect(await kept()).toEqual([...wanted, ...(await countedBefore(id, 3, [400]))]);
  });
});
