// Tests of the pure parts of tools/kpi/experiments.mjs: the arguments, the readings of KTB1 to KTB4 and of
// the parts `results` of KTB2 and `tick` of KTB4 (each at its target, past it, and from a measurement too small
// to mean anything), what counts as a broken history, the plans of the histories, whether their tests pass the
// real gates, the questions of KTB4, the room on the disk, what is written down and what is not, the deadlines
// and the environment of the children.
// The measurement itself (the database, the processes, the kills) is not run here.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seeded } from '../../../packages/ads-signals/test/random.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import { closeConnections, createTestTenant } from '../../../packages/db/src/testing.ts';
import {
  type GateRun,
  stageGate,
  startGate,
} from '../../../packages/server/src/experiments/gates.ts';
import { openTenantTests, openTests } from '../../../packages/server/src/experiments/open.ts';
import {
  standIns,
  useStandInKinds,
} from '../../../packages/server/test/experiments/stand-in-kinds.ts';
import {
  answerOf,
  DATABASE,
  deadlineOf,
  droppedAtEnd,
  experimentsEnv,
  findsPlantedImport,
  importsOutside,
  judge,
  judgeResults,
  KPIS,
  KTB1_SIZE,
  KTB2_SIZE,
  KTB3_SIZE,
  KTB4_CALLS,
  KTB4_SIZE,
  ktb1Reading,
  ktb2Reading,
  ktb3Reading,
  ktb4Reading,
  ktb4TickReading,
  lateOf,
  logLine,
  noRoom,
  overlappedOf,
  PART_KPIS,
  parseArgs,
  passesOf,
  RECORD_FILE,
  RESULTS_SIZE,
  refuseOtherDatabases,
  resultsReading,
  saveReading,
  TICK_COUNTS,
  watchRoundsOf,
  withDeadline,
} from '../experiments.mjs';
import {
  even,
  growingShares,
  historyPlan,
  inputFor,
  openNow,
  questionLists,
  resultsPlan,
  splitFails,
  writeLine,
} from '../experiments-child.ts';
import { brokenReading, exitCodeOf } from '../limits.mjs';

type Shares = ReturnType<typeof growingShares>[number];

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const MORE = { part: null, fault: null, units: null, gate: false };

describe('arguments', () => {
  it('measures every KPI of the table by default, a subset with --only', () => {
    expect(parseArgs([])).toEqual({ ...MORE, kpis: Object.keys(KPIS) });
    expect(parseArgs(['--only', 'KTB2,ktb1', '--gate'])).toEqual({
      ...MORE,
      kpis: ['KTB1', 'KTB2'],
      gate: true,
    });
    expect(parseArgs(['--only=KTB2', '--fault', 'overwrite'])).toEqual({
      ...MORE,
      kpis: ['KTB2'],
      fault: 'overwrite',
    });
    expect(parseArgs(['--only', 'KTB4', '--part', 'ask', '--units', '200000'])).toEqual({
      ...MORE,
      kpis: ['KTB4'],
      part: 'ask',
      units: 200_000,
    });
  });

  it('takes both parts of KTB4, each at a smaller size too', () => {
    for (const part of ['ask', 'tick']) {
      const wanted = { ...MORE, kpis: ['KTB4'], part };
      const argv = ['--only', 'KTB4', '--part', part];
      expect(parseArgs([...argv, '--gate'])).toEqual({ ...wanted, gate: true });
      expect(parseArgs([...argv, '--units', '1000'])).toEqual({ ...wanted, units: 1000 });
    }
  });

  it('takes the part of KTB2 with its own faults, and a number of histories for KTB10', () => {
    const part = { ...MORE, kpis: ['KTB2'], part: 'results' };
    expect(parseArgs(['--only', 'KTB2', '--part', 'results', '--gate'])).toEqual({
      ...part,
      gate: true,
    });
    for (const fault of PART_KPIS['KTB2-results'].faults) {
      const argv = ['--only', 'KTB2', '--part', 'results', '--fault', fault];
      expect(parseArgs(argv)).toEqual({ ...part, fault });
    }
    expect(parseArgs(['--only', 'KTB10', '--histories', '40'])).toEqual({
      ...MORE,
      kpis: ['KTB10'],
      histories: 40,
    });
  });

  it.each([
    [['--only', 'KTB2', '--part', 'results', '--fault', 'overwrite'], /--fault takes two-/],
    [['--only', 'KTB2', '--fault', 'no-comparison'], /--fault takes overwrite/],
    [['--only', 'KTB1,KTB2', '--part', 'results'], /no part "results"/],
    [['--only', 'KTB2', '--histories', '40'], /--histories/],
    [['--histories', '40'], /--histories/],
    [['--only', 'KTB10', '--histories', 'many'], /whole number/],
    [['--only', 'KTB10', '--histories', '0'], /whole number/],
    [['--only', 'KTB10', '--fault', 'overwrite'], /--fault/],
    [['--only', 'KTB1,KTB99'], /KTB99/],
    [['--only', ''], /--only/],
    [['--part', 'ask'], /no part "ask"/],
    [['--only', 'KTB2', '--fault', 'other'], /--fault/],
    [['--fault', 'overwrite'], /--fault/],
    [['--gates'], /gates/],
    [['--only', 'KTB3', '--part', 'ask'], /no part "ask"/],
    // As many units as the reading needs are no smaller set; each test gets as many as the others.
    [['--only', 'KTB4', '--units', '10000000'], /--units/],
    [['--only', 'KTB4', '--units', '1001'], /--units/],
    [['--only', 'KTB4', '--units', 'many'], /--units/],
    [['--only', 'KTB3', '--units', '1000'], /--units/],
  ])('refuses %j', (argv, why) => {
    expect(() => parseArgs(argv)).toThrow(why);
  });
});

describe('KTB1', () => {
  const stable = {
    tests: KTB1_SIZE.tests,
    compared: KTB1_SIZE.units,
    changed: 0,
    moved: 400_000,
    dbCompared: KTB1_SIZE.asked,
    dbChanged: 0,
    perStage: [300_000, 300_000, 400_000],
  };
  const even = { tests: KTB1_SIZE.splits, failed: 5, fewest: 5000 };

  it('passes with no change and five failing splits', () => {
    expect(ktb1Reading({ stable, even })).toMatchObject({ value: 0, pass: true });
  });

  it('misses with one change, in memory or in the database, and with six failing splits', () => {
    const changed = ktb1Reading({ stable: { ...stable, changed: 1 }, even });
    expect(changed).toMatchObject({ value: 1, pass: false });
    const stored = ktb1Reading({ stable: { ...stable, dbChanged: 1 }, even });
    expect(stored).toMatchObject({ value: 1, pass: false });
    expect(ktb1Reading({ stable, even: { ...even, failed: 6 } })).toMatchObject({ pass: false });
  });

  it.each([
    [{ compared: 999_999 }, {}],
    [{ tests: 199 }, {}],
    [{ dbCompared: 9_999 }, {}],
    [{ perStage: [500_000, 500_000, 0] }, {}],
    [{ moved: 0 }, {}],
    [{}, { tests: 999 }],
    [{}, { fewest: 4_999 }],
  ])('is no reading from too little: %j %j', (a, b) => {
    expect(() => ktb1Reading({ stable: { ...stable, ...a }, even: { ...even, ...b } })).toThrow(
      /KTB1/,
    );
  });
});

describe('the chi-square', () => {
  // 10,000 units, the first two versions d too many and d too few: twice d * d / the units wanted.
  it.each([
    // 10.76 and 10.89 around 10.828.
    [[5164, 4836], [5000, 5000], false],
    [[5165, 4835], [5000, 5000], true],
    // 13.78 and 13.94 around 13.816.
    [[4166, 3834, 2000], [4000, 4000, 2000], false],
    [[4167, 3833, 2000], [4000, 4000, 2000], true],
    // 16.13 and 16.36 around 16.266.
    [[2642, 2358, 2500, 2500], [2500, 2500, 2500, 2500], false],
    [[2643, 2357, 2500, 2500], [2500, 2500, 2500, 2500], true],
  ])('of %j units for %j parts fails at 0.001: %s', (seen, parts, fails) => {
    expect(splitFails(seen, parts)).toBe(fails);
  });

  it('refuses a draw that gives each version the same share', () => {
    expect(splitFails([2500, 2500], [5500, 4500])).toBe(true);
  });
});

describe('KTB2', () => {
  const sum = {
    histories: KTB2_SIZE.histories,
    inside: KTB2_SIZE.kills,
    compared: KTB2_SIZE.units,
    raced: KTB2_SIZE.raced,
    broken: 0,
    lost: 0,
    doubled: 0,
    changed: 0,
    acks: 80_000,
    people: 4000,
    unheard: 10,
    grown: 2000,
    kills: 300,
  };

  it('passes when nothing broke, with 200 kills inside a call', () => {
    expect(ktb2Reading(sum)).toMatchObject({ value: 0, pass: true });
  });

  it.each(['lost', 'doubled', 'changed'])('misses with one unit %s', (what) => {
    expect(ktb2Reading({ ...sum, [what]: 1 })).toMatchObject({ value: 1, pass: false });
  });

  it.each([{ inside: 199 }, { histories: 999 }, { compared: 19_999 }, { raced: 999 }])(
    'is no reading from too little: %j',
    (less) => {
      expect(() => ktb2Reading({ ...sum, ...less })).toThrow(/KTB2: .* fewer than/);
    },
  );
});

describe('KTB3', () => {
  const { calls, ...size } = KTB3_SIZE;
  /** 100 calls of each 100: the slowest 5 take `slow` ms, so the p95 is `ms`. */
  const times = (ms: number, count = calls) =>
    Array.from({ length: count }, (_, i) => (i % 100 < 5 ? 900 : i % 100 === 5 ? ms : 1));
  const state = (over: object = {}) => ({
    ms: { list: times(20), home: times(100) },
    sent: { list: { 27: 9, 28: 1 }, home: { 181: 10 } },
    timed: { list: 27 * calls, home: 180 * calls },
    texts: ['select 1', 'select 2'],
    platformTests: [0, 0],
    tenantTests: [0, 0],
    ...over,
  });
  const withTests = (over: object = {}) =>
    state({ platformTests: [200, 200], tenantTests: [20, 20], ...over });
  const measured = {
    size,
    homeCalls: 8,
    none: state(),
    open: withTests(),
    plantedImportFound: true,
    importsOutside: 0,
  };

  it('passes at 1.05 times, by the slower of the two loads', () => {
    const open = withTests({ ms: { list: times(20), home: times(105) } });
    expect(ktb3Reading({ ...measured, open })).toMatchObject({
      value: 1.05,
      pass: true,
      size: { deals: 5000, platformTests: 200, tenantTests: 20, blocks: 10 },
      counts: {
        listCallsNone: 1000,
        listCallsOpen: 1000,
        homeCallsNone: 1000,
        homeCallsOpen: 1000,
        statementsNone: 208,
        statementsOpen: 208,
        plantedImportFound: true,
        importsOutside: 0,
      },
    });
  });

  it('misses just over it, and never rounds that away', () => {
    for (const ms of [
      { list: times(20), home: times(105.001) },
      { list: times(21.1), home: times(100) },
    ]) {
      const { value, pass } = ktb3Reading({ ...measured, open: withTests({ ms }) });
      expect(value).toBeGreaterThan(1.05);
      expect(pass).toBe(false);
    }
  });

  it('misses with one statement more or less a call', () => {
    for (const list of [{ 28: 10 }, { 26: 10 }]) {
      const open = withTests({ sent: { list, home: { 181: 10 } } });
      const { counts, pass } = ktb3Reading({ ...measured, open });
      expect(counts.statementsOpen).not.toBe(counts.statementsNone);
      expect(pass).toBe(false);
    }
  });

  it('misses with a statement that came only with open tests, however seldom, and names it', () => {
    const texts = ['select 1', 'select 2', 'select * from platform_api.experiments_open()'];
    const reading = ktb3Reading({ ...measured, open: withTests({ texts }) });
    expect(reading).toMatchObject({ value: 1, pass: false, counts: { statementsOpen: 209 } });
    expect(reading.detail).toContain('experiments_open');
  });

  it('misses when a planted import is not found, or one stands outside the list', () => {
    expect(ktb3Reading({ ...measured, plantedImportFound: false })).toMatchObject({ pass: false });
    expect(ktb3Reading({ ...measured, importsOutside: 1 })).toMatchObject({ pass: false });
  });

  it.each([
    [{ size: { ...size, deals: 4999 } }, /deals/],
    [{ size: { ...size, blocks: 9 } }, /blocks/],
    [{ open: withTests({ platformTests: [200, 199] }) }, /platformTests/],
    [{ open: withTests({ tenantTests: [0, 20] }) }, /tenantTests/],
    [{ none: state({ ms: { list: times(20, 999), home: times(100) } }) }, /calls/],
    [{ none: state({ platformTests: [0, 1] }) }, /without tests/],
  ])('is no reading from too little, or from two states that do not differ: %#', (less, why) => {
    expect(() => ktb3Reading({ ...measured, ...less })).toThrow(why);
  });
});

describe('the look at the open tests', () => {
  it('leaves no list behind that would answer a page without a statement', async () => {
    const { tenantId } = await createTestTenant();
    expect(await openNow(tenantId)).toMatchObject({ tenantTests: 0 });
    await new Promise((done) => setTimeout(done, 5));
    const after = new Date().toISOString();
    const lists = [await openTests(), await openTenantTests(getTenantDb(tenantId))];
    for (const { readAt } of lists) expect(readAt >= after).toBe(true);
    // Without a look in between, a list is kept.
    expect(await openTests()).toBe(lists[0]);
  });
});

describe('the check of the imports', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ktb3-'));
    mkdirSync(join(root, 'packages/server/src/procedures'), { recursive: true });
    mkdirSync(join(root, 'apps'));
    writeFileSync(join(root, 'packages/server/src/procedures/records.ts'), 'export const a = 1;\n');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('finds an import planted in a copy, and leaves the repository as it is', () => {
    expect(importsOutside(root)).toEqual([]);
    expect(findsPlantedImport(root)).toBe(true);
    expect(importsOutside(root)).toEqual([]);
  });

  it('counts the imports outside the list', () => {
    const file = join(root, 'packages/server/src/procedures/me.ts');
    writeFileSync(file, "import '@erp/server/experiments';\nimport('../experiments/open.ts');\n");
    expect(importsOutside(root)).toHaveLength(2);
  });
});

describe('KTB4', () => {
  const times = (count: number, ms: number) =>
    Array.from({ length: count }, (_, i) => (i % 100 < 5 ? 80 : i % 100 === 5 ? ms : 1));
  const measured = {
    size: KTB4_SIZE,
    cached: times(KTB4_CALLS.cachedCalls, 3),
    fresh: times(KTB4_CALLS.freshCalls, 10),
    tenant: times(KTB4_CALLS.tenantCalls, 12.345),
    lists: { cached: [1], fresh: [2] },
    seed: '3 GB',
    plan: 'by its key',
  };

  it('passes at 10 ms, by the slower of the two ways to ask; the tenants are only told', () => {
    expect(ktb4Reading(measured)).toMatchObject({
      value: 10,
      pass: true,
      size: KTB4_SIZE,
      counts: { cachedCalls: 5000, freshCalls: 5000, tenantCalls: 1000, tenantP95Ms: 12.35 },
    });
  });

  it('misses just over it, with a kept or with a fresh list', () => {
    const over = times(5000, 10.001);
    expect(ktb4Reading({ ...measured, fresh: over })).toMatchObject({ value: 10.01, pass: false });
    expect(ktb4Reading({ ...measured, cached: over })).toMatchObject({ value: 10.01, pass: false });
  });

  it.each([
    [{ size: { ...KTB4_SIZE, units: 9_999_999 } }, /units/],
    [{ size: { ...KTB4_SIZE, tenants: 4999 } }, /tenants/],
    [{ size: { ...KTB4_SIZE, tenantTests: 9999 } }, /tenantTests/],
    [{ size: { ...KTB4_SIZE, platformTests: 199 } }, /platformTests/],
    [{ cached: times(4999, 1) }, /cachedCalls/],
    [{ fresh: times(4999, 1) }, /freshCalls/],
    [{ tenant: times(999, 1) }, /tenantCalls/],
  ])('is no reading from too little: %#', (less, why) => {
    expect(() => ktb4Reading({ ...measured, ...less })).toThrow(why);
  });

  it('seeds nothing on a disk with less than 15 GB free, or the part a smaller set needs', () => {
    expect(noRoom(15)).toBeNull();
    expect(noRoom(14.99)).toBe('KTB4 not measured: 14.9 GB free, 15 GB needed');
    expect(noRoom(3, 2_000_000)).toBeNull();
    expect(noRoom(2.9, 2_000_000)).toContain('3 GB needed');
  });
});

describe('KTB4, part tick', () => {
  /** Ticks that move 250 units each; every tenth works out the verdicts. */
  const ticksOf = (count: number, longest: number) =>
    Array.from({ length: count }, (_, i) => ({
      ms: i === 10 ? longest : 700,
      steps: {
        'due-units': { ms: 600, units: 250 },
        verdicts: { ms: i % 10 === 0 ? 50 : 0, units: i % 10 === 0 ? 200 : 0 },
      },
      stopped: i === 10,
    }));
  const none = { settled: 0, counted: 0, due: 0, judged: 0 };
  /** 5,000 runs: one in twenty is longer than the p95. */
  const runs = (count: number, ms: number) =>
    Array.from({ length: count }, (_, i) => (i % 20 === 0 ? 4000 : i % 20 === 1 ? ms : 60));
  const START = '2026-12-24T00:00:00.000Z';
  const NEXT = '2026-12-24T00:05:00.000Z';
  const measured = {
    size: KTB4_SIZE,
    ticks: ticksOf(60, 2000),
    passes: 6,
    // The first pass took two ticks, the second one.
    looks: [
      { start: START, after: 't1', done: false },
      ...Array.from({ length: 9 }, () => ({ start: START, after: 't3', done: true })),
      { start: NEXT, after: 't3', done: true },
    ],
    // One test in the first tick, the two others in the second, then all of them.
    watched: [
      { after: 't1', units: 1 },
      { after: 't3', units: 2 },
      ...Array.from({ length: 58 }, () => ({ after: null, units: 3 })),
    ],
    tests: ['t1', 't2', 't3'],
    count: 'one vacuum',
    platform: { before: none, after: { settled: 15_000, counted: 15_000, due: 3, judged: 200 } },
    tenant: {
      before: { ...none, due: 100_000 },
      after: { settled: 100_000, counted: 100_000, due: 0, judged: 10_000 },
    },
    round: { tenants: 5000, ms: runs(5000, 1000), minutes: 15, workers: 2 },
    revenue: { ms: 38, persons: 500 },
    seed: '3 GB',
  };
  type Measured = typeof measured;
  const less = (over: Partial<Record<keyof Measured, object | number>>) => ({
    ...measured,
    ...over,
  });

  it('passes at its three targets, and says what the numbers leave out', () => {
    const reading = ktb4TickReading(measured);
    expect(reading).toMatchObject({ value: 2000, pass: true, size: KTB4_SIZE });
    expect(reading.counts).toEqual({
      platformTicks: 60,
      verdictPasses: 6,
      dueUnits: 15_000,
      tenantTicks: 5000,
      platformMaxMs: 2000,
      tenantP95Ms: 1000,
      roundMinutes: 15,
      workers: 2,
    });
    expect(reading.detail).toMatch(/tick 11 \(due-units 600, verdicts 50\)/);
    expect(reading.detail).toMatch(/budget stopped: 1; 15,000 units settled .* 3 left due/);
    expect(reading.detail).toContain(
      'first over 2 ticks, the longest over 2, at most 300 s between two looks at the same test; one vacuum;',
    );
    expect(reading.detail).toContain(
      'the watch looked at every open test within its first 2 ticks, and never left one alone for longer than 2 ticks',
    );
    expect(reading.detail).toMatch(/answers cost nothing.* revenue takes 38.00 ms for 500 persons/);
  });

  it('misses just over each of them, and never rounds that away', () => {
    const { round } = measured;
    const slow = ktb4TickReading(less({ ticks: ticksOf(60, 2000.001) }));
    expect(slow).toMatchObject({ value: 2000.01, pass: false });
    const tenants = ktb4TickReading(less({ round: { ...round, ms: runs(5000, 1000.001) } }));
    expect(tenants).toMatchObject({ value: 2000, pass: false, counts: { tenantP95Ms: 1000.01 } });
    const late = ktb4TickReading(less({ round: { ...round, minutes: 15.001 } }));
    expect(late).toMatchObject({ value: 2000, pass: false, counts: { roundMinutes: 15.01 } });
    expect(ktb4TickReading(less({ round: { ...round, workers: 3 } })).pass).toBe(false);
  });

  it('counts the ticks of a pass and the time between two looks at one test by the cursor', () => {
    const tests = ['b', 'c', 'a'];
    const at = (start: string, after: string | null, done = false) => ({ start, after, done });
    // The first pass ends in its first tick. The second one, ten ticks later, reaches `a` at once, stands still
    // for a tick, and needs a third and a fourth for `b` and `c`.
    const one = Array.from({ length: 10 }, () => at(START, 'c', true));
    const two = [at(NEXT, 'a'), at(NEXT, 'a'), at(NEXT, 'b'), at(NEXT, 'c', true)];
    expect(passesOf([...one, ...two], tests)).toEqual({ lengths: [1, 4], gap: 13 });
    // A pass that has not ended has no length, and one that found no time looked at nothing.
    expect(passesOf([null, ...one, at(NEXT, null)], tests)).toEqual({ lengths: [1], gap: 0 });
    expect(passesOf([...one, ...two.slice(0, 3)], tests)).toEqual({ lengths: [1], gap: 12 });
  });

  it('counts the rounds of the watch by its cursor', () => {
    const tests = ['c', 'a', 'b', 'd'];
    const to = (after: string | null, units = 1) => ({ after, units });
    // Two ticks for the first round. `a` is looked at again in the third, `b` had to wait for the fourth.
    expect(watchRoundsOf([to('b', 2), to('d', 2), to('a'), to('d', 3)], tests)).toEqual({
      first: 2,
      longest: 3,
    });
    // A tick that looked at all of them leaves the position where it was.
    expect(watchRoundsOf([to('b', 2), to(null, 4), to('c'), to('b', 3)], tests)).toEqual({
      first: 2,
      longest: 2,
    });
    // Ticks without a look, one in the middle and three at the end.
    expect(watchRoundsOf([to('d', 4), to('d', 0), to('a')], tests)).toEqual({
      first: 1,
      longest: 2,
    });
    const quiet = Array.from({ length: 3 }, () => to('d', 0));
    expect(watchRoundsOf([to('d', 4), ...quiet], tests)).toEqual({ first: 1, longest: 3 });
    // `d` never had its turn.
    expect(watchRoundsOf([to('b', 2), to('c')], tests)).toEqual({ first: null, longest: 2 });
    // Once round, to the same test again: all four were looked at.
    expect(watchRoundsOf([to('b', 2), to('b', 4)], tests)).toEqual({ first: 2, longest: 2 });
  });

  it('takes the longest of all ticks, whichever it is', () => {
    const [first, ...others] = ticksOf(60, 900);
    const ticks = [{ ...first, ms: 18_000 }, ...others];
    expect(ktb4TickReading(less({ ticks }))).toMatchObject({ value: 18_000, pass: false });
  });

  const after = (home: 'platform' | 'tenant', over: object) => ({
    [home]: { ...measured[home], after: { ...measured[home].after, ...over } },
  });
  const few = { settled: 14_750, counted: 14_750 };
  it.each([
    [{ ticks: ticksOf(59, 2000), ...after('platform', few) }, /platformTicks 59/],
    [{ passes: 4 }, /verdictPasses/],
    [{ size: { ...KTB4_SIZE, units: 9_999_999 } }, /units/],
    [{ size: { ...KTB4_SIZE, tenants: 4999 } }, /tenants/],
    [{ size: { ...KTB4_SIZE, tenantTests: 9999 } }, /tenantTests/],
    [{ size: { ...KTB4_SIZE, platformTests: 199 } }, /platformTests/],
    [{ round: { ...measured.round, tenants: 4999 } }, /tenantTicks/],
    [after('platform', { judged: 199 }), /judged 199/],
    [after('tenant', { judged: 9999 }), /judged of tenants/],
    // A tick that says it moved units on which are not settled, or not in the totals once.
    [after('platform', { settled: 14_999 }), /14,999 are settled/],
    [after('platform', { counted: 15_001 }), /15,001 counted/],
    [after('tenant', { due: 1 }), /due units of the tenants/],
    [after('tenant', { settled: 99_999, counted: 99_999 }), /due units of the tenants/],
    [after('tenant', { counted: 100_001 }), /due units of the tenants/],
  ])('is no reading from too little, or from units that were not settled: %#', (over, why) => {
    expect(() => ktb4TickReading(less(over))).toThrow(why);
  });

  it('asks a smaller set for as many less due units, and for nothing else less', () => {
    const units = 1_000_000;
    const ticks = ticksOf(60, 900).map((tick) => ({
      ...tick,
      steps: { ...tick.steps, 'due-units': { ms: 60, units: 20 } },
    }));
    const small = less({
      ticks,
      size: { ...KTB4_SIZE, units },
      ...after('platform', { settled: 1200, counted: 1200 }),
    });
    expect(ktb4TickReading(small, { ...KTB4_SIZE, units }).counts.dueUnits).toBe(1200);
    expect(() => ktb4TickReading(small)).toThrow(/units/);
    const size = KTB4_SIZE;
    expect(() => ktb4TickReading({ ...small, size })).toThrow(
      `dueUnits 1,200, fewer than ${TICK_COUNTS.dueUnits.toLocaleString('en-US')}`,
    );
  });
});

describe('the questions of KTB4', () => {
  const tests = ['t1', 't2', 't3'];
  const known = Array.from({ length: 400 }, (_, i) => ({
    testId: tests[i % 3] as string,
    unit: `${i % 2 ? 'visitor' : 'user'}:${i}`,
    version: i % 4 < 2 ? 'a' : 'b',
  }));

  it('are half about units with a row, with the takeovers among the others, and never ask twice', () => {
    const lists = questionLists(seeded(1), { tests, known, takeovers: 10 }, [100, 200]);
    expect(lists.map((list) => list.length)).toEqual([100, 200]);
    for (const list of lists) {
      expect(list.filter((q) => q.known)).toHaveLength(list.length / 2);
      const people = list.filter((q) => q.before);
      expect(people).toHaveLength(10);
      for (const q of people) {
        expect(q).toMatchObject({ known: false, unit: `user:${q.userId}` });
        const visitor = known.find((entry) => entry.unit === q.before);
        expect(visitor).toMatchObject({ testId: q.testId, version: q.version });
        expect(q.before).toMatch(/^visitor:/);
      }
      // In a random order: not all known ones first.
      expect(new Set(list.slice(0, 30).map((q) => q.known)).size).toBe(2);
    }
    const asked = lists.flat().flatMap((q) => [q.unit, ...(q.before ? [q.before] : [])]);
    expect(new Set(asked).size).toBe(asked.length);
  });

  it('are refused when too few units are known', () => {
    expect(() => questionLists(seeded(1), { tests, known, takeovers: 10 }, [800])).toThrow(/few/);
    expect(() => questionLists(seeded(1), { tests, known, takeovers: 201 }, [10])).toThrow(/few/);
  });
});

describe('what is written down', () => {
  let root: string;
  const said = vi.spyOn(console, 'log');
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ktb-'));
    mkdirSync(join(root, 'docs'));
    said.mockReset().mockImplementation(() => {});
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const json = (...file: string[]) => JSON.parse(readFileSync(join(root, ...file), 'utf8'));
  const reading = {
    value: 12.5,
    pass: false,
    detail: 'slow',
    size: { units: 1 },
    counts: { freshCalls: 2 },
  };

  it('is the reading with its sizes and counts, a miss as a miss, beside the other KPIs', () => {
    const before = Date.now();
    saveReading('KTB3', { ...reading, value: 1, pass: true }, { seed: 1, step: 'TAB1S13', root });
    const entry = saveReading('KTB4', reading, { seed: 1, step: undefined, root });
    expect(exitCodeOf([entry], true)).toBe(1);
    expect(exitCodeOf([entry], false)).toBe(0);

    const { KTB3, KTB4 } = json(...RECORD_FILE);
    expect(KTB3).toMatchObject({ step: 'TAB1S13', value: 1, pass: true });
    expect(KTB4).toEqual({
      step: 'TAB1S12',
      at: expect.stringMatching(/^\d{4}-.*Z$/),
      value: 12.5,
      target: KPIS.KTB4.target,
      pass: false,
      size: { units: 1 },
      counts: { freshCalls: 2 },
    });
    expect(Date.parse(KTB4.at)).toBeGreaterThanOrEqual(before);
    const { size: _, counts: __, ...short } = reading;
    expect(json('autobuild', 'kpi.json').KTB4).toEqual({ ...short, target: KPIS.KTB4.target });
    const log = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');
    expect(log).toMatch(/\| TAB1S12 \| KTB4 \| 12.5: slow \| target missed;/);
  });

  it('is null with its reason when the disk was too small or the deadline came', async () => {
    const refused = { value: null, pass: false, detail: noRoom(3) };
    const entry = saveReading('KTB4', refused, { seed: 1, step: 'TAB1S12', root });
    expect(exitCodeOf([entry], false)).toBe(1);
    expect(json(...RECORD_FILE).KTB4).toMatchObject({
      value: null,
      pass: false,
      reason: 'KTB4 not measured: 3 GB free, 15 GB needed',
    });
    expect(said).toHaveBeenCalledWith(expect.stringContaining('| not measured;'));

    const late = await withDeadline(new Promise(() => {}), 5).catch(brokenReading);
    saveReading('KTB3', late, { seed: 1, step: 'TAB1S12', root });
    const { KTB3 } = json(...RECORD_FILE);
    expect(KTB3).toMatchObject({ value: null, pass: false });
    expect(KTB3.reason).toMatch(/deadline/);
  });

  it('keeps the ticks of KTB4 beside its other part, and neither overwrites the other', async () => {
    saveReading('KTB4', reading, { seed: 1, step: undefined, root });
    saveReading('KTB4-tick', { ...reading, value: 3000 }, { seed: 1, step: undefined, root });
    const { KTB4, 'KTB4-tick': tick } = json(...RECORD_FILE);
    expect(KTB4).toMatchObject({ step: 'TAB1S12', value: 12.5, target: KPIS.KTB4.target });
    const { target } = PART_KPIS['KTB4-tick'];
    expect(tick).toMatchObject({ step: 'TAB2S11', value: 3000, pass: false, target });
    expect(tick).toMatchObject({ size: reading.size, counts: reading.counts });
    expect(json('autobuild', 'kpi.json')['KTB4-tick']).toMatchObject({ value: 3000, pass: false });

    const late = await withDeadline(new Promise(() => {}), 5).catch(brokenReading);
    saveReading('KTB4-tick', late, { seed: 1, step: 'TAB2S11', root });
    const again = json(...RECORD_FILE);
    expect(again.KTB4).toEqual(KTB4);
    expect(again['KTB4-tick']).toMatchObject({ value: null, pass: false });
    expect(again['KTB4-tick'].reason).toMatch(/deadline/);
  });

  it('is nothing for a smaller set, whatever it read', () => {
    const entry = saveReading(
      'KTB4',
      { ...reading, value: 2, pass: true },
      { seed: 1, units: 1000, step: 'TAB1S12', root },
    );
    expect(entry.pass).toBe(false);
    expect(said).toHaveBeenCalledWith(
      expect.stringMatching(/^Not measured at full size: KTB4 with 1,000 units/),
    );
    for (const file of [RECORD_FILE, ['autobuild', 'kpi.json'], ['docs', 'KPI_LOG.md']]) {
      expect(existsSync(join(root, ...file))).toBe(false);
    }
  });

  it('keeps the part of KTB2 beside KTB2, and neither it nor KTB10 in the record', () => {
    for (const [i, id] of ['KTB2', 'KTB2-results', 'KTB10'].entries()) {
      const entry = saveReading(id, { value: i, pass: false, detail: 'x' }, { seed: 9, root });
      expect(entry.target).toBe((KPIS[id] ?? PART_KPIS[id]).target);
    }
    const { KTB2, 'KTB2-results': results, KTB10 } = json('autobuild', 'kpi.json');
    expect([KTB2.value, results.value, KTB10.value]).toEqual([0, 1, 2]);
    expect(existsSync(join(root, ...RECORD_FILE))).toBe(false);
    const log = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');
    expect(log).toMatch(/\| TAB1S10 \| KTB2 \| 0: x .*, seed 9, /);
    expect(log).toMatch(/\| TAB2S10c \| KTB2-results \| 1: x .*, seed 9, /);
    // KTB10 has seeds of its own.
    expect(log).toMatch(/\| TAB2S10b \| KTB10 \| 2: x \| [^|]*experiments\.mjs, [\d.]+ s \|/);
  });

  it('is only the reading for KTB1 and KTB2', () => {
    saveReading('KTB1', { value: 0, pass: true, detail: 'x' }, { seed: 1, step: undefined, root });
    expect(json('autobuild', 'kpi.json').KTB1).toMatchObject({ value: 0, pass: true });
    expect(existsSync(join(root, ...RECORD_FILE))).toBe(false);
  });
});

describe('a history', () => {
  const ack = (unit: string, version = 'a', stage = 1) => ({ unit, version, stage });
  const row = (unit: string, version = 'a', stage = 1, counted = true) => ({
    ...ack(unit, version, stage),
    counted,
  });
  const people = [{ visitor: 'v', person: 'p' }];
  const whole = {
    acks: [ack('u'), ack('u'), ack('v', 'b', 2), ack('p', 'b', 2)],
    none: [] as string[],
    cut: ['x'],
    // `x` was stored by a call whose answer nobody heard.
    rows: [row('u'), row('v', 'b', 2, false), row('p', 'b', 2), row('x')],
    people,
  };
  const none = { compared: 3, unheard: 1, lost: [], doubled: [], changed: [] };

  it('holds when every answer is the one row of its unit', () => {
    expect(judge(whole)).toEqual(none);
  });

  it('finds an acknowledged unit without a row, and one the engine refused', () => {
    expect(judge({ ...whole, rows: whole.rows.slice(1) })).toEqual({ ...none, lost: ['u'] });
    expect(judge({ ...whole, none: ['y'] })).toEqual({ ...none, lost: ['y'] });
  });

  it('finds a unit with two rows', () => {
    const found = judge({ ...whole, rows: [...whole.rows, row('u')] });
    expect(found).toEqual({ ...none, doubled: ['u'] });
  });

  it('finds a row under a name nobody asked for', () => {
    expect(judge({ ...whole, cut: [] })).toEqual({ ...none, doubled: ['x'] });
  });

  it('finds a row with another version or stage than acknowledged, and two different answers', () => {
    for (const other of [row('u', 'b'), row('u', 'a', 2)]) {
      const found = judge({ ...whole, rows: [other, ...whole.rows.slice(1)] });
      expect(found).toEqual({ ...none, changed: ['u'] });
    }
    expect(judge({ ...whole, acks: [...whole.acks, ack('u', 'c')] })).toEqual({
      ...none,
      changed: ['u'],
    });
  });

  it('finds a person who counts twice, not at all, or has another version than the visitor', () => {
    const withRows = (v: ReturnType<typeof row>, p: ReturnType<typeof row>) =>
      judge({ ...whole, acks: [], cut: ['v', 'p'], rows: [v, p] });
    const nothing = { ...none, compared: 0, unheard: 2 };
    expect(withRows(row('v'), row('p'))).toEqual({ ...nothing, doubled: ['p'] });
    expect(withRows(row('v', 'a', 1, false), row('p', 'a', 1, false))).toEqual({
      ...nothing,
      lost: ['p'],
    });
    expect(withRows(row('v', 'a', 1, false), row('p', 'b'))).toEqual({
      ...nothing,
      changed: ['p'],
    });
  });
});

describe('KTB2, part results', () => {
  const sum = {
    ...RESULTS_SIZE,
    inside: RESULTS_SIZE.kills,
    broken: 0,
    twice: 0,
    lost: 0,
    wrong: 0,
    units: 110_000,
    slices: 60_000,
    beaten: 30_000,
    verdicts: 20_000,
    handed: 3000,
    kills: 340,
    reading: 100,
    asking: 50,
    unheard: 100,
  };

  it('passes when no result broke, with 200 kills inside a slice', () => {
    expect(resultsReading(sum)).toMatchObject({ value: 0, pass: true });
  });

  it.each(['twice', 'lost', 'wrong'])('misses with one result %s', (what) => {
    expect(resultsReading({ ...sum, [what]: 1 })).toMatchObject({ value: 1, pass: false });
  });

  it.each([
    { inside: 199 },
    { histories: 999 },
    { overlapped: 999 },
    { writing: RESULTS_SIZE.writing - 1 },
    { results: RESULTS_SIZE.results - 1 },
    { late: 0 },
    { missing: 0 },
    { refusals: 0 },
  ])('is no reading from too little: %j', (less) => {
    expect(() => resultsReading({ ...sum, ...less })).toThrow(/KTB2-results: .* fewer than/);
  });
});

describe('a history of results', () => {
  type Figures = [n: number, sum: number, squares: number, hits: number];
  const total = (goal: string, version: string, figures: Figures, source = 'units', stage = 1) => {
    const [n, sum, squares, hits] = figures;
    return { goal, stage, version, source, n, sum, squares, hits };
  };
  const unit = (name: string, version: string, counted = true) => ({
    unit: name,
    version,
    stage: 1,
    counted,
  });
  const units = [unit('u', 'a'), unit('v', 'a'), unit('w', 'b'), unit('x', 'b', false)];
  const planned = (values: (number | null)[]) =>
    Object.fromEntries(units.map(({ unit: name }, i) => [name, { value: values[i] }]));
  const handed = [total('booked', 'a', [5, 2, 2, 2], 'other')];
  // Written down by hand: 30 is cut at 10 and at 20, `w` never paid, `x` does not count.
  const totals = [
    ...handed,
    total('booked', 'a', [2, 1, 1, 1]),
    total('booked', 'b', [1, 1, 1, 1]),
    total('paid', 'a', [2, 17, 149, 2]),
    total('paid:uncut', 'a', [2, 27, 449, 2]),
    total('paid:missing', 'b', [1, 0, 0, 0]),
  ];
  const whole = {
    goals: [
      { key: 'booked', measure: 'share', role: 'winner' },
      { key: 'paid', measure: 'amount', role: 'guard', capMinor: 10, uncutCapMinor: 20 },
    ],
    units,
    results: { booked: planned([1, 0, 1, 1]), paid: planned([30, 7, null, 5]) },
    handed,
    totals,
    stored: units.map((row) => ({ ...row, done: row.counted ? 2 : 0, due: null as string | null })),
    told: { units: { a: 7, b: 1 }, missing: { booked: 0, paid: 1 } },
  };
  const none = { results: 6, missing: 1, twice: 0, lost: 0, wrong: 0, problems: [] };
  /** `whole` with the total at `i` changed. */
  const withTotal = (i: number, over: object) => ({
    ...whole,
    totals: totals.map((row, at) => (at === i ? { ...row, ...over } : row)),
  });
  const withUnit = (i: number, over: object) => ({
    ...whole,
    stored: whole.stored.map((row, at) => (at === i ? { ...row, ...over } : row)),
  });

  it('holds when every total is that of the planted results', () => {
    expect(judgeResults(whole)).toEqual(none);
  });

  it.each([
    ['a result counted twice', withTotal(1, { n: 3, sum: 2, squares: 2, hits: 2 }), 'twice'],
    ['a result that is not there', withTotal(3, { n: 1, sum: 10, squares: 100, hits: 1 }), 'lost'],
    ['a total that is not there', { ...whole, totals: totals.slice(0, -1) }, 'lost'],
    ['a second total cut like the first', withTotal(4, { sum: 17, squares: 149 }), 'wrong'],
    ['squares of a sum', withTotal(3, { squares: 289 }), 'wrong'],
    ['hits that count zeros', withTotal(1, { hits: 2 }), 'wrong'],
    ['a total of a version nobody saw', withTotal(2, { version: 'c' }), 'lost'],
    ['a total under another stage', withTotal(2, { stage: 2 }), 'twice'],
    ['the other source added to', withTotal(0, { n: 6 }), 'twice'],
    ['a unit that still waits', withUnit(0, { done: 1, due: '2026-01-06' }), 'lost'],
    ['a settled unit with a time', withUnit(0, { due: '2026-01-06' }), 'wrong'],
    ['a unit settled once too often', withUnit(0, { done: 3 }), 'twice'],
    ['a unit measured that does not count', withUnit(3, { done: 1 }), 'twice'],
    ['a unit under another version', withUnit(0, { version: 'b' }), 'wrong'],
    ['a unit that is gone', { ...whole, stored: whole.stored.slice(1) }, 'wrong'],
    [
      'a report without the second source',
      { ...whole, told: { ...whole.told, units: { a: 2, b: 1 } } },
      'wrong',
    ],
    ['a report without the missing', { ...whole, told: { ...whole.told, missing: {} } }, 'wrong'],
  ] as const)('finds %s', (_, history, what) => {
    const found = judgeResults(history);
    expect(found[what]).toBeGreaterThan(0);
    expect(found.problems.length).toBeGreaterThan(0);
  });

  const slice = (side: number, from: number, to: number, over: object = {}) => ({
    ...{ side, round: 1, goal: 'booked', units: ['u', 'v'], from, to },
    ...over,
  });

  it('counts slices that held a common unit at the same time, and no others', () => {
    expect(overlappedOf([slice(0, 0, 10), slice(1, 5, 15, { units: ['v', 'w'] })])).toBe(2);
    for (const other of [
      slice(0, 5, 15),
      slice(1, 10, 15),
      slice(1, 5, 15, { units: ['w'] }),
      slice(1, 5, 15, { goal: 'paid' }),
      slice(1, 5, 15, { round: 2 }),
    ]) {
      expect(overlappedOf([slice(0, 0, 10), other])).toBe(0);
    }
  });

  it('counts a result as late when a slice of an earlier round had asked for it', () => {
    const { results } = whole;
    expect(lateOf([slice(0, 0, 1), slice(1, 0, 1)], results)).toBe(0);
    expect(lateOf([slice(0, 0, 1), slice(1, 2, 3, { round: 2, units: ['v'] })], results)).toBe(1);
    // `w` never paid: it did not come late.
    const asked = { goal: 'paid', units: ['w'] };
    const twice = [slice(0, 0, 1, asked), slice(0, 2, 3, { ...asked, round: 2 })];
    expect(lateOf(twice, results)).toBe(0);
  });
});

describe('the random choices of the histories of results', () => {
  const plans = Array.from({ length: 1000 }, (_, i) => resultsPlan(7, i));
  const HOUR = 3_600_000;

  it('make 1,000 histories as the target describes them', () => {
    expect(plans.filter((plan) => plan.tenant)).toHaveLength(500);
    expect(plans.filter((plan) => plan.kill)).toHaveLength(300);
    for (const plan of plans) {
      expect(plan.units.length).toBeGreaterThanOrEqual(20);
      expect(plan.units.length).toBeLessThanOrEqual(200);
      expect(plan.size).toBeGreaterThanOrEqual(10);
      expect(plan.size).toBeLessThanOrEqual(20);
      expect([2, 3]).toContain(plan.goals.length);
      expect(plan.goals.filter((goal) => goal.role === 'winner')).toHaveLength(1);
      expect(new Set(plan.goals.map((goal) => goal.measure)).size).toBe(2);
      // The second stage begins while units of the first one wait, and is not the last thing that happens.
      expect(plan.middle).toBeLessThan(plan.rounds.length - 1);
      expect(new Set(plan.units.map((unit) => unit.stage))).toEqual(new Set([1, 2]));
      expect([...plan.rounds].sort()).toEqual(plan.rounds);
      expect(plan.puts.map((put) => put.seq).sort()).toEqual([1, 2, 3]);
      if (plan.refusal) expect(plan.refusal.round).toBeLessThan(plan.rounds.length - 1);
    }
    for (const what of ['refusal', 'kill'] as const) {
      expect(plans.some((plan) => plan[what] === null)).toBe(true);
    }
  });

  it('let every result come within the seven days it is waited for, and end after them', () => {
    for (const { goals, units, results, rounds } of plans.slice(0, 100)) {
      const end = Date.parse(rounds.at(-1) as string);
      for (const { key, afterHours } of goals) {
        for (const { unit, seenAt } of units) {
          const due = Date.parse(seenAt) + afterHours * HOUR;
          const from = Date.parse(results[key]?.[unit]?.from ?? '');
          expect(from).toBeGreaterThanOrEqual(due);
          expect(from).toBeLessThan(due + 7 * 24 * HOUR);
          expect(end).toBeGreaterThanOrEqual(due + 7 * 24 * HOUR);
        }
      }
    }
  });

  it('are the same for the same seed', () => {
    const shape = (seed: number) => {
      const { units, results, ...plan } = resultsPlan(seed, 3);
      return {
        ...plan,
        units: units.map(({ unit: _, ...rest }) => rest),
        results: Object.values(results).map((own) => Object.values(own)),
      };
    };
    expect(shape(11)).toEqual(shape(11));
    expect(shape(11)).not.toEqual(shape(12));
  });
});

describe('the random choices', () => {
  const plans = Array.from({ length: 1000 }, (_, i) => historyPlan(7, i));
  const asksOf = (plan: (typeof plans)[number], side: 0 | 1) =>
    plan.steps.flatMap((step) => step[side]?.asks ?? []);

  it('make 1,000 histories as the target describes them', () => {
    expect(plans.filter((plan) => plan.tenant)).toHaveLength(500);
    expect(plans.filter((plan) => plan.kill)).toHaveLength(300);
    for (const plan of plans) {
      const [one, two] = [asksOf(plan, 0), asksOf(plan, 1)].map((l) => l.map((a) => a.unit)) as [
        string[],
        string[],
      ];
      const units = new Set([...one, ...two]);
      expect(units.size).toBeGreaterThanOrEqual(20);
      expect(units.size).toBeLessThanOrEqual(60);
      // Units both ask for, and units one process asks for more than once.
      expect(one.some((unit) => two.includes(unit))).toBe(true);
      expect(plan.grows.length).toBeGreaterThanOrEqual(1);
      expect(plan.people.length > 0).toBe(!plan.tenant);
      if (plan.kill) expect(plan.steps[plan.kill.step]?.[plan.kill.side]).not.toBeNull();
    }
    expect(plans.some((plan) => asksOf(plan, 0).length > new Set(asksOf(plan, 0)).size)).toBe(true);
  });

  it('let every challenger grow in every stage and add up to 10,000', () => {
    const random = seeded(3);
    for (let i = 0; i < 200; i += 1) {
      const stages = growingShares(random, 4);
      stages.forEach((shares, no) => {
        const parts = Object.values(shares);
        expect(parts.reduce((sum, part) => sum + part, 0)).toBe(10_000);
        expect(parts.every((part) => part > 0 && part <= (parts[0] as number))).toBe(true);
        const before = Object.values(stages[no - 1] ?? {}).slice(1);
        expect(before.every((part, k) => part < (parts[k + 1] as number))).toBe(true);
      });
    }
  });

  it('are the same for the same seed', () => {
    const shape = (seed: number) => {
      const { steps, people: _, ...plan } = historyPlan(seed, 3);
      return { ...plan, sizes: steps.map((step) => step.map((call) => call?.asks.length)) };
    };
    expect(shape(11)).toEqual(shape(11));
    expect(shape(11)).not.toEqual(shape(12));
    expect(even({ seed: 5, tests: 4, units: 100 })).toMatchObject({ tests: 4 });
  });
});

describe('the tests of the measurement', () => {
  it.each(['platform', 'tenant'] as const)('pass the real gates of the %s', async (scope) => {
    const undo = useStandInKinds();
    try {
      const by = { origin: 'staff', staffId: 'staff' } as const;
      const run: GateRun = {
        by,
        read: { scope: 'tenant', tenantId: 'tenant', db: {} as never },
        off: async () => false,
        policy: async () => ({
          mode: 'staff_first',
          limits: { rev: 0, values: {}, complete: true },
        }),
        openTestsOfAi: async () => 0,
      };
      const random = seeded(9);
      const sizes = new Set<number>();
      for (let i = 0; i < 50; i += 1) {
        const [first, ...later] = growingShares(random, 4) as [Shares, ...Shares[]];
        const input = inputFor(standIns()[scope].key, first);
        const keys = Object.keys(first) as (keyof Shares)[];
        const test = {
          ...input,
          id: 'id',
          scope,
          origin: 'staff' as const,
          delivery: 'drawn' as const,
          watchedBy: 'engine' as const,
          versions: input.versions.map((version, k) => ({
            ...version,
            key: keys[k] as keyof Shares,
            droppedAt: null,
            dropCode: null,
          })),
          stages: [{ no: 1, from: '', shares: first }],
          rev: 1,
        };
        sizes.add(keys.length);
        expect(await startGate(test, run)).toEqual({ ok: true, limitsRev: 0, waived: [] });
        for (const shares of later) {
          expect(await stageGate(test, shares, by, run)).toEqual({ ok: true });
        }
      }
      expect([...sizes].sort()).toEqual([2, 3, 4]);
    } finally {
      undo();
    }
  });
});

describe('a line of a child', () => {
  it('is written whole when the output takes a part of it, or nothing for a while', () => {
    const line = `DONE 7 ${JSON.stringify({ units: 'ü'.repeat(50) })}`;
    const taken: Uint8Array[] = [];
    let turn = 0;
    writeLine(line, (rest) => {
      turn += 1;
      if (turn % 3 === 0) throw Object.assign(new Error('full'), { code: 'EAGAIN' });
      taken.push(rest.slice(0, 13));
      return Math.min(13, rest.length);
    });
    expect(turn).toBeGreaterThan(3);
    expect(Buffer.concat(taken).toString()).toBe(`${line}\n`);
  });

  it('throws when the harness is gone', () => {
    const gone = () => {
      throw Object.assign(new Error('gone'), { code: 'EPIPE' });
    };
    expect(() => writeLine('READY', gone)).toThrow(/gone/);
  });

  it('is no answer when it was cut off', () => {
    expect(answerOf(['7', '{"why":"a', 'b"}'])).toEqual({ no: 7, value: { why: 'a b' } });
    expect(answerOf(['7', '{"why":"a'])).toBeNull();
    expect(answerOf(['7'])).toBeNull();
  });
});

describe('the run', () => {
  it('has a deadline per database, which can only be shortened', () => {
    expect(['kept', 'pages', 'ask', 'tick'].map((run) => deadlineOf(run, undefined))).toEqual([
      1000, 1500, 5000, 5400,
    ]);
    expect(PART_KPIS['KTB4-tick'].run).toBe('tick');
    expect(deadlineOf('ask', '12')).toBe(12);
    expect(deadlineOf('pages', '9999')).toBe(1500);
  });

  it('ends at its deadline, and lets work through that is done before', async () => {
    await expect(withDeadline(new Promise(() => {}), 20)).rejects.toThrow(/deadline/);
    await expect(withDeadline(Promise.resolve('done'), 1000)).resolves.toBe('done');
    await expect(withDeadline(Promise.reject(new Error('broke')), 1000)).rejects.toThrow('broke');
  });

  it('goes on to its readings when the database cannot be dropped', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const gone = () => {
      throw new Error('psql failed: no server');
    };
    expect(droppedAtEnd(gone)).toBe(false);
    expect(said).toHaveBeenCalledWith(expect.stringMatching(/not dropped: .*no server/));
    said.mockRestore();
    expect(droppedAtEnd(() => {})).toBe(true);
  });

  it('gives its children only its own database, and the mode of a software test', () => {
    const env = experimentsEnv({ OTHER_DATABASE_URL: 'postgres://prod/erp', PATH: '/bin' });
    const urls = Object.entries(env).filter(([name]) => name.includes('DATABASE_URL'));
    expect(urls.length).toBeGreaterThanOrEqual(6);
    for (const [, url] of urls) expect(new URL(url as string).pathname).toBe(`/${DATABASE}`);
    expect(env).toMatchObject({ NODE_ENV: 'test', PATH: '/bin' });
    expect(env).not.toHaveProperty('OTHER_DATABASE_URL');

    expect(() => refuseOtherDatabases(env)).not.toThrow();
    const other = { ...env, ADMIN_TENANT_DATABASE_URL: 'postgres://u:p@localhost/erp_dev' };
    expect(() => refuseOtherDatabases(other)).toThrow(/ADMIN_TENANT_DATABASE_URL/);
    expect(() => refuseOtherDatabases({})).toThrow();
  });

  it('writes a row for a reading, a miss and a measurement that broke', () => {
    const line = (value: number | null, pass: boolean) =>
      logLine('2026-12-23', 'TAB1S10', 'KTB1', { value, pass, detail: 'why' }, 'seed 1');
    expect(line(0, true)).toContain('| KTB1 | 0: why | target met;');
    expect(line(2, false)).toContain('| target missed;');
    expect(line(null, false)).toContain('no reading: why | measurement broke;');
  });

  it('keeps a row whole when a reason has a line of its own', () => {
    const entry = { value: null, pass: false, detail: 'one | two\nthree' };
    const line = logLine('2026-12-23', 'TAB2S10c', 'KTB10', entry, '1 s');
    expect(line).toContain('| no reading: one / two three |');
  });
});
