// Runs the case files. `registerCases` makes one test per case of a function, for S03, S05 and S06.
// `registerCaseFiles` checks the files themselves, without calling a function of the package:
// `cases.test.ts` (happy-dom) and `cases.node.test.ts` (node) both call it. It walks over the
// functions of `REFERENCE`; a new entry there needs its case file in the two test files.
import { beforeEach, describe, expect, it } from 'vitest';
import type { Case } from './cases/types.ts';
import { seeded } from './random.ts';
import { REFERENCE } from './reference.ts';

type WindowType = 'object' | 'undefined';

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const member of Object.values(value)) deepFreeze(member);
  }
  return value;
}

/** Calls `fn` with the frozen arguments of `c` and compares the whole answer or the whole message. */
export function checkCase(fn: (...args: never[]) => unknown, c: Case): void {
  const call = () => (fn as (...args: unknown[]) => unknown)(...deepFreeze(c.args));
  if (c.throws === undefined) {
    expect(call()).toStrictEqual(c.result);
    return;
  }
  let caught: unknown;
  try {
    call();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(TypeError);
  expect((caught as TypeError).message).toBe(c.throws);
}

/**
 * One test per case, with the name of the case as its title. `windowType` is what `typeof window` must
 * be: `'object'` under happy-dom, `'undefined'` under node.
 */
export function registerCases(
  fn: (...args: never[]) => unknown,
  cases: readonly Case[],
  windowType: WindowType,
): void {
  for (const c of cases) {
    it(c.name, () => {
      expect(typeof window).toBe(windowType);
      checkCase(fn, c);
    });
  }
}

// ---------- the refusal paths of section 3 of the contract ----------

const SERIES = [
  'series',
  'series.id',
  'series.days',
  'series.days[i]',
  'series.days[i].day', // a bad day
  'series.days[i].day', // a day that is there already
  'series.days[i].spendMinor',
  'series.days[i].impressions',
  'series.days[i].clicks',
  'series.days[i].leads',
  'series.days[i].customers',
  'series.days[i].valueMinor',
];
const UNKNOWN = 'p.<unknown>';
const params = (...names: string[]) => ['p', ...names.map((name) => `p.${name}`), UNKNOWN];
const members = (at: string, names: string) => names.split(' ').map((name) => `${at}.${name}`);

/** Per function every path; one named twice is refused for two reasons and needs two cases. */
const PATHS: Record<string, readonly string[]> = {
  totals: [...SERIES, 'from', 'to', 'from'],
  rates: ['t', ...members('t', 'spendMinor impressions clicks leads customers valueMinor days')],
  smoothedRate: ['hits', 'tries', 'tries', 'priorRate', 'weight'],
  pacing: [
    'input',
    ...members(
      'input',
      'limitMinor spentMinor dayOfMonth daysInMonth dayOfMonth currentDailyMinor',
    ),
    ...params('under', 'over'),
  ],
  waste: [
    'input',
    ...members('input', 'spendMinor leads targetCostMinor'),
    ...params('alpha', 'tolerance', 'minSpendMinor'),
  ],
  anomaly: [...SERIES, 'metric', 'day', ...params('window', 'minPoints', 'minPoints', 'threshold')],
  fatigue: [...SERIES, 'today', ...params('recent', 'before', 'drop', 'minImpressions', 'z')],
  compareRates: [
    ...['a', 'a.tries', 'a.hits', 'b', 'b.tries', 'b.hits', 'days'],
    ...params('minTries', 'minHits', 'minDays', 'maxDays', 'maxDays', 'z', 'sameWithin'),
  ],
  splitBudget: [
    ...['items', 'items[i]', 'items[i].id', 'items[i].id'],
    ...members(
      'items[i]',
      'dailyMinor minMinor maxMinor minMinor locked clicks leads customers spendMinor',
    ),
    ...['totalMinor', 'totalMinor'],
    ...params('maxShift', 'customerWeight', 'weight', 'floor'),
  ],
};

/** The path a message names, with `[i]` for an index and one word for an unknown member of `p`. */
function pathOf(fn: string, message: string): string {
  if (!message.startsWith(`${fn}: `)) return `(no message of ${fn}) ${message}`;
  const path = message.slice(fn.length + 2).replace(/\[\d+\]/g, '[i]');
  const isKnown = PATHS[fn]?.includes(path);
  return path.startsWith('p.') && path !== 'p.' && !isKnown ? UNKNOWN : path;
}

const count = (list: readonly string[], item: string) => list.filter((x) => x === item).length;

// ---------- results that are wrong by one unit or one state ----------

/** Every state or verdict of the results, by the member that holds it. */
function wordsOf(results: readonly unknown[]): Map<string, Set<string>> {
  const words = new Map<string, Set<string>>();
  const walk = (value: unknown, at: string): void => {
    if (typeof value === 'string') words.set(at, (words.get(at) ?? new Set()).add(value));
    if (typeof value === 'object' && value !== null) {
      for (const [name, member] of Object.entries(value)) walk(member, name);
    }
  };
  for (const result of results) walk(result, '');
  return words;
}

/** Enough for every other state or verdict; a split has a thousand ids, of which a few will do. */
const MOST_WORDS = 4;

/** The other values that stand in for one value of a result. */
function others(value: unknown, words: ReadonlySet<string> | undefined): unknown[] {
  if (value === null) return [0];
  if (typeof value === 'boolean') return [!value];
  if (typeof value === 'string') {
    return [...(words ?? [])].filter((word) => word !== value).slice(0, MOST_WORDS);
  }
  if (typeof value !== 'number' || value >= 1e11) return []; // one unit is within 1 part in 10^12
  // Above 10^5 the 6th decimal is within that part too, so there the unit is 1.
  const unit = Math.abs(value) < 1e5 ? 1e6 : 1;
  return [1, -1].map((step) => (Math.round(value * unit) + step) / unit);
}

/** Of a longer list only the entries at both ends are changed, this many in all. */
const MOST_ENTRIES = 12;

/** Copies of `value` with one leaf changed, one list per leaf. */
function changed(
  value: unknown,
  words: ReadonlyMap<string, ReadonlySet<string>>,
  at = '',
): { kind: string; copies: unknown[] }[] {
  if (typeof value !== 'object' || value === null) {
    return [{ kind: typeof value, copies: others(value, words.get(at)) }];
  }
  const entries = Object.entries(value);
  const half = MOST_ENTRIES / 2;
  const some = entries.filter((_, i) => i < half || i >= entries.length - half);
  return some.flatMap(([name, member]) =>
    changed(member, words, name).map(({ kind, copies }) => ({
      kind,
      copies: copies.map((copy) => {
        if (!Array.isArray(value)) return { ...value, [name]: copy };
        return value.map((x, i) => (String(i) === name ? copy : x));
      }),
    })),
  );
}

// ---------- the tests of the case files ----------

interface CaseFile {
  fn: string;
  check: (args: unknown[], result: unknown) => string[] | null;
  cases: readonly Case[];
}

function registerFile({ fn, check, cases }: CaseFile): void {
  const answered = cases.filter((c) => 'result' in c);

  describe(fn, () => {
    it('every case has a name of its own and either a result or a refusal', () => {
      const names = cases.map((c) => c.name);
      expect(names.filter((name) => !name.startsWith(`${fn}: `))).toEqual([]);
      expect(names.filter((name) => count(names, name) > 1)).toEqual([]);
      expect(cases.filter((c) => 'result' in c === 'throws' in c)).toEqual([]);
    });

    it('every refusal names a path of the contract, and every path is refused', () => {
      const paths = PATHS[fn] ?? [];
      const refused = cases.flatMap((c) => (c.throws === undefined ? [] : pathOf(fn, c.throws)));
      expect(refused.filter((path) => !paths.includes(path))).toEqual([]);
      expect(paths.filter((path) => count(refused, path) < count(paths, path))).toEqual([]);
    });

    it('the reference agrees with every result', () => {
      const faults: string[] = [];
      const open: string[] = [];
      for (const c of answered) {
        const found = check(c.args, c.result);
        if (found === null) open.push(c.name);
        else faults.push(...found.map((fault) => `${c.name}: ${fault}`));
      }
      if (open.length > 0) console.info(`not checked by the reference: ${open.join('; ')}`);
      expect(faults).toEqual([]);
      expect(answered.length).toBeGreaterThan(open.length);
    });

    it('the reference reports a result that is wrong by one unit or one state', () => {
      const words = wordsOf(answered.map((c) => c.result));
      const passed: string[] = [];
      let reported = 0;
      for (const c of answered) {
        if (check(c.args, c.result) === null) continue;
        for (const { kind, copies } of changed(c.result, words)) {
          const missed = copies.filter((copy) => !check(c.args, copy)?.length);
          reported += copies.length - missed.length;
          // On a rounding tie, and past the end of the Poisson table, one of the two neighbours of a
          // number may pass, never both.
          const allowed = kind === 'number' ? 1 : 0;
          if (missed.length > allowed) passed.push(`${c.name}: ${JSON.stringify(missed)}`);
        }
      }
      expect(passed).toEqual([]);
      expect(reported).toBeGreaterThanOrEqual(2);
    });
  });
}

function registerToolTests(): void {
  describe('the runner', () => {
    const half = (x: unknown): unknown => {
      if (typeof x !== 'number') throw new TypeError('half: x');
      return { of: x / 2 };
    };

    it('accepts the right answer and the right refusal', () => {
      checkCase(half, { name: 'a', args: [3], result: { of: 1.5 } });
      checkCase(half, { name: 'b', args: ['3'], throws: 'half: x' });
    });

    it.each<[string, (...args: never[]) => unknown, Case]>([
      ['another number', half, { name: 'a', args: [3], result: { of: 1.6 } }],
      ['-0 for 0', half, { name: 'a', args: [-0], result: { of: 0 } }],
      ['a member too many', half, { name: 'a', args: [3], result: { of: 1.5, to: undefined } }],
      ['another message', half, { name: 'a', args: ['3'], throws: 'half: y' }],
      ['an answer instead of a refusal', half, { name: 'a', args: [3], throws: 'half: x' }],
      [
        'an error that is no TypeError',
        () => {
          throw new Error('half: x');
        },
        { name: 'a', args: ['3'], throws: 'half: x' },
      ],
      [
        'a changed argument',
        (list: number[]) => {
          list.sort();
          return 1;
        },
        { name: 'a', args: [[2, 1]], result: 1 },
      ],
    ])('refuses %s', (_, fn, c) => {
      expect(() => checkCase(fn, c)).toThrow();
    });
  });

  describe('the reference', () => {
    const rate = (result: unknown) => REFERENCE.smoothedRate?.([1, 3, 0, 0], result);
    const none = (result: unknown) => REFERENCE.smoothedRate?.([0, 3, 0, 0], result);

    it('reports what no function may return', () => {
      expect(rate(0.333333)).toEqual([]);
      expect(rate(1 / 3)).toEqual(['the result is not rounded: 0.3333333333333333']);
      expect(rate(null)).toHaveLength(1);
      expect(rate(Number.NaN)).toHaveLength(1);
      expect(none(0)).toEqual([]);
      expect(none(-0)).toHaveLength(1);
    });

    it('reports a missing and an extra member', () => {
      const args = [{ spendMinor: 0, leads: 0, targetCostMinor: 1 }];
      const right = { wasteful: false, probability: 1, expected: 0 };
      expect(REFERENCE.waste?.(args, right)).toEqual([]);
      expect(REFERENCE.waste?.(args, { ...right, lambda: 0 })).toHaveLength(1);
      expect(REFERENCE.waste?.(args, { wasteful: false, probability: 1 })).toHaveLength(1);
    });

    // Items a and b of the spec, whose shares are 0.75731 and 0.24269.
    const item = { dailyMinor: 1000, minMinor: 100, maxMinor: 5000, locked: false, clicks: 400 };
    const items = [
      { ...item, id: 'a', leads: 20, customers: 2, spendMinor: 30000 },
      { ...item, id: 'b', leads: 8, customers: 0, spendMinor: 30000 },
    ];
    const split = (totalMinor: number, a: number, b: number, others: object = {}) =>
      REFERENCE.splitBudget?.(
        [items.map((x) => ({ ...x, ...others })), totalMinor],
        [
          { id: 'a', dailyMinor: a },
          { id: 'b', dailyMinor: b },
        ],
      );

    it('accepts the right splits', () => {
      expect(split(1000, 757, 243)).toEqual([]);
      expect(split(1600, 800, 800)).toEqual([]);
      expect(split(1000, 1000, 0, { minMinor: 600 })).toEqual([]);
      expect(split(2000, 1000, 1000, { locked: true })).toEqual([]);
    });

    it.each<[string, ReturnType<typeof split>]>([
      ['another sum', split(1000, 757, 242)],
      ['two units on the wrong item', split(1000, 759, 241)],
      ['an amount below its lower bound', split(1600, 801, 799)],
      ['an amount above its upper bound', split(2000, 1201, 799)],
      ['the larger share left out', split(1000, 0, 1000, { minMinor: 600 })],
      ['an item left out without need', split(1000, 1000, 0)],
      ['a locked item that is changed', split(2000, 999, 1001, { locked: true })],
      ['locked items above the total', split(1999, 1000, 1000, { locked: true })],
    ])('reports %s', (_, faults) => {
      expect(faults).not.toHaveLength(0);
    });
  });

  describe('the seeded generator', () => {
    it('gives the same numbers for a seed, on every machine', () => {
      const random = seeded(4106);
      // Worked out from the `mulberry32` of `packages/tax`: 21 high bits of a draw, then all 32 of the next.
      expect(random.below(2 ** 53)).toBe(2951241959150753);
      expect(random.below(2 ** 53)).toBe(6352619774747718);
      expect(random.below(10)).toBe(7);
      expect(seeded(4107).below(2 ** 53)).not.toBe(seeded(4106).below(2 ** 53));
    });

    it('stays inside its limits and reaches them', () => {
      const random = seeded(1);
      const draws = Array.from({ length: 1000 }, () => random.between(3, 7));
      expect([...new Set(draws)].sort()).toEqual([3, 4, 5, 6, 7]);
      const lengths = Array.from({ length: 1000 }, () => String(random.size(12)).length);
      expect(new Set(lengths).size).toBe(12);
      expect(Math.max(...lengths)).toBe(12);
      const hits = Array.from({ length: 1000 }, () => random.chance(30)).filter(Boolean);
      expect(hits.length).toBeGreaterThan(200);
      expect(hits.length).toBeLessThan(400);
      expect([random.chance(0), random.chance(100)]).toEqual([false, true]);
    });

    it('shuffles a copy that keeps every member', () => {
      const list = Array.from({ length: 50 }, (_, i) => i);
      const other = seeded(1).shuffle(list);
      expect(other).not.toEqual(list);
      expect(other.toSorted((a, b) => a - b)).toEqual(list);
      expect(list[0]).toBe(0);
      expect(list).toContain(seeded(2).pick(list));
    });
  });
}

/**
 * Registers the tests of the case files of every function in `REFERENCE`, of the reference, the runner
 * and the generator. `files` holds the cases by function; a list that is missing or that no reference
 * checks is an error.
 */
export function registerCaseFiles(
  files: Readonly<Record<string, readonly Case[]>>,
  windowType: WindowType,
): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });
  it('every function with a reference has its case file, and the other way round', () => {
    expect(Object.keys(files).sort()).toEqual(Object.keys(REFERENCE).sort());
  });
  for (const [fn, check] of Object.entries(REFERENCE)) {
    registerFile({ fn, check, cases: files[fn] ?? [] });
  }
  registerToolTests();
}
