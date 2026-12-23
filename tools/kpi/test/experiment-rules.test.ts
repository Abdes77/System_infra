// Tests of `node tools/kpi/experiment-rules.mjs` (KTB5): the arguments, the rows, every limit on both sides (time
// included), what is written, and small runs of the simulation. The reading itself is not taken here.
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { verdictOf } from '../../../packages/experiment-rules/src/index.ts';
import { halfBound } from '../experiment-rules/half-bound.mjs';
import { simulateAll } from '../experiment-rules/pool.mjs';
import { cutMeans, cutsOf, Draws, TWO_32 } from '../experiment-rules/random.mjs';
import {
  exitCodeOf,
  readingOf,
  rowsOf,
  TIME_LIMIT_S,
  TIME_TARGET_S,
  tableOf,
} from '../experiment-rules/reading.mjs';
import {
  DRAWINGS,
  FAULT_DRAWINGS,
  KINDS,
  quick,
  SEED,
  trueLead,
} from '../experiment-rules/rows.mjs';
import { nextLook, simulate } from '../experiment-rules/simulate.mjs';
import { keep, parseArgs } from '../experiment-rules.mjs';
import { readKpi } from '../lib.mjs';

type Drawing = (typeof DRAWINGS)[number];
type Kind = keyof typeof KINDS;
const FAST = 10;

/** The drawing whose first judge has this kind and name. */
function drawingOf(kind: Kind, name: string): Drawing {
  const found = DRAWINGS.find(({ judges }) => judges[0]?.kind === kind && judges[0].name === name);
  if (!found) throw new Error(`no row ${kind} ${name}`);
  return found;
}

/** Tallies in which every row is well inside its limit. */
const goodTallies = (drawings: Drawing[]) =>
  drawings.map((drawing) =>
    drawing.judges.map(({ kind, runs }) => ({
      runs,
      winners: kind === 'better' ? runs : 0,
      worse: 0,
      applied: 0,
      broken: 0,
      leadSum: kind === 'lead' ? runs * trueLead(drawing) : 0,
    })),
  );

/** The reading when only this counter of this row is not good. */
function readingWith(kind: Kind, name: string, change: Record<string, number>, seconds = FAST) {
  const tallies = goodTallies(DRAWINGS);
  let changed = 0;
  DRAWINGS.forEach((drawing, i) => {
    drawing.judges.forEach((judge, j) => {
      if (judge.kind !== kind || judge.name !== name) return;
      Object.assign(tallies[i]?.[j] ?? {}, change);
      changed += 1;
    });
  });
  expect(changed).toBe(1);
  return readingOf(rowsOf(DRAWINGS, tallies), seconds);
}

describe('arguments', () => {
  it('reads every option', () => {
    const none = { kpis: ['KTB5'], isGate: false, isQuick: false, fault: null };
    expect(parseArgs([])).toEqual(none);
    expect(parseArgs(['--only', 'KTB5', '--gate'])).toEqual({ ...none, isGate: true });
    expect(parseArgs(['--quick'])).toEqual({ ...none, isQuick: true });
    expect(parseArgs(['--fault', 'half-bound', '--gate'])).toEqual({
      ...none,
      isGate: true,
      fault: 'half-bound',
    });
  });

  it('refuses what is unknown, incomplete or contradictory', () => {
    expect(() => parseArgs(['--quick', '--gate'])).toThrow(/--quick/);
    expect(() => parseArgs(['--only', 'KTB9'])).toThrow(/KTB9/);
    expect(() => parseArgs(['--only'])).toThrow(/--only/);
    expect(() => parseArgs(['--fault', 'toString'])).toThrow(/toString/);
    expect(() => parseArgs(['--fault', '--gate'])).toThrow(/--fault/);
    expect(() => parseArgs(['--seed', '1'])).toThrow(/--seed/);
  });
});

describe('the rows', () => {
  const judged = DRAWINGS.flatMap((drawing) => drawing.judges.map((judge) => ({ drawing, judge })));
  const of = (kind: Kind) => judged.filter(({ judge }) => judge.kind === kind);
  const runsOf = (kind: Kind) => [...new Set(of(kind).map(({ judge }) => judge.runs))].sort();

  it('are the ones of the brief, with their numbers of runs and units', () => {
    expect(SEED).toBe(4307);
    const counts = Object.fromEntries(
      Object.keys(KINDS).map((kind) => [kind, of(kind as Kind).length]),
    );
    // equal: (5 shares + 4 amounts) x 5 splits; baseline: 9 halved and 7 doubled, x 2 splits.
    expect(counts).toEqual({
      equal: 45,
      baseline: 32,
      guards: 4,
      guardsMore: 2,
      better: 12,
      split: 4,
      lead: 12,
      tenth: 3,
    });
    expect(runsOf('equal')).toEqual([3000]);
    expect(runsOf('baseline')).toEqual([12_000, 3000]);
    expect(
      of('baseline')
        .filter(({ judge }) => judge.runs === 12_000)
        .map(({ judge }) => judge.name),
    ).toEqual(['share of 2 %, 80/20, baseline double', 'share of 5 %, 80/20, baseline double']);
    expect(runsOf('guards')).toEqual([12_000, 3000]);
    expect(runsOf('guardsMore')).toEqual([3000]);
    expect(runsOf('better')).toEqual([1000]);
    expect(runsOf('split')).toEqual([3000]);
    expect(runsOf('lead')).toEqual([4000]);
    expect(runsOf('tenth')).toEqual([12_000]);
    const units = (kind: Kind) => [...new Set(of(kind).map(({ drawing }) => drawing.units))];
    expect(Object.keys(KINDS).flatMap((kind) => units(kind as Kind))).toEqual([
      20_000, 20_000, 20_000, 20_000, 80_000, 102_400, 40_000, 120_000,
    ]);
    expect(new Set(DRAWINGS.map(({ stream }) => stream)).size).toBe(DRAWINGS.length);
    expect(new Set(judged.map(({ judge }) => `${judge.kind} ${judge.name}`)).size).toBe(114);
  });

  it('look every 20 units and after 20,000 every 100, or at the doublings', () => {
    const looks = (drawing: Drawing) => {
      const list = [];
      for (let now = 0; now < drawing.units; ) {
        now = nextLook(drawing, now);
        list.push(now);
      }
      return list;
    };
    const often = looks(drawingOf('tenth', 'amounts sigma 1, 10 % not zero, 50/50'));
    expect(often).toHaveLength(2000);
    expect(often.slice(998, 1002)).toEqual([19_980, 20_000, 20_100, 20_200]);
    expect(looks(drawingOf('split', 'units, 95/5'))).toEqual([
      200, 400, 800, 1600, 3200, 6400, 12_800, 25_600, 51_200, 102_400,
    ]);
  });

  it('are cut to a tenth of the runs by --quick', () => {
    const runs = quick(DRAWINGS).flatMap(({ judges }) => judges.map((judge) => judge.runs));
    expect([...new Set(runs)].sort()).toEqual([100, 1200, 300, 400]);
  });
});

describe('the verdicts', () => {
  it.each<[Kind, string, string, number, number, string]>([
    ['equal', 'share of 2 %, growing', 'winners', 105, 106, 'wrong winner'],
    ['equal', 'share of 80 %, four versions', 'worse', 105, 106, 'wrongly worse'],
    ['baseline', 'share of 5 %, 50/50, baseline half', 'winners', 105, 106, 'wrong winner'],
    ['baseline', 'share of 2 %, 80/20, baseline double', 'worse', 420, 421, 'wrongly worse'],
    ['guards', 'share of 5 %, 50/50', 'worse', 112, 113, 'dropped by any goal'],
    ['guards', 'share of 20 %, 80/20', 'worse', 450, 451, 'dropped by any goal'],
    ['better', 'amounts sigma 2, 10 % not zero, 80/20', 'winners', 950, 949, 'found'],
    ['split', 'units, four versions', 'broken', 15, 16, 'called broken'],
    ['tenth', 'amounts sigma 1, 10 % not zero, 50/50', 'winners', 1920, 1921, 'winner'],
    ['tenth', 'amounts sigma 1.5, 10 % not zero, 50/50', 'winners', 996, 997, 'winner'],
    ['tenth', 'amounts sigma 2, 10 % not zero, 50/50', 'winners', 744, 745, 'winner'],
    ['tenth', 'amounts sigma 1, 10 % not zero, 50/50', 'applied', 1068, 1069, 'apply'],
    ['tenth', 'amounts sigma 1.5, 10 % not zero, 50/50', 'applied', 336, 337, 'apply'],
    ['tenth', 'amounts sigma 2, 10 % not zero, 50/50', 'applied', 312, 313, 'apply'],
  ])('%s, %s, %s: %d is inside, %d is not', (kind, name, count, inside, outside, what) => {
    const met = readingWith(kind, name, { [count]: inside });
    expect(met).toMatchObject({ verdict: 'met', pass: true, misses: [] });
    expect(exitCodeOf(met.verdict, true)).toBe(0);

    const missed = readingWith(kind, name, { [count]: outside });
    expect(missed).toMatchObject({ verdict: 'missed', pass: false });
    expect(missed.misses).toHaveLength(1);
    expect(missed.misses[0]).toContain(`target missed: ${what} `);
    expect(missed.misses[0]).toContain(`"${name}"`);
    expect(missed.detail.startsWith(`target missed: ${what} `)).toBe(true);
    expect(exitCodeOf(missed.verdict, true)).toBe(1);
    expect(exitCodeOf(missed.verdict, false)).toBe(0);
  });

  it.each([1, -1])('the lead shown, 2 %% off to the side %d', (side) => {
    const name = 'amounts sigma 2, 10 % not zero, 95/5';
    const sum = 4000 * trueLead(drawingOf('lead', name));
    const at = (off: number) => readingWith('lead', name, { leadSum: sum * (1 + side * off) });
    expect(at(0.0199).verdict).toBe('met');
    expect(at(0.0201).verdict).toBe('missed');
    expect(at(0.0201).misses[0]).toContain('target missed: lead shown ');
  });

  it('a row without a limit never misses, and its figure is told', () => {
    const reading = readingWith('guardsMore', 'share of 5 %, 80/20', { worse: 3000 });
    expect(reading).toMatchObject({ verdict: 'met', value: 0 });
    expect(reading.detail).toContain('dropped by any goal 100 % (3,000 of 3,000), no limit');
  });

  it('the value is the largest wrong share of the rows with a limit', () => {
    const reading = readingWith('equal', 'share of 2 %, growing', { winners: 60, worse: 90 });
    expect(reading.value).toBe(3);
    expect(reading.detail).toContain('largest wrong share in equal, share of 2 %, growing');
  });

  it('time: below 300 s met, up to 600 s missed on time only, above it missed', () => {
    const at = (seconds: number, winners = 0) =>
      readingWith('equal', 'share of 2 %, growing', { winners }, seconds);
    expect(at(TIME_TARGET_S - 0.1)).toMatchObject({ verdict: 'met', pass: true });
    for (const seconds of [TIME_TARGET_S, TIME_LIMIT_S]) {
      const late = at(seconds);
      expect(late).toMatchObject({ verdict: 'time', pass: false });
      expect(late.detail.startsWith(`missed on time only: ${seconds} s`)).toBe(true);
      expect(exitCodeOf(late.verdict, true)).toBe(0);
    }
    const tooLate = at(TIME_LIMIT_S + 0.1);
    expect(tooLate).toMatchObject({ verdict: 'missed', pass: false });
    expect(tooLate.detail.startsWith('target missed: 600.1 s')).toBe(true);
    expect(exitCodeOf(tooLate.verdict, true)).toBe(1);
    // Late and a figure outside its limit is no miss on time only.
    expect(at(400, 106).verdict).toBe('missed');
  });

  it('refuses a row that was never run', () => {
    expect(() => readingWith('split', 'units, 50/50', { runs: 0 })).toThrow(/no run/);
  });

  it('the row of the method is printed as its limit, not as a pass', () => {
    const lines = tableOf(rowsOf(DRAWINGS, goodTallies(DRAWINGS)));
    expect(lines.some((line) => line.includes('limit of the method, not a pass of it'))).toBe(true);
    expect(lines).toHaveLength(114 + Object.keys(KINDS).length);
  });
});

describe('what is written', () => {
  it('the reading into kpi.json and one row into the log', () => {
    const root = mkdtempSync(join(tmpdir(), 'ktb5-'));
    mkdirSync(join(root, 'docs'));
    const reading = readingWith('equal', 'share of 2 %, growing', { winners: 90 }, 400);
    keep('KTB5', reading, 'TAB7S06a', root);
    expect(readKpi(root).KTB5).toMatchObject({ value: 3, pass: false, detail: reading.detail });
    const log = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');
    expect(log).toMatch(/^\| \d{4}-\d\d-\d\d \| TAB7S06a \| KTB5 \| largest wrong share 3 % \| /m);
    expect(log).toContain('target missed on time only; seed 4307');
  });
});

describe('the chance', () => {
  it('is the same for the same run and another for another', () => {
    const draws = new Draws();
    const first = (seed: number, stream: number, run: number) => {
      draws.restart(seed, stream, run);
      return Array.from({ length: 2000 }, () => draws.next());
    };
    expect(first(1, 2, 3)).toEqual(first(1, 2, 3));
    for (const other of [first(2, 2, 3), first(1, 3, 3), first(1, 2, 4)]) {
      const same = first(1, 2, 3).filter((number, i) => number === other[i]);
      expect(same.length).toBeLessThan(3);
    }
  });

  it('is even, normal and has the means the baselines come from', () => {
    const draws = new Draws();
    draws.restart(SEED, 1000, 0);
    const count = 400_000;
    let even = 0;
    let normal = 0;
    let squares = 0;
    let cut = 0;
    let uncut = 0;
    const caps = cutsOf(1);
    for (let i = 0; i < count; i += 1) {
      even += draws.next() / TWO_32;
      const z = draws.normal();
      normal += z;
      squares += z * z;
      cut += Math.min(Math.exp(z), caps.cut);
      uncut += Math.min(Math.exp(z), caps.uncut);
    }
    // Each within five standard errors or more.
    expect(Math.abs(even / count - 0.5)).toBeLessThan(0.0025);
    expect(Math.abs(normal / count)).toBeLessThan(0.008);
    expect(Math.abs(squares / count - 1)).toBeLessThan(0.012);
    const means = cutMeans(1);
    expect(Math.abs(cut / count / means.cut - 1)).toBeLessThan(0.007);
    expect(Math.abs(uncut / count / means.uncut - 1)).toBeLessThan(0.01);
  });
});

describe('the simulation, small', () => {
  const small = (drawing: Drawing, runs: number): Drawing => ({
    ...drawing,
    judges: drawing.judges.map((judge) => ({ ...judge, runs })),
  });

  it('gives the same tallies whoever simulates which runs', async () => {
    const drawings = [
      small(drawingOf('equal', 'share of 50 %, growing'), 30),
      small(drawingOf('lead', 'amounts sigma 1, 10 % not zero, 80/20'), 7),
    ];
    const [one, two] = await Promise.all([
      simulateAll(drawings, { workers: 1, piece: 10 }),
      simulateAll(drawings, { workers: 2, piece: 10 }),
    ]);
    expect(two).toEqual(one);
    expect(one[0]).toEqual(simulate(drawings[0], 0, 30));
    expect(one[1]?.[0]?.leadSum).toBeCloseTo(simulate(drawings[1], 0, 7)[0]?.leadSum ?? 0, 9);
  });

  it('counts only the runs a judge has', () => {
    const drawing = drawingOf('equal', 'share of 2 %, 80/20');
    expect(drawing.judges.map(({ runs }) => runs)).toEqual([3000, 3000, 12_000]);
    expect(simulate(drawing, 2999, 3001).map(({ runs }) => runs)).toEqual([1, 1, 2]);
  });

  it('finds what is better, sees a sound split and shows the true lead', () => {
    const better = simulate(drawingOf('better', 'amounts sigma 1, 30 % not zero, 50/50'), 0, 20);
    expect(better[0]?.winners).toBeGreaterThanOrEqual(19);
    expect(simulate(drawingOf('split', 'units, 80/20'), 0, 20)[0]?.broken).toBe(0);
    const lead = drawingOf('lead', 'share of 20 %, 50/50');
    const shown = (simulate(lead, 0, 50)[0]?.leadSum ?? 0) / 50;
    expect(Math.abs(shown / 0.1 - 1)).toBeLessThan(0.03);
  });

  it('half-bound: names many times as many wrong winners, and is a miss', () => {
    expect(FAULT_DRAWINGS).toHaveLength(1);
    const drawings = FAULT_DRAWINGS.map((drawing) => small(drawing, 200));
    const sound = simulate(drawings[0], 0, 200)[0];
    const faulty = drawings.map((drawing) => simulate(drawing, 0, 200, 'half-bound'));
    expect(sound?.winners).toBeLessThan(10);
    const { misses } = readingOf(rowsOf(drawings, faulty), FAST);
    expect(misses.some((line) => line.startsWith('target missed: wrong winner'))).toBe(true);
  });

  it('half-bound decides from halved bounds and leaves the rest', () => {
    const total = (n: number, hits: number) => ({ n, sum: hits, squares: hits, hits });
    const ask = (hits: number, days = 30) => {
      const input = {
        goal: {
          measure: 'share',
          better: 'more',
          baseline: 0.2,
          tolerance: 0.1,
          uncutBaseline: null,
        },
        guards: [],
        stages: [{ shares: { a: 1, b: 1 }, totals: { a: total(1000, 200), b: total(1000, hits) } }],
        challengers: ['b'],
        drawnCounts: [],
        days,
        minDays: 14,
        complete: false,
        watching: false,
      } as const;
      return [verdictOf(input), halfBound(verdictOf)(input)];
    };
    expect(ask(250).map(({ state }) => state)).toEqual(['too_early', 'winner']);
    expect(ask(250, 3).map(({ state }) => state)).toEqual(['too_early', 'too_early']);
    expect(ask(150).map(({ state }) => state)).toEqual(['too_early', 'no_better']);
    expect(ask(205).map(({ state }) => state)).toEqual(['too_early', 'too_early']);
    expect(ask(400).map(({ state }) => state)).toEqual(['winner', 'winner']);
  });
});
