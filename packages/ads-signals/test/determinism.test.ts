// The same figures give the same bytes (spec Q41.210): every generated case answers the same when it is
// repeated in five ways, and the cases go through every state, verdict and branch of Q41.204 to
// Q41.209. `golden.test.ts` and `golden.node.test.ts` hold the answers themselves.
import { afterAll, describe, expect, it } from 'vitest';
import { dayNumber } from '../src/day.ts';
import type {
  DayPoint,
  Metric,
  PacingInput,
  Series,
  SplitItem,
  Totals,
  Trial,
  WasteInput,
} from '../src/index.ts';
import { DEFAULTS } from '../src/index.ts';
import { round6 } from '../src/number.ts';
import {
  BLOCKS,
  COUNT,
  FUNCTIONS,
  type FunctionName,
  generateBlock,
  PER_BLOCK,
  SEED,
} from './generate.ts';
import { call, canonical, type Functions, PACKAGE } from './golden-run.ts';
import { type Random, seeded } from './random.ts';
import type { SplitCase } from './split-generate.ts';
import { branchesOf, BRANCHES as SPLIT_BRANCHES } from './split-run.ts';

// ---------- the five ways ----------

const WAYS = ['twice', 'shuffled', 'members', 'others between', 'frozen'] as const;
type Way = (typeof WAYS)[number];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The same value with the members of every object the other way round. */
function turned(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(turned);
  if (!isObject(value)) return value;
  const members = Object.entries(value).reverse();
  return Object.fromEntries(members.map(([name, x]) => [name, turned(x)]));
}

function deepFreeze(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  Object.freeze(value);
  for (const member of Object.values(value)) deepFreeze(member);
}

/** The functions that take rows or items; `smoothedRate` is the one that takes no object at all. */
const WITH_LISTS: readonly FunctionName[] = ['totals', 'anomaly', 'fatigue', 'splitBudget'];
const WITH_OBJECTS: readonly FunctionName[] = FUNCTIONS.filter((fn) => fn !== 'smoothedRate');

/** The arguments of one of `WITH_LISTS` with its rows or items in another order. */
function shuffled(random: Random, [first, ...more]: readonly unknown[]): unknown[] {
  if (Array.isArray(first)) return [random.shuffle(first), ...more];
  const series = first as Series;
  return [{ ...series, days: random.shuffle(series.days) }, ...more];
}

/** What `result` holds that JSON has no place for, or that JSON would change. */
function unfit(value: unknown, at = 'result'): string[] {
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([name, x]) => unfit(x, `${at}.${name}`));
  }
  const isFit =
    typeof value === 'number'
      ? Number.isFinite(value) && !Object.is(value, -0)
      : value === null || ['string', 'boolean'].includes(typeof value);
  return isFit ? [] : [`${at} is ${Object.is(value, -0) ? '-0' : String(value)}`];
}

type Inputs = Readonly<Record<FunctionName, readonly unknown[][]>>;

interface Repeated {
  calls: Record<Way, number>;
  differences: Record<Way, string[]>;
  unfit: string[];
}

const eachWay = <T>(make: () => T) =>
  Object.fromEntries(WAYS.map((way) => [way, make()])) as Record<Way, T>;

/** Calls every function with each of its inputs, and again in each of the five ways. */
function repeat(functions: Functions, inputs: Inputs, seed: number): Repeated {
  const random = seeded(seed);
  const found: Repeated = { calls: eachWay(() => 0), differences: eachWay(() => []), unfit: [] };
  inputs.totals.forEach((_, i) => {
    const argsOf = (fn: FunctionName) => inputs[fn][i] as unknown[];
    const first = new Map<FunctionName, string>();
    const again = (way: Way, fn: FunctionName, args: readonly unknown[]) => {
      found.calls[way] += 1;
      let text: string;
      try {
        text = canonical(call(functions, fn, args));
      } catch (error) {
        text = String(error); // a function that writes to its frozen input
      }
      if (text !== first.get(fn)) found.differences[way].push(`${fn}, case ${i}: ${text}`);
    };
    for (const fn of FUNCTIONS) {
      const args = argsOf(fn);
      const result = call(functions, fn, args);
      const faults = unfit(result);
      if (faults.length > 0) {
        found.unfit.push(...faults.map((fault) => `${fn}, case ${i}: ${fault}`));
        continue;
      }
      const text = canonical(result);
      if (canonical(JSON.parse(JSON.stringify(result))) !== text) {
        found.unfit.push(`${fn}, case ${i}: changed by JSON`);
      }
      first.set(fn, text);
      again('twice', fn, args);
      if (WITH_LISTS.includes(fn)) again('shuffled', fn, shuffled(random, args));
      if (WITH_OBJECTS.includes(fn)) again('members', fn, turned(args) as unknown[]);
    }
    // The other way round, so that all eight others ran between a function's first call and this one.
    for (const fn of FUNCTIONS.toReversed()) again('others between', fn, argsOf(fn));
    for (const fn of FUNCTIONS) {
      deepFreeze(argsOf(fn));
      again('frozen', fn, argsOf(fn));
    }
  });
  return found;
}

const PER_TEST = 500;

/** The inputs of `count` cases from number `from` on; they lie in one block. */
function inputsOf(from: number, count = PER_TEST): Inputs {
  const block = Math.floor(from / PER_BLOCK);
  const start = from % PER_BLOCK;
  const lists = FUNCTIONS.map((fn) => [fn, generateBlock(fn, block).slice(start, start + count)]);
  return Object.fromEntries(lists) as Inputs;
}

describe('the same answer again', () => {
  const total = { cases: 0, unfit: 0, calls: eachWay(() => 0), differences: eachWay(() => 0) };
  afterAll(() => {
    console.info(
      `seed ${SEED}: ${total.cases} of ${COUNT} cases, nine functions each; calls ` +
        `${JSON.stringify(total.calls)}; differences ${JSON.stringify(total.differences)}; ` +
        `results that JSON would change ${total.unfit}`,
    );
  });

  it.each(Array.from({ length: COUNT / PER_TEST }, (_, i) => i * PER_TEST))(
    `in all five ways, ${PER_TEST} cases from number %i on`,
    (from) => {
      const inputs = inputsOf(from);
      const found = repeat(PACKAGE, inputs, SEED + from);
      total.cases += inputs.totals.length;
      total.unfit += found.unfit.length;
      for (const way of WAYS) {
        total.calls[way] += found.calls[way];
        total.differences[way] += found.differences[way].length;
      }
      expect(found.unfit).toEqual([]);
      expect(found.differences).toEqual(eachWay(() => []));
      expect(found.calls).toEqual({
        ...eachWay(() => PER_TEST * FUNCTIONS.length),
        shuffled: PER_TEST * WITH_LISTS.length,
        members: PER_TEST * WITH_OBJECTS.length,
      });
    },
  );

  describe('a function that breaks it is found', () => {
    const waysOf = (totals: (series: Series) => unknown): Way[] => {
      const { differences, unfit: faults } = repeat({ ...PACKAGE, totals }, inputsOf(0, 50), SEED);
      expect(faults).toEqual([]);
      return WAYS.filter((way) => differences[way].length > 0);
    };
    let calls = 0;

    it.each<[string, (series: Series) => unknown, Way[]]>([
      [
        'one that counts its calls',
        () => {
          calls += 1;
          return calls;
        },
        [...WAYS],
      ],
      ['one that takes the rows as they come', ({ days }) => days[0]?.day ?? null, ['shuffled']],
      [
        'one that takes the members as they come',
        ({ days }) => Object.keys(days[0] ?? {})[0] ?? null,
        ['members'],
      ],
      [
        'one that sorts its input in place',
        ({ days }) => days.sort((a, b) => (a.day < b.day ? -1 : 1)).length,
        ['frozen'],
      ],
    ])('%s', (_, totals, ways) => {
      expect(waysOf(totals)).toEqual(ways);
    });

    it('one that depends on a call of another function', () => {
      let isPaced = false;
      const pacing = () => {
        isPaced = true;
        return null;
      };
      const functions = { ...PACKAGE, pacing, totals: () => isPaced };
      const { differences } = repeat(functions, inputsOf(0, 1), SEED);
      expect(WAYS.filter((way) => differences[way].length > 0)).toEqual([
        'others between',
        'frozen',
      ]);
    });

    it.each([
      [undefined, 'undefined'],
      [Number.NaN, 'NaN'],
      [Number.POSITIVE_INFINITY, 'Infinity'],
      [-0, '-0'],
    ])('a result that holds %s', (value, text) => {
      expect(unfit({ a: [1, { b: value }] })).toEqual([`result.a.1.b is ${text}`]);
      expect(() => canonical({ a: [1, { b: value }] })).toThrow(`a result holds ${text}`);
    });
  });
});

// ---------- every state, verdict and branch ----------

type Found = Record<string, boolean>;
type Args = readonly unknown[];

/** The parameters of a case, its own or the defaults. */
const paramsOf = <Name extends string>(fn: FunctionName, p: unknown) =>
  (p ?? DEFAULTS[fn]) as Record<Name, number>;
/** Gives the rows of `series` from one day number to another, both included. */
function windowsOf(series: Series): (first: number, last: number) => DayPoint[] {
  const rows = series.days.map((row) => ({ row, n: dayNumber(row.day) }));
  return (first, last) => rows.filter(({ n }) => n >= first && n <= last).map(({ row }) => row);
}
const sumOf = (list: readonly number[]): number => list.reduce((sum, x) => sum + x, 0);

const VALUES: Record<Metric, (row: DayPoint) => number | null> = {
  spend: (row) => row.spendMinor,
  clicks: (row) => row.clicks,
  leads: (row) => row.leads,
  costPerClick: (row) => (row.clicks === 0 ? null : row.spendMinor / row.clicks),
  clickRate: (row) => (row.impressions === 0 ? null : row.clicks / row.impressions),
};

const NEAR_LIMIT = 'expected 99,000 to 100,000';

/** By function: which branches a case went through, worked out from its input and its answer. */
const BRANCHES_OF: Record<FunctionName, (args: Args, result: never) => Found> = {
  totals: (args, result: Totals) => {
    const [{ days }, from, to] = args as [Series, string, string];
    const has = (day: string) => days.some((row) => row.day === day);
    return {
      'no row at all': days.length === 0,
      'no row from from to to': days.length > 0 && result.days === 0,
      'rows left out': result.days > 0 && result.days < days.length,
      'every row added': result.days > 0 && result.days === days.length,
      'from equal to to': from === to,
      'a row on from': has(from),
      'a row on to': has(to),
      'parts of leads': !Number.isInteger(result.leads),
      'parts of customers': !Number.isInteger(result.customers),
      'sums above 10^12': result.spendMinor > 1e12,
    };
  },
  rates: (args, result: Record<string, number | null>) => {
    const [t] = args as [Totals];
    const names = Object.keys(result);
    return {
      ...Object.fromEntries(names.map((name) => [name, result[name] !== null])),
      ...Object.fromEntries(names.map((name) => [`${name} null`, result[name] === null])),
      'all null': names.every((name) => result[name] === null),
      'a rate above 1': (result.leadRate ?? 0) > 1,
      'a quotient past the finite numbers': t.leads > 0 && result.costPerLead === null,
    };
  },
  smoothedRate: (args) => {
    const [hits, tries, priorRate, weight] = args as [number, number, number, number];
    return {
      'tries and weight 0': tries + weight === 0,
      'tries 0': tries === 0 && weight > 0,
      'weight 0': tries > 0 && weight === 0,
      'hits 0': hits === 0,
      'prior rate 0': priorRate === 0,
      'tries, weight and prior rate': tries > 0 && weight > 0 && priorRate > 0,
    };
  },
  pacing: (args, result: { state: string; ratio: number; dailyToFinishMinor: number }) => {
    const [input, p] = args as [PacingInput, unknown];
    const { limitMinor, spentMinor, dayOfMonth, daysInMonth } = input;
    const { under, over } = paramsOf<'under' | 'over'>('pacing', p);
    const hasLimit = limitMinor > 0;
    return {
      under: result.state === 'under',
      on_course: hasLimit && result.state === 'on_course',
      over: hasLimit && result.state === 'over',
      'ratio equal to under': hasLimit && result.ratio === under && result.state === 'on_course',
      'ratio equal to over': hasLimit && result.ratio === over && result.state === 'on_course',
      'limit 0, nothing spent': !hasLimit && spentMinor === 0,
      'limit 0, spent': !hasLimit && spentMinor > 0,
      'last day of the month': dayOfMonth === daysInMonth,
      'nothing left to spend': dayOfMonth < daysInMonth && spentMinor >= limitMinor,
      'a rest left out of the daily amount':
        dayOfMonth < daysInMonth &&
        result.dailyToFinishMinor > 0 &&
        (limitMinor - spentMinor) % (daysInMonth - dayOfMonth) > 0,
    };
  },
  waste: (args, result: { wasteful: boolean; probability: number; expected: number }) => {
    const [{ spendMinor, leads }, p] = args as [WasteInput, unknown];
    const { alpha, minSpendMinor } = paramsOf<'alpha' | 'minSpendMinor'>('waste', p);
    const { expected, probability } = result;
    const isRare = probability < alpha;
    return {
      wasteful: result.wasteful,
      'not wasteful: too little spent': isRare && spendMinor < minSpendMinor,
      'not wasteful: probable enough': !isRare && spendMinor >= minSpendMinor,
      'nothing expected': expected === 0,
      'expected below 0.1': expected > 0 && expected < 0.1,
      'expected 0.1 to 10': expected >= 0.1 && expected < 10,
      'expected 10 to 1,000': expected >= 10 && expected < 1000,
      'expected 1,000 to 99,000': expected >= 1000 && expected < 99_000,
      [NEAR_LIMIT]: expected >= 99_000 && expected <= 100_000,
      'leads below the expected': Math.floor(leads) < Math.floor(expected),
      'leads at the expected or above': Math.floor(leads) >= Math.floor(expected),
      'parts of leads': !Number.isInteger(leads),
      'probability between 0 and 1': probability > 0 && probability < 1,
    };
  },
  anomaly: (args, result: { state: string; score: number | null; median: number | null }) => {
    const [series, metric, day, p] = args as [Series, Metric, string, unknown];
    const { window, minPoints, threshold } = paramsOf<'window' | 'minPoints' | 'threshold'>(
      'anomaly',
      p,
    );
    const at = dayNumber(day);
    const rowsOf = windowsOf(series);
    const rows = rowsOf(at - window, at - 1);
    const points = rows.map(VALUES[metric]).filter((x) => x !== null);
    const [row] = rowsOf(at, at);
    const x = row ? VALUES[metric](row) : null;
    const isJudged = result.state !== 'insufficient_data';
    // At least half of the points equal to the median is what a MAD of 0 means.
    const equal = points.filter((point) => round6(point) === result.median).length;
    const isFlat = isJudged && equal * 2 > points.length;
    return {
      ...Object.fromEntries(
        ['normal', 'high', 'low', 'insufficient_data'].map((s) => [s, result.state === s]),
      ),
      ...Object.fromEntries(
        Object.keys(VALUES).map((name) => [`${name} judged`, isJudged && metric === name]),
      ),
      'no row of the day': row === undefined,
      'the day has no value': row !== undefined && x === null,
      'too few points': x !== null && points.length < minPoints,
      'exactly enough points': isJudged && points.length === minPoints,
      'a day without a row': isJudged && rows.length < window,
      'a day without a value': isJudged && points.length < rows.length,
      'an even number of points': isJudged && points.length % 2 === 0,
      'an odd number of points': isJudged && points.length % 2 === 1,
      'rows outside the window': rowsOf(0, at - window - 1).length > 0,
      'later rows': rowsOf(at + 1, at + 9).length > 0,
      'MAD 0, score 0': isFlat && result.score === 0,
      'MAD 0, high': isFlat && result.score === threshold,
      'MAD 0, low': isFlat && result.score === -threshold,
      'MAD above 0': isJudged && !isFlat && result.score !== 0,
    };
  },
  fatigue: (
    args,
    result: { tired: boolean; recentRate: number | null; beforeRate: number | null },
  ) => {
    const [series, today, p] = args as [Series, string, unknown];
    const { recent, before, drop, minImpressions } = paramsOf<
      'recent' | 'before' | 'drop' | 'minImpressions'
    >('fatigue', p);
    const at = dayNumber(today);
    const rowsOf = windowsOf(series);
    const { tired, recentRate, beforeRate } = result;
    const late = rowsOf(at - recent, at - 1);
    const early = rowsOf(at - recent - before, at - recent - 1);
    const shown = (rows: readonly DayPoint[]) => sumOf(rows.map((row) => row.impressions));
    const clicked = (rows: readonly DayPoint[]) => sumOf(rows.map((row) => row.clicks));
    const isEnough = shown(late) >= minImpressions && shown(early) >= minImpressions;
    const most = round6((1 - drop) * (beforeRate ?? 0));
    const isDropped = recentRate !== null && beforeRate !== null && recentRate <= most;
    return {
      tired,
      'recentRate null': recentRate === null,
      'beforeRate null': beforeRate === null,
      'too few recent impressions': recentRate !== null && shown(late) < minImpressions,
      'too few impressions before': beforeRate !== null && shown(early) < minImpressions,
      'no drop': isEnough && !isDropped,
      'a drop that may be chance': isEnough && isDropped && !tired,
      'tired, exactly at the drop': tired && recentRate === most,
      'recent clicks above impressions': clicked(late) > shown(late) && shown(late) > 0,
      'clicks above impressions before': clicked(early) > shown(early) && shown(early) > 0,
      'a row of today': rowsOf(at, at).length > 0,
      'rows before both windows': rowsOf(0, at - recent - before - 1).length > 0,
    };
  },
  compareRates: (
    args,
    result: { verdict: string; z: number | null; difference: number | null },
  ) => {
    const [a, b, days, p] = args as [Trial, Trial, number, unknown];
    const { minTries, minHits, minDays, maxDays } = paramsOf<
      'minTries' | 'minHits' | 'minDays' | 'maxDays'
    >('compareRates', p);
    const { verdict, z } = result;
    const hits = Math.min(a.hits, a.tries) + Math.min(b.hits, b.tries);
    const hasTries = Math.min(a.tries, b.tries) >= minTries;
    const isJudged = z !== null;
    return {
      ...Object.fromEntries(
        ['a_better', 'b_better', 'no_difference', 'inconclusive'].map((v) => [v, verdict === v]),
      ),
      'insufficient_data: tries of a': a.tries < minTries,
      'insufficient_data: tries of b': b.tries < minTries,
      'insufficient_data: hits': hasTries && round6(hits) < minHits,
      'insufficient_data: minDays': hasTries && round6(hits) >= minHits && days < minDays,
      'insufficient_data: maxDays': isJudged && verdict === 'insufficient_data',
      'insufficient_data after maxDays': !isJudged && days >= maxDays,
      'days equal to maxDays': isJudged && days === maxDays,
      'hits above tries': isJudged && (a.hits > a.tries || b.hits > b.tries),
      'common share 0': isJudged && hits === 0,
      'common share 1': isJudged && hits === a.tries + b.tries,
      'parts of hits': isJudged && !Number.isInteger(a.hits + b.hits),
    };
  },
  splitBudget: (args, result: { id: string; dailyMinor: number }[]) => {
    const [items, totalMinor, p] = args as [SplitItem[], number, SplitCase['p']];
    const through = branchesOf(p ? { items, totalMinor, p } : { items, totalMinor }, result);
    const unlocked = items.filter((item) => !item.locked);
    const known = unlocked.filter((item) => item.spendMinor > 0);
    return {
      ...Object.fromEntries(SPLIT_BRANCHES.map((branch) => [branch, through.includes(branch)])),
      'no items': items.length === 0,
      'only locked items': items.length > 0 && unlocked.length === 0,
      'an item without figures beside one with': known.length > 0 && known.length < unlocked.length,
      'no item with figures': unlocked.length > 0 && known.length === 0,
      'figures without a click': known.length > 0 && known.every((item) => item.clicks === 0),
      'an unlocked item with a daily amount of 0': unlocked.some((item) => item.dailyMinor === 0),
      'part of the total left over': sumOf(result.map((x) => x.dailyMinor)) < totalMinor,
    };
  },
};

describe('the generated cases', () => {
  it.each(FUNCTIONS)('go through every branch of %s', (fn) => {
    const counts: Record<string, number> = {};
    let cases = 0;
    let own = 0;
    let defaults = 0;
    const nearLimit: number[] = [];
    // A case with parameters of its own fills every argument.
    const hasOwn = (args: Args) => fn in DEFAULTS && args.length === PACKAGE[fn].length;
    for (let block = 0; block < BLOCKS; block += 1) {
      let near = 0;
      for (const args of generateBlock(fn, block)) {
        cases += 1;
        if (hasOwn(args)) {
          own += 1;
          if (canonical(args.at(-1)) === canonical(DEFAULTS[fn])) defaults += 1;
        }
        const found = BRANCHES_OF[fn](args, call(PACKAGE, fn, args) as never);
        for (const [name, isFound] of Object.entries(found)) {
          counts[name] = (counts[name] ?? 0) + (isFound ? 1 : 0);
        }
        if (found[NEAR_LIMIT]) near += 1;
      }
      nearLimit.push(near);
    }
    console.info(
      `${fn}, seed ${SEED}: ${cases} cases, ${own} with parameters of their own; ` +
        JSON.stringify(counts),
    );
    expect(cases).toBe(COUNT);
    expect(own).toBe(fn in DEFAULTS ? COUNT / 4 : 0);
    // The lists of `split-generate.ts` hold the defaults too, so a few of its sets are the same.
    expect(defaults).toBeLessThanOrEqual(fn === 'splitBudget' ? COUNT / 400 : 0);
    expect(Object.keys(counts).filter((name) => counts[name] === 0)).toEqual([]);
    if (fn === 'waste') {
      expect(Math.min(...nearLimit)).toBeGreaterThan(1); // the longest sums, in every block
      // The ranges end at 100,000: a case above it would be in none of them.
      const ranges = Object.keys(counts).filter((name) => name.includes('expected'));
      const inRange = ranges.filter((name) => !name.startsWith('leads'));
      expect(sumOf(inRange.map((name) => counts[name] as number))).toBe(COUNT);
    }
  });

  it('are made alone per block, as new objects, and differ from block to block', () => {
    for (const fn of FUNCTIONS) {
      const [one, again, other] = [3, 3, 4].map((block) => generateBlock(fn, block));
      expect(again).toHaveLength(PER_BLOCK);
      expect(canonical(again)).toBe(canonical(one));
      expect(canonical(other?.slice(0, 50))).not.toBe(canonical(one?.slice(0, 50)));
      expect(again?.[0]).not.toBe(one?.[0]);
    }
  });
});
