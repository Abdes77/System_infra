// Tests of the pure parts of tools/kpi/experiments.mjs: the arguments, the readings of KTB1 to KTB4
// (each at its target, past it, and from a measurement too small to mean anything), what counts as
// a broken history, the plans of the histories, whether their tests pass the real gates, the
// questions of KTB4, the room on the disk, what is written down and what is not, the deadlines and
// the environment of the children.
// The measurement itself (the database, the processes, the kills) is not run here.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seeded } from '../../../packages/ads-signals/test/random.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import { createTestTenant } from '../../../packages/db/src/testing.ts';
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
  DATABASE,
  deadlineOf,
  droppedAtEnd,
  experimentsEnv,
  findsPlantedImport,
  importsOutside,
  judge,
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
  logLine,
  noRoom,
  parseArgs,
  RECORD_FILE,
  refuseOtherDatabases,
  saveReading,
  withDeadline,
} from '../experiments.mjs';
import {
  even,
  growingShares,
  historyPlan,
  inputFor,
  openNow,
  questionLists,
  splitFails,
} from '../experiments-child.ts';
import { brokenReading, exitCodeOf } from '../limits.mjs';

type Shares = ReturnType<typeof growingShares>[number];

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

  it('says whose the part `tick` is, and exits 1 for it', () => {
    const tick = () => parseArgs(['--only', 'KTB4', '--part', 'tick']);
    expect(tick).toThrow(/tick.*TAB2/);
    expect(tick).toThrow(expect.objectContaining({ exitCode: 1 }));
  });

  it.each([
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

describe('the run', () => {
  it('has a deadline per database, which can only be shortened', () => {
    expect(['kept', 'pages', 'ask'].map((run) => deadlineOf(run, undefined))).toEqual([
      1000, 1500, 5000,
    ]);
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
});
