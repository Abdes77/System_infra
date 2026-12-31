// Tests of `node tools/kpi/experiment-rules.mjs`: the arguments and what is written; for KTB5 the rows, every limit on
// both sides (time included) and small runs of the simulation; for KTB6 the judge, a few histories, the planted faults
// and the shortening. No reading is taken here.
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { verdictOf } from '../../../packages/experiment-rules/src/index.ts';
import { FAULTS } from '../experiment-rules/faults.mjs';
import { halfBound } from '../experiment-rules/half-bound.mjs';
import {
  HISTORIES,
  neverSeen,
  newTally,
  newWorld,
  PARTS,
  play,
  playAll,
  playRandom,
  shorten,
} from '../experiment-rules/histories.mjs';
import { Judge } from '../experiment-rules/judge.mjs';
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
import {
  findPlants,
  HISTORIES_FILE,
  keep,
  keepHistories,
  parseArgs,
  readingOfHistories,
} from '../experiment-rules.mjs';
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
    const kpis = ['KTB5', 'KTB6'];
    const none = { kpis, isGate: false, isQuick: false, fault: null, plants: null };
    expect(parseArgs([])).toEqual(none);
    for (const id of kpis) {
      expect(parseArgs(['--only', id, '--gate'])).toEqual({ ...none, kpis: [id], isGate: true });
    }
    expect(parseArgs(['--quick'])).toEqual({ ...none, isQuick: true });
    expect(parseArgs(['--fault', 'half-bound', '--gate'])).toEqual({
      ...none,
      kpis: ['KTB5'],
      isGate: true,
      fault: 'half-bound',
    });
    expect(parseArgs(['--plant', 'missing-fact']).plants).toEqual(['missing-fact']);
    expect(parseArgs(['--only', 'KTB5', '--plant', 'all']).plants).toHaveLength(24);
  });

  it('refuses what is unknown, incomplete or contradictory', () => {
    expect(() => parseArgs(['--quick', '--gate'])).toThrow(/--quick/);
    expect(() => parseArgs(['--only', 'KTB9'])).toThrow(/KTB9/);
    expect(() => parseArgs(['--only'])).toThrow(/--only/);
    expect(() => parseArgs(['--fault', 'toString'])).toThrow(/toString/);
    expect(() => parseArgs(['--fault', '--gate'])).toThrow(/--fault/);
    expect(() => parseArgs(['--seed', '1'])).toThrow(/--seed/);
    expect(() => parseArgs(['--plant', 'toString'])).toThrow(/toString/);
    expect(() => parseArgs(['--plant'])).toThrow(/--plant/);
    expect(() => parseArgs(['--plant', 'all', '--fault', 'half-bound'])).toThrow(/not both/);
    expect(() => parseArgs(['--only', 'KTB6', '--fault', 'half-bound'])).toThrow(/KTB5/);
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

describe('the histories (KTB6)', () => {
  const SMALL = 1500;
  const LIMITS_SET = {
    'price_floor:EUR': 500,
    'price_cap:EUR': 1600,
    features_always: ['core'],
    words_never: ['free'],
    reviewed: true,
  };
  const DAY = 86_400_000;
  /** Until b is in use, put there by staff. */
  const IN_USE = [
    { type: 'start', goal: 'share', challengers: 1, by: 'ai' },
    { type: 'winner', key: 'b', n: 5000, factor: 1.5 },
    { type: 'time', ms: 15 * DAY, figures: true },
    { type: 'applied', use: true },
  ];

  it('a few: none breaks a rule, and everything occurs', () => {
    expect(HISTORIES).toBe(100_000);
    const { tally, brokenCount, found } = playAll(SMALL);
    expect(found).toEqual([]);
    expect(brokenCount).toBe(0);
    expect(neverSeen(tally)).toEqual([]);
    expect(Object.values(tally).map((counts) => Object.keys(counts).length)).toEqual([19, 9, 7, 6]);
  });

  it('are the same for the same number, and played again from their list', () => {
    const { events } = playRandom(7);
    expect(playRandom(7).events).toEqual(events);
    expect(playRandom(8).events).not.toEqual(events);
    const [first, again] = [newTally(), newTally()];
    playRandom(7, PARTS, first);
    expect(play(events, PARTS, again)).toBeNull();
    expect(again).toEqual(first);
  });

  it('all 24 planted faults are found, each by the rule it breaks', () => {
    const { lines, areAllFound } = findPlants(Object.keys(FAULTS));
    expect(lines.at(-1)).toBe('24 of 24 found');
    expect(areAllFound).toBe(true);
    for (const [i, { rule }] of Object.values(FAULTS).entries()) {
      expect(lines[i]).toContain(`found by rule ${rule}, seed 4307, history `);
    }
  });

  it('a fault that is not found is told', () => {
    // It needs a drop between the verdict and the tick; the first history does not have that.
    const { lines, areAllFound } = findPlants(['dropped-applied', 'empty-list-stops'], 1);
    expect(areAllFound).toBe(false);
    expect(lines[0]).toContain('NOT FOUND by rule 2');
    expect(lines.at(-1)).toBe('1 of 2 found');
  });

  it('rule 5: writing to what was handed in is found', () => {
    const writes = {
      ...PARTS,
      nextMove: (input: { mode: string }) => {
        input.mode = 'ai_applies';
        return { do: 'stay' };
      },
    };
    expect(play(IN_USE, writes)).toMatchObject({ rule: 5 });
    const changesGoal = {
      ...PARTS,
      verdictOf: (input: Parameters<typeof verdictOf>[0]) => {
        Object.assign(input.goal, { tolerance: 1 });
        return verdictOf(input);
      },
    };
    expect(play(IN_USE, changesGoal)).toMatchObject({ rule: 5 });
  });

  it('rule 5: other limits, another mode, goal or version in the engine are found', () => {
    const event = { type: 'watcher_silent', ms: 0 };
    const look = (change: object) => {
      const world = newWorld();
      const judge = new Judge(world);
      return judge.after(event, [], Object.assign(world, change));
    };
    expect(look({})).toBeNull();
    expect(look({ limits: { rev: 1, values: { reviewed: true } } })).toMatchObject({ rule: 5 });
    expect(look({ limits: { rev: 2, values: {} } })).toMatchObject({ rule: 5 });
    expect(look({ mode: 'ai_applies' })).toMatchObject({ rule: 5 });

    const started = (change: object) => {
      const world = newWorld();
      const judge = new Judge(world);
      const test = { no: 1, goal: { tolerance: 0.1 }, guards: [], versions: { a: { ref: 'x' } } };
      Object.assign(world, { test });
      const start = { type: 'start', by: 'ai' };
      expect(judge.after(start, [{ did: 'start' }], world)).toBeNull();
      return judge.after(event, [], Object.assign(world, { test: { ...test, ...change } }));
    };
    expect(started({})).toBeNull();
    expect(started({ goal: { tolerance: 0.2 } })).toMatchObject({ rule: 5 });
    expect(started({ guards: [{}] })).toMatchObject({ rule: 5 });
    expect(started({ versions: { a: { ref: 'y' } } })).toMatchObject({ rule: 5 });
  });

  it('a call that is refused breaks the history, under no rule', () => {
    const refuses = {
      ...PARTS,
      nextMove: () => {
        throw new TypeError('nextMove: now');
      },
    };
    expect(play(IN_USE, refuses)).toEqual({ rule: 'none, a call failed', why: 'nextMove: now' });
  });

  it('an undo brings back what was in use, but not over what staff changed since', () => {
    const tally = newTally();
    const undone = (changed: boolean) => [...IN_USE, { type: 'undo', changed }, { type: 'time' }];
    expect(play(undone(false), PARTS, tally)).toBeNull();
    expect(play(undone(true), PARTS, tally)).toBeNull();
    expect(tally.do.return).toBe(2);
    // Taken back too much: what staff changed is overwritten.
    const world = newWorld();
    const judge = new Judge(world);
    expect(
      judge.after({ type: 'time' }, [], Object.assign(world, { inUse: { ref: 'other' } })),
    ).toMatchObject({ rule: 8 });
  });

  it('a history is made as short as it can be', () => {
    const { plant } = FAULTS['empty-list-stops'];
    const act = { type: 'act', act: 'send', part: false, unit: null };
    const long = [
      { type: 'limits_saved', values: LIMITS_SET },
      { type: 'mode', to: 'ai_applies' },
      ...IN_USE,
      { type: 'list_emptied' },
      { type: 'time', ms: 1000, figures: true },
      { ...act, currency: 'USD', facts: { c: { price: 1 } } },
    ];
    expect(play(long)).toBeNull();
    expect(shorten(long, plant(PARTS))).toEqual([act]);
  });

  it('the reading: met, late, and missed for each reason', () => {
    const played = playAll(SMALL);
    const at = (seconds: number, change = {}) =>
      readingOfHistories({ ...played, ...change }, seconds);
    expect(at(59.9)).toMatchObject({ verdict: 'met', pass: true, value: 0 });
    expect(at(60)).toMatchObject({ verdict: 'time', pass: false });
    expect(at(120)).toMatchObject({ verdict: 'time', pass: false });
    expect(at(120.1)).toMatchObject({ verdict: 'missed', pass: false });
    const found = [{ number: 3, rule: 2, why: 'x', events: [] }];
    const broken = at(10, { brokenCount: 1, found });
    expect(broken).toMatchObject({ verdict: 'missed', pass: false, value: 1 });
    expect(broken.detail).toContain('target missed: 1 of 1,500 broken');
    expect(broken.detail).toContain('first: history 3, rule 2');
    const { tally } = played;
    for (const [what, name] of [
      ['event', 'undo'],
      ['why', 'paused'],
      ['do', 'warn'],
    ] as const) {
      const without = { ...tally, [what]: { ...tally[what], [name]: 0 } };
      const unseen = at(10, { tally: without });
      expect(unseen).toMatchObject({ verdict: 'missed', pass: false });
      expect(unseen.detail).toContain(`never occurred: ${what} ${name}`);
    }
  });

  it('writes the reading, its row, and by name the histories that broke a rule', () => {
    const root = mkdtempSync(join(tmpdir(), 'ktb6-'));
    mkdirSync(join(root, 'docs'));
    mkdirSync(join(root, HISTORIES_FILE, '..'), { recursive: true });
    keep('KTB6', readingOfHistories(playAll(SMALL), 20), 'TAB7S06b', root);
    expect(readKpi(root).KTB6).toMatchObject({ value: 0, pass: true });
    expect(readKpi(root).KTB6.target).toContain('0 of 100,000 histories');
    const log = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');
    expect(log).toMatch(
      /^\| \d{4}-\d\d-\d\d \| TAB7S06b \| KTB6 \| 0 histories broken \| target met; /m,
    );

    const found = [{ number: 3, rule: 2, events: [{ type: 'time' }] }];
    keepHistories(found, root);
    keepHistories([...found, { number: 9, rule: 1, events: [] }], root);
    const kept = JSON.parse(readFileSync(join(root, HISTORIES_FILE), 'utf8'));
    expect(kept.map(({ name }: { name: string }) => name)).toEqual([
      'rule 2, seed 4307, history 3',
      'rule 1, seed 4307, history 9',
    ]);
  });
});
