// Tests of KSI 1 and KSI 2 (tools/kpi/automations-kernel.mjs): the arguments, the verdict at and past
// every target, both gates against a list of misses, `--record` into a temporary folder, small runs
// that give the same with one and with four workers, two planted faults, and the replay of the kept
// histories. The full measurement is not run here.
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import {
  highestOfMinutes,
  highestOfUnits,
  PATTERNS,
  tenantsOf,
} from '../automations-kernel/days.mjs';
import { FAULTS } from '../automations-kernel/faults.mjs';
import { brokenLimits, replay, shorten } from '../automations-kernel/histories.mjs';
import { kernelOf } from '../automations-kernel/jobs.mjs';
import { binomialAt, mulberry32, poisson, poissonAt } from '../automations-kernel/random.mjs';
import { boundary, walkSplit } from '../automations-kernel/trials.mjs';
import {
  CELLS,
  gateKnownProblems,
  gateProblems,
  HISTORIES,
  isWorse,
  JUDGED,
  KINDS,
  ksi1Problems,
  ksi2Reading,
  meets,
  readingsOf,
  SIMULATIONS,
  TARGETS,
  upperLimit,
} from '../automations-kernel/verdicts.mjs';
import {
  measureFault,
  measureKsi1,
  measureKsi2,
  parseArgs,
  readMisses,
  SEED,
  writeRecord,
} from '../automations-kernel.mjs';
import { readKpi } from '../lib.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const WORKERS_MS = 20_000;
const kernel = kernelOf(null);

interface Reading {
  cell: string;
  kind: string;
  judged: boolean;
  reading: number;
  of: number;
  count: number | null;
  met: boolean;
}
const good: Record<string, number> = { halved: 99, breakdown: 5 };
/** A run in which every judged cell meets its target, but for those named. */
const run = (readings: Record<string, number> = {}, seconds = 40) => ({
  seconds,
  readings: JUDGED.map(({ cell, kind }: { cell: string; kind: string }): Reading => {
    const reading = readings[cell] ?? good[kind] ?? 0.5;
    const met = meets(kind, reading);
    return { cell, kind, judged: true, reading, of: 4000, count: null, met };
  }),
});
const COUNT = '20 % 0 busy: most';
const FOUND = 'halved 5 % -2 quiet';
const SLOW = 'breakdown, mean 1, 2 tenants, working';
const listed = (cell: string, reading: number | string, of = 4000) => ({
  cell,
  target: 0,
  reading,
  of,
  why: 'measured',
});

describe('arguments', () => {
  it('measures both without a gate by default', () => {
    expect(parseArgs([])).toEqual({
      kpis: ['KSI1', 'KSI2'],
      gate: false,
      gateKnown: false,
      plant: null,
      record: false,
      step: null,
      seed: SEED,
      trials: null,
    });
  });

  it('takes one KPI, a gate, a fault or all of them, a seed and a number of trials', () => {
    expect(parseArgs(['--only', 'KSI1', '--gate'])).toMatchObject({ kpis: ['KSI1'], gate: true });
    expect(parseArgs(['--only', 'ksi2', '--gate-known'])).toMatchObject({
      kpis: ['KSI2'],
      gate: false,
      gateKnown: true,
    });
    expect(parseArgs(['--plant', 'tick-twice']).plant).toEqual(['tick-twice']);
    expect(parseArgs(['--plant', 'all']).plant).toEqual(Object.keys(FAULTS));
    expect(parseArgs(['--seed', '7', '--trials', '20'])).toMatchObject({ seed: 7, trials: 20 });
    expect(parseArgs(['--record', '--step', 'X01'])).toMatchObject({ record: true, step: 'X01' });
  });

  it('refuses what it does not know, and a record of a part', () => {
    expect(() => parseArgs(['--only', 'KSI3'])).toThrow(/KSI3/);
    expect(() => parseArgs(['--only'])).toThrow(/--only/);
    expect(() => parseArgs(['--plant', 'other'])).toThrow(/returned-picked/);
    expect(() => parseArgs(['--gated'])).toThrow(/--gated/);
    expect(() => parseArgs(['--trials', '0'])).toThrow(/--trials/);
    expect(() => parseArgs(['--record', '--only', 'KSI1'])).toThrow(/--record/);
    expect(() => parseArgs(['--record', '--trials', '5'])).toThrow(/--record/);
    expect(() => parseArgs(['--record', '--seed', '5'])).toThrow(/seed/);
    expect(() => parseArgs(['--step', 'X01'])).toThrow(/--step/);
  });
});

describe('verdicts', () => {
  it('meets each target exactly at it and misses it just past it', () => {
    const past: Record<string, [number, number]> = {
      figures: [5, 5.001],
      count: [3.5, 3.501],
      all: [15, 15.001],
      halved: [95, 94.999],
      burst: [1, 1.001],
      late: [1, 1.001],
      odd: [2, 2.001],
      breakdown: [15, 15.5],
    };
    expect(Object.keys(past)).toEqual(Object.keys(KINDS));
    for (const [kind, [at, beyond]] of Object.entries(past)) {
      expect([kind, meets(kind, at), meets(kind, beyond)]).toEqual([kind, true, false]);
    }
    expect(meets('breakdown', Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('judges every cell of the target by itself', () => {
    const count = (kind: string) => JUDGED.filter((one: Reading) => one.kind === kind).length;
    // 7 rates, 3 offsets, 2 traffics; 4 means, 5 numbers of tenants, 2 patterns.
    expect(count('figures')).toBe(42);
    expect(count('count')).toBe(4 * 42);
    expect(count('all')).toBe(42);
    expect(count('halved')).toBe(18);
    expect(count('burst')).toBe(40);
    expect(count('late')).toBe(120);
    expect(count('odd')).toBe(24);
    expect(count('breakdown')).toBe(30);
    expect(new Set(CELLS.map((one: Reading) => one.cell)).size).toBe(CELLS.length);
  });

  it('makes readings of sums, an endless run among the medians', () => {
    const trials = SIMULATIONS[0];
    const days = SIMULATIONS.find(
      (one: { times?: number; mean?: number }) => one.times === 1 && one.mean === 1,
    );
    const sum = { figures: 2, failures: 1, most: 7, quiet1: 0, quiet2: 0, burst: 0, all: 9 };
    const readings: Reading[] = readingsOf(
      new Map([
        [trials.cell, { n: 200, ...sum }],
        [days.cell, { n: 4, burst: 1, odd: 0, weeks: 0, minutes: [3, null, 9, null] }],
      ]),
    );
    const of = (end: string) => readings.find((one) => one.cell.includes(end));
    expect(of(': figures')).toMatchObject({ reading: 1, of: 200, met: true });
    expect(of(': most')).toMatchObject({ reading: 3.5, met: true });
    expect(of(': all')).toMatchObject({ reading: 4.5, met: true });
    expect(of('burst by chance')).toMatchObject({ reading: 25, met: false });
    expect(of('breakdown')).toMatchObject({ reading: Number.POSITIVE_INFINITY, met: false });
  });

  it('gives the upper limit of nothing in 300', () => {
    expect(upperLimit(0, 300)).toBeCloseTo(100 * (1 - 0.05 ** (1 / 300)), 6);
    expect(upperLimit(3, 300)).toBeCloseTo(2.57, 1);
    expect(upperLimit(5, 5)).toBe(100);
  });
});

describe('the gates', () => {
  it('pass when every cell meets its target within 60 s', () => {
    expect(gateProblems(run())).toEqual([]);
    expect(gateKnownProblems(run(), [])).toEqual([]);
    expect(gateProblems(run({}, 60))).toEqual([]);
  });

  it('--gate refuses a miss, --gate-known only one that is not listed', () => {
    const missed = run({ [COUNT]: 4.8 });
    expect(gateProblems(missed)).toEqual([`missed: ${COUNT} (4.8)`]);
    expect(gateKnownProblems(missed, [])).toEqual([`missed and not listed: ${COUNT} (4.8)`]);
    expect(gateKnownProblems(missed, [listed(COUNT, 4.8)])).toEqual([]);
  });

  it('--gate-known refuses a miss worse than listed by more than 3 standard errors', () => {
    // One standard error of 4 % of 3,334 is 0.339 points.
    expect(isWorse('count', 5.0, listed(COUNT, 4, 3334))).toBe(false);
    expect(isWorse('count', 5.1, listed(COUNT, 4, 3334))).toBe(true);
    expect(isWorse('halved', 82, listed(FOUND, 85, 1000))).toBe(false);
    expect(isWorse('halved', 81, listed(FOUND, 85, 1000))).toBe(true);
    // A median: 10 %.
    expect(isWorse('breakdown', 33, listed(SLOW, 30))).toBe(false);
    expect(isWorse('breakdown', 33.5, listed(SLOW, 30))).toBe(true);
    expect(isWorse('breakdown', Number.POSITIVE_INFINITY, listed(SLOW, 30))).toBe(true);
    expect(isWorse('breakdown', Number.POSITIVE_INFINITY, listed(SLOW, 'endless'))).toBe(false);
    expect(gateKnownProblems(run({ [SLOW]: 40 }), [listed(SLOW, 30)])).toEqual([
      `worse than listed: ${SLOW} (40, listed 30)`,
    ]);
  });

  it('--gate-known refuses a listed cell that meets its target, or that there is not', () => {
    expect(gateKnownProblems(run(), [listed(COUNT, 4.8)])).toEqual([
      `listed, but it now meets its target: ${COUNT}`,
    ]);
    expect(gateKnownProblems(run(), [listed('no such cell', 4.8)])).toEqual([
      'listed, but no cell that was judged: no such cell',
    ]);
    const twice = [listed(COUNT, 4.8), listed(COUNT, 4.8)];
    expect(gateKnownProblems(run({ [COUNT]: 4.8 }), twice)).toHaveLength(1);
    const noReason = [{ ...listed(COUNT, 4.8), why: '' }];
    expect(gateKnownProblems(run({ [COUNT]: 4.8 }), noReason)).toHaveLength(1);
  });

  it('both refuse a cell that was not measured, or with too few trials, and more than 60 s', () => {
    const all = run();
    const without = { ...all, readings: all.readings.slice(1) };
    const few = { ...all, readings: all.readings.map((one, i) => (i ? one : { ...one, of: 9 })) };
    for (const problems of [
      gateProblems(without),
      gateKnownProblems(without, []),
      gateProblems(few),
      gateKnownProblems(few, []),
    ]) {
      expect(problems).toEqual([`not measured: ${JUDGED[0].cell}`]);
    }
    expect(gateProblems(run({}, 60.1))).toEqual(['it took 60.1 s, more than 60']);
    expect(gateKnownProblems(run({}, 60.1), [])).toHaveLength(1);
  });

  it('KSI 1: refuses a broken rule, too few histories, an event that never came, and slowness', () => {
    const met = { sum: { n: HISTORIES, broken: 0 }, seconds: 30, neverHappened: [] as string[] };
    expect(ksi1Problems(met)).toEqual([]);
    expect(ksi1Problems({ ...met, sum: { n: HISTORIES, broken: 1 } })).toHaveLength(1);
    expect(ksi1Problems({ ...met, sum: { n: HISTORIES - 1, broken: 0 } })).toHaveLength(1);
    expect(ksi1Problems({ ...met, neverHappened: ['second ticks'] })).toHaveLength(1);
    expect(ksi1Problems({ ...met, seconds: 61 })).toHaveLength(1);
  });

  it('misses.json names cells that are judged, each once, with a reading that misses', () => {
    const misses = readMisses();
    const kinds = new Map(JUDGED.map((one: Reading) => [one.cell, one.kind]));
    expect(new Set(misses.map((one: { cell: string }) => one.cell)).size).toBe(misses.length);
    for (const { cell, target, reading, of, why } of misses) {
      const kind = kinds.get(cell) as string;
      expect(kind, cell).toBeDefined();
      expect(target, cell).toBe(KINDS[kind].target);
      const value = reading === 'endless' ? Number.POSITIVE_INFINITY : reading;
      expect(meets(kind, value), cell).toBe(false);
      expect(of, cell).toBeGreaterThanOrEqual(KINDS[kind].least);
      expect(why.length, cell).toBeGreaterThan(20);
    }
  });
});

describe('--record', () => {
  const ksi1 = {
    sum: { n: HISTORIES, events: 4_000_000, broken: 0 },
    seconds: 30,
    neverHappened: [],
  };
  const faults = Object.keys(FAULTS).map((name) => ({ name, found: true }));
  const newRoot = () => {
    const root = mkdtempSync(join(tmpdir(), 'kpi-automations-'));
    const rows = () => readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8').split('\n');
    return { root, rows };
  };

  it('writes both readings, a miss as a miss, and one row each', () => {
    const { root, rows } = newRoot();
    mkdirSync(join(root, 'docs'));
    const ksi2 = run({ [COUNT]: 4.8, '5 % 0 busy: most': 5.4, [FOUND]: 84 });
    writeRecord({ ksi1, faults, ksi2 }, 'X01', root);
    const kpi = readKpi(root);
    expect(kpi.KSI1).toMatchObject({ value: 0, target: TARGETS.KSI1, pass: true });
    expect(kpi.KSI1.detail).toContain('8 of 8 planted faults found');
    expect(kpi.KSI2).toMatchObject({ value: 3, target: TARGETS.KSI2, pass: false });
    expect(kpi.KSI2.detail).toMatch(/^3 cells missed/);
    expect(kpi.KSI2.detail).toContain('one count: 2 missed, worst 5.4 % (5 % 0 busy: most)');
    expect(kpi.KSI2.detail).toContain(`halved result found: 1 missed, worst 84.0 % (${FOUND})`);
    const own = rows().filter((row) => row.includes('KSI'));
    expect(own).toHaveLength(2);
    const cells = own.map((row) => row.split('|').map((cell) => cell.trim()));
    expect(cells.map((row) => [row[2], row[3], row.length])).toEqual([
      ['X01', 'KSI1', 7],
      ['X01', 'KSI2', 7],
    ]);
    expect(cells[0]?.[5]).toMatch(/^target met/);
    expect(cells[1]?.[5]).toMatch(/^target missed/);
  });

  it('KSI1 does not pass with a fault that was not found, KSI2 passes without a miss', () => {
    const reading = ksi2Reading(run());
    expect(reading).toMatchObject({ value: 0, pass: true });
    const { root } = newRoot();
    const seven = faults.map((one, i) => ({ ...one, found: i > 0 }));
    // Without a folder for the log nothing is written there; the reading is.
    expect(() => writeRecord({ ksi1, faults: seven, ksi2: run() }, null, root)).toThrow();
    expect(readKpi(root).KSI1).toMatchObject({ pass: false });
    expect(readKpi(root).KSI1.detail).toContain('7 of 8 planted faults found');
  });
});

describe('the simulations', () => {
  const some = SIMULATIONS.filter(
    (one: { cell: number; sim: string; mean?: number }) =>
      one.cell % 23 === 0 && (one.sim === 'trials' || (one.mean ?? 0) <= 5),
  );

  it(
    'KSI 1 gives the same with one and with four workers',
    async () => {
      const [one, four] = await Promise.all(
        [1, 4].map((workers) => measureKsi1({ trials: 700, workers })),
      );
      expect(one?.sum).toEqual(four?.sum);
      expect(one?.sum.n).toBe(700);
      expect(one?.sum.broken).toBe(0);
    },
    WORKERS_MS,
  );

  it(
    'KSI 2 gives the same with one and with four workers, and in this thread',
    async () => {
      expect(new Set(some.map((one: { sim: string }) => one.sim)).size).toBe(2);
      const [one, four, here] = await Promise.all(
        [1, 4, 0].map((workers) => measureKsi2({ trials: 12, workers, simulations: some })),
      );
      expect(one?.readings.length).toBeGreaterThan(10);
      expect(one?.readings).toEqual(four?.readings);
      expect(one?.readings).toEqual(here?.readings);
    },
    WORKERS_MS,
  );

  it('another seed gives other histories', async () => {
    const [a, b] = await Promise.all(
      [1, 2].map((seed) => measureKsi1({ trials: 30, workers: 0, seed })),
    );
    expect(a?.sum.seen).not.toEqual(b?.sum.seen);
  });

  it('a worst 10 minutes from single units and from counts by the minute agree', () => {
    for (const count of [1, 2, 200]) {
      const tenants = tenantsOf(count);
      const pattern = PATTERNS.peak;
      const next = mulberry32(count);
      const days = 1500;
      const meanOf = (draw: () => number) => {
        let sum = 0;
        let squares = 0;
        for (let i = 0; i < days; i++) {
          const value = draw();
          sum += value;
          squares += value * value;
        }
        return { mean: sum / days, error2: (squares / days - (sum / days) ** 2) / days };
      };
      const units = meanOf(() => highestOfUnits(next, poisson(next, 288), pattern, tenants));
      const minutes = meanOf(() => highestOfMinutes(next, 0.2, pattern, tenants));
      const error = Math.sqrt(units.error2 + minutes.error2);
      expect(Math.abs(units.mean - minutes.mean), `${count} tenants`).toBeLessThan(3.5 * error);
      expect(units.mean).toBeGreaterThan(3);
    }
  });

  it('the split drawn in blocks crosses as often as event by event', () => {
    const next = mulberry32(11);
    const share = 0.5;
    const least = boundary(kernel, share);
    const ofShare = binomialAt(share);
    const runs = 4000;
    const events = 600;
    let blocks = 0;
    let single = 0;
    for (let i = 0; i < runs; i++) {
      if (walkSplit(next, events, least, ofShare).crossed) blocks++;
      const seen = { new: 0, old: 0 };
      for (let event = 0; event < events; event++) {
        if (next() < share) seen.new++;
        else seen.old++;
        if (seen.new >= least(seen.old)) {
          single++;
          break;
        }
      }
    }
    expect(single).toBeGreaterThan(50);
    expect(Math.abs(blocks - single)).toBeLessThan(3.5 * Math.sqrt(blocks + single));
  });

  it('goes on with `splitByChance` where `splitLeast` ends', () => {
    const least = boundary(kernel, 0.5);
    const table = kernel.splitLeast(0.5);
    expect(least(200)).toBe(table[200]);
    for (const old of [201, 700]) {
      expect(kernel.splitByChance(least(old), old, 0.5)).toBeLessThanOrEqual(0.001);
      expect(kernel.splitByChance(least(old) - 1, old, 0.5)).toBeGreaterThan(0.001);
    }
  });

  it('draws with the right mean and variance', () => {
    const next = mulberry32(3);
    const draws = 40_000;
    const check = (draw: () => number, mean: number, variance: number) => {
      let sum = 0;
      let squares = 0;
      for (let i = 0; i < draws; i++) {
        const value = draw();
        sum += value;
        squares += (value - mean) ** 2;
      }
      expect(Math.abs(sum / draws - mean)).toBeLessThan(4 * Math.sqrt(variance / draws));
      expect(squares / draws / variance).toBeCloseTo(1, 1);
    };
    for (const [n, p] of [
      [18, 0.2],
      [400, 0.95],
      [2000, 0.5],
    ] as const) {
      const draw = binomialAt(p);
      check(() => draw(next, n), n * p, n * p * (1 - p));
    }
    for (const mean of [0.1, 7, 60]) {
      check(() => poisson(next, mean), mean, mean);
      const table = poissonAt(mean);
      check(() => table(next), mean, mean);
    }
  });
});

describe('planted faults', () => {
  it('there are eight, each a copy with other functions than the package has', () => {
    expect(Object.keys(FAULTS)).toHaveLength(8);
    for (const name of Object.keys(FAULTS)) {
      const planted = kernelOf(name) as Record<string, unknown>;
      const changed = Object.keys(kernel).filter(
        (key) => planted[key] !== (kernel as Record<string, unknown>)[key],
      );
      const two = name === 'silent-watcher';
      expect(changed, name).toHaveLength(two ? 2 : 1);
    }
  });

  it('a second tick that moves again is found by rule 6', async () => {
    const { found, by } = await measureFault('tick-twice', { trials: 150, workers: 0 });
    expect(found).toBe(true);
    expect(by).toMatchObject([{ rule: 6, of: 150 }]);
  });

  it('a burst against the mean is found by the days', async () => {
    const { found, by } = await measureFault('burst-against-mean', { trials: 5, workers: 0 });
    expect(found).toBe(true);
    expect(by[0]).toMatchObject({ kind: 'burst', met: false });
  });

  it('a fault that breaks nothing is not found', async () => {
    const { found } = await measureFault('burst-swings', { trials: 1, workers: 0 });
    expect(found).toBe(false);
  });
});

describe('kept histories', () => {
  const file = new URL('../../../packages/automations/test/histories.json', import.meta.url);
  const kept = JSON.parse(readFileSync(file, 'utf8'));

  it('covers every rule', () => {
    expect(new Set(kept.map((one: { rule: number }) => one.rule))).toEqual(
      new Set([1, 2, 3, 4, 5, 6, 7, 8]),
    );
  });

  // `fault` null: a history that showed a fault of the package itself.
  for (const { name, fault, rule, ...history } of kept) {
    it(`${name}`, () => {
      expect(replay(kernel, history)).toEqual([]);
      if (fault === null) return;
      const planted = kernelOf(fault);
      expect(replay(planted, history).map((one: { rule: number }) => one.rule)).toContain(rule);
      // Kept as short as it can be.
      expect(shorten(planted, history, rule).events).toHaveLength(history.events.length);
    });
  }

  // Two things the reviewer's own histories had and the generator did not make: a list of the staff's
  // limits that is not known, and a mark of the watcher that is no time. Each with a fault of its kind.
  const setup = {
    staff: { prices: ['a', 'b'], per_day: 3 },
    complete: true,
    unit: 'case',
    text: false,
    inUse: 'code',
    total: 150,
    places: [1, 2, null],
  };

  it('an act without a known list of limits is refused, and a fault that lets it pass breaks rule 2', () => {
    const emptyList = { rev: 0, values: {}, complete: false };
    const planted = {
      ...kernel,
      mayAct: (def: unknown, limits: { values?: unknown } | null | undefined, act: unknown) =>
        kernel.mayAct(def, limits?.values ? limits : emptyList, act),
    };
    const history = (list: string) => ({
      setup,
      events: [
        { do: 'unit', after: 1, tenant: 0, process: 0, roll: 0.5, unread: false },
        {
          do: 'act',
          after: 1,
          unit: 0,
          process: 0,
          name: 'send',
          facts: { discount: 5, own: true, prices: ['a'], today: 1 },
          first: false,
          torn: null,
          list,
        },
      ],
    });
    expect(replay(planted, history('known'))).toEqual([]);
    for (const list of ['known', 'missing', 'null', 'no_values']) {
      expect(replay(kernel, history(list)), list).toEqual([]);
      if (list === 'known') continue;
      expect(replay(planted, history(list)), list).toEqual([
        { rule: 2, event: 1, what: 'send passes prices, per_day' },
      ]);
    }
  });

  it('a mark of the watcher that is no time is silence, and a fault that hears it breaks rule 5', () => {
    type State = { trial: { watchedUntil: string } | null } | null;
    const heard = (state: State) =>
      state?.trial && Number.isNaN(Date.parse(state.trial.watchedUntil))
        ? { ...state, trial: { ...state.trial, watchedUntil: '9999-01-01T00:00:00.000Z' } }
        : state;
    const planted = {
      ...kernel,
      drawOpen: (state: State, input: unknown) => kernel.drawOpen(heard(state), input),
      choose: (def: unknown, state: State, input: unknown) =>
        kernel.choose(def, heard(state), input),
    };
    const history = (mark?: string) => ({
      setup,
      events: [
        { do: 'write', after: 1, wide: false },
        { do: 'check', after: 1, pick: 0, result: 'ok' },
        { do: 'begin', after: 1, pick: 0 },
        { do: 'silent', after: 1, hours: 2, ...(mark && { mark }) },
      ],
    });
    expect(replay(kernel, history('unreadable'))).toEqual([]);
    // A watcher that only falls silent is heard for 15 minutes more: the fault changes nothing there.
    expect(replay(planted, history())).toEqual([]);
    const rules = replay(planted, history('unreadable')).map((one: { rule: number }) => one.rule);
    expect(rules).toContain(5);
  });

  it('the second evaluation of the limits refuses what it cannot show to be kept', () => {
    const facts = { discount: 5, own: true, prices: ['a'], today: 1 };
    const send = (over: object) => ({ name: 'send', facts: { ...facts, ...over } });
    const staff = { prices: ['a', 'b'], per_day: 3 };
    expect(brokenLimits(staff, send({}))).toEqual([]);
    expect(brokenLimits({}, send({ prices: ['z'], today: 9 }))).toEqual([]);
    expect(brokenLimits(staff, send({ today: 3 }))).toEqual(['per_day']);
    expect(brokenLimits(staff, send({ prices: ['z'], own: false }))).toEqual(['record', 'prices']);
    expect(brokenLimits(staff, send({ discount: null }))).toEqual(['discount']);
    expect(brokenLimits(staff, { name: 'erase', facts: {} })).toEqual(['unknown_act']);
    // The list is not known: no limit of the staff can be shown to be kept; those of the code can.
    expect(brokenLimits(null, send({}))).toEqual(['prices', 'per_day']);
    const book = { name: 'book', facts: { days: 3, calendar: 'own' } };
    expect(brokenLimits(null, book)).toEqual([]);
  });
});
