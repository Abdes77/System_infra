// The limits of pace (Q41.1302, Q41.1303): the text of the file against the spec's block, every
// case of this step, the refusals and the properties that hold for any input.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { seeded } from '../../../ads-signals/test/random.ts';
import {
  mayRun,
  mostAccount,
  mostDaily,
  PACE,
  type PaceInput,
  slowStartUntil,
  splitLimits,
} from '../../src/advertising/pace.ts';
import { cases, type PaceCase } from './policies/cases/cases.ts';

/** The code block of Q41.1302, shared word for word with TADA's spec (Q41.1411). */
const SPEC = `
/** Advertising: limits of pace. Never parameters of a rule set, a plan or a setting. */
export const PACE = Object.freeze({
  slowStartDays: 7,
  slowStartPerMille: 500,
  raiseGapHours: 48,
  raisePerMille: 200,
});
export interface PaceItem {
  id: string;
  /** Counts as running (Q41.1306). */
  active: boolean;
  dailyMinor: number;
  /** When a raise of this campaign was last sent; null: not in the last 48 hours. */
  lastRaiseAt: string | null;
}
export interface PaceInput {
  now: string;
  /** \`fullDaily\` of the account. */
  fullDailyMinor: number;
  /** When a campaign of ours first went active in this account; null: never. */
  firstActiveAt: string | null;
  /** Every campaign of ours in the account; what is in flight counts at the higher amount. */
  items: readonly PaceItem[];
  /** The sum of the daily budgets that ran in this account 48 hours ago (Q41.1306). */
  sumAgoMinor: number;
  /** Nothing of ours ran 48 hours ago (Q41.1306). */
  idle: boolean;
}
export function fullDaily(input: { platform: AdsPlatform; limitMinor: number; today: string }): number;
/** The instant the slow start ends; null when it is over. Never active: 7 days after \`now\`. */
export function slowStartUntil(input: PaceInput): string | null;
/** The highest sum of the daily budgets of all our campaigns the account may reach now. */
export function mostAccount(input: PaceInput): number;
/** The highest daily budget this campaign may get now; never below what it has. */
export function mostDaily(input: PaceInput, id: string): number;
/** May this campaign be active now with this budget? */
export function mayRun(input: PaceInput, item: { id: string; dailyMinor: number }): boolean;
/** Splits a budget over accounts, all in the budget's currency; Q41.1303. */
export function splitLimits(input: {
  totalMinor: number;
  accounts: readonly { id: string; share: number; floorMinor: number; lockedMinor: number | null }[];
}): Record<string, number> | null;
`;

/**
 * The exported declarations of a text in their order, each with the doc comment right above it and
 * without a function's body, and without white space, commas and semicolons.
 */
function declarations(text: string): { name: string; text: string }[] {
  const found: { name: string; text: string }[] = [];
  const head = /(\/\*\*(?:(?!\*\/)[\s\S])*\*\/\n)?^export (const|interface|function) (\w+)/gm;
  for (const match of text.matchAll(head)) {
    const [start, , kind, name = ''] = match;
    let depth = 0;
    let end = match.index + start.length;
    for (; end < text.length; end += 1) {
      const char = text[end] as string;
      if (kind === 'function' && depth === 0 && (char === '{' || char === ';')) break;
      if ('({['.includes(char)) depth += 1;
      if (')}]'.includes(char)) depth -= 1;
      if (kind === 'interface' && depth === 0 && char === '}') break;
      if (kind === 'const' && depth === 0 && char === ';') break;
    }
    const body = text.slice(match.index, kind === 'interface' ? end + 1 : end);
    found.push({ name, text: body.replace(/[\s,;]/g, '') });
  }
  return found;
}

const source = readFileSync(join(import.meta.dirname, '../../src/advertising/pace.ts'), 'utf8');

describe('the text of pace.ts', () => {
  it('holds every declaration of the spec but fullDaily, in order, and nothing else', () => {
    const spec = declarations(SPEC);
    expect(spec).toHaveLength(9);
    expect(declarations(source)).toEqual(spec.filter((each) => each.name !== 'fullDaily'));
    expect(source.match(/^export\b/gm)).toHaveLength(8);
    expect(source).not.toMatch(/^import\b|\bimport\(/m);
  });

  it('has frozen constants', () => {
    expect(Object.isFrozen(PACE)).toBe(true);
    expect(() => {
      (PACE as { raisePerMille: number }).raisePerMille = 500;
    }).toThrow(TypeError);
    expect(PACE.raisePerMille).toBe(200);
  });
});

function answer(one: PaceCase): unknown {
  switch (one.fn) {
    case 'slowStartUntil':
      return slowStartUntil(...one.args);
    case 'mostAccount':
      return mostAccount(...one.args);
    case 'mostDaily':
      return mostDaily(...one.args);
    case 'mayRun':
      return mayRun(...one.args);
    case 'splitLimits':
      return splitLimits(...one.args);
    default:
      throw new Error(`this step has no ${one.fn}`);
  }
}

describe('the cases of the pace', () => {
  const mine = cases('pace').filter((one) => one.step === 'TADPS04a');

  it('are there', () => {
    expect(mine.length).toBeGreaterThanOrEqual(62);
  });

  it.each(mine)('$id $title', (one) => {
    expect(answer(one)).toEqual(one.expect);
  });
});

const input: PaceInput = {
  now: '2026-12-10T12:00:00.000Z',
  fullDailyMinor: 3000,
  firstActiveAt: '2026-11-10T12:00:00.000Z',
  items: [{ id: 'a', active: true, dailyMinor: 1000, lastRaiseAt: null }],
  sumAgoMinor: 1000,
  idle: false,
};
const item = input.items[0] as PaceInput['items'][number];
const account = { id: 'a', share: 1, floorMinor: 0, lockedMinor: null };

describe('a wrong input', () => {
  const broken: [string, Partial<PaceInput>][] = [
    ['now', { now: '2026-02-30T12:00:00.000Z' }],
    ['now', { now: '2026-12-10T12:00:00+01:00' }],
    ['now', { now: '2026-12-10' }],
    ['firstActiveAt', { firstActiveAt: 'yesterday' }],
    ['fullDailyMinor', { fullDailyMinor: -7 }],
    ['sumAgoMinor', { sumAgoMinor: 7.5 }],
    ['dailyMinor', { items: [{ ...item, dailyMinor: -7 }] }],
    ['lastRaiseAt', { items: [{ ...item, lastRaiseAt: '2026-13-01T00:00:00Z' }] }],
    ['id', { items: [item, item] }],
  ];

  it.each(broken)('names %s and never the value', (member, change) => {
    const bad = { ...input, ...change };
    const calls = [
      () => slowStartUntil(bad),
      () => mostAccount(bad),
      () => mostDaily(bad, 'a'),
      () => mayRun(bad, { id: 'a', dailyMinor: 1 }),
    ];
    for (const call of calls) {
      expect(call).toThrow(RangeError);
      expect(call).toThrow(new RegExp(`^pace: wrong ${member}$`));
    }
  });

  it('refuses an unknown id and a wrong budget asked for', () => {
    expect(() => mostDaily(input, 'b')).toThrow(/^pace: wrong id$/);
    expect(() => mayRun(input, { id: 'a', dailyMinor: 1.5 })).toThrow(/^pace: wrong dailyMinor$/);
  });

  it('counts a campaign that is still to be created as a new start', () => {
    expect(mayRun(input, { id: 'new', dailyMinor: 200 })).toBe(true);
    expect(mayRun(input, { id: 'new', dailyMinor: 201 })).toBe(false);
  });

  it.each([
    ['totalMinor', { totalMinor: -1, accounts: [account] }],
    ['share', { totalMinor: 1, accounts: [{ ...account, share: -1 }] }],
    ['share', { totalMinor: 1, accounts: [{ ...account, share: Number.NaN }] }],
    ['floorMinor', { totalMinor: 1, accounts: [{ ...account, floorMinor: 0.5 }] }],
    ['lockedMinor', { totalMinor: 1, accounts: [{ ...account, lockedMinor: -1 }] }],
    ['id', { totalMinor: 1, accounts: [account, account] }],
  ])('of a split names %s', (member, bad) => {
    expect(() => splitLimits(bad)).toThrow(RangeError);
    expect(() => splitLimits(bad)).toThrow(new RegExp(`^pace: wrong ${member}$`));
  });
});

describe('what no case names', () => {
  it('lets a running campaign run with less than it has, also above the pace', () => {
    // The account may reach 500 x 1.2 = 600 and a alone has 1,000.
    const above = { ...input, sumAgoMinor: 500 };
    expect(mayRun(above, { id: 'a', dailyMinor: 999 })).toBe(true);
    expect(mayRun(above, { id: 'a', dailyMinor: 1001 })).toBe(false);
  });

  it('answers a safe whole number when 1.2 times the sum passes 2^53', () => {
    const large = { ...input, sumAgoMinor: Number.MAX_SAFE_INTEGER };
    expect(mostAccount(large)).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe('a split of extreme numbers', () => {
  it('reads decimal shares as written, so equal remainders are a tie', () => {
    const accounts = [
      { ...account, id: 'b', share: 0.3 },
      { ...account, id: 'a', share: 0.1 },
    ];
    expect(splitLimits({ totalMinor: 2, accounts })).toEqual({ a: 1, b: 1 });
  });

  it('loses no unit near 2^53 and takes very small and very large shares', () => {
    const totalMinor = Number.MAX_SAFE_INTEGER;
    const accounts = [
      { ...account, share: 1e21 },
      { ...account, id: 'b', share: 1e21 },
      { ...account, id: 'c', share: 1e-7 },
    ];
    expect(splitLimits({ totalMinor, accounts })).toEqual({
      a: 4503599627370496,
      b: 4503599627370495,
      c: 0,
    });
  });

  it('leaves the rest unused when every share is 0', () => {
    const accounts = [
      { ...account, share: 0, floorMinor: 100 },
      { ...account, id: 'b', share: 0 },
    ];
    expect(splitLimits({ totalMinor: 1000, accounts })).toEqual({ a: 100, b: 0 });
    expect(splitLimits({ totalMinor: 1000, accounts: [] })).toEqual({});
  });
});

/** A random account: some campaigns run, some do not, some were raised lately. */
function generated(seed: number): PaceInput {
  const random = seeded(seed);
  const now = Date.parse('2026-12-10T12:00:00.000Z');
  const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  return {
    now: ago(0),
    fullDailyMinor: random.size(15),
    firstActiveAt: random.chance(10) ? null : ago(random.between(0, 400)),
    items: Array.from({ length: random.between(1, 8) }, (_, index) => ({
      id: `c${index}`,
      active: random.chance(60),
      dailyMinor: random.chance(10) ? 0 : random.size(14),
      lastRaiseAt: random.chance(30) ? ago(random.between(0, 90)) : null,
    })),
    sumAgoMinor: random.chance(10) ? 0 : random.size(15),
    idle: random.chance(30),
  };
}

const running = (items: PaceInput['items']) =>
  items.reduce((sum, each) => sum + (each.active ? each.dailyMinor : 0), 0);

describe('for any account', () => {
  it('raising one after another never passes the higher of mostAccount and the present sum', () => {
    let raised = 0;
    for (let seed = 1; seed <= 3000; seed += 1) {
      const start = generated(seed);
      const bound = Math.max(mostAccount(start), running(start.items));
      let current = start;
      for (const { id, dailyMinor } of seeded(seed + 1).shuffle(start.items)) {
        const most = mostDaily(current, id);
        expect(most).toBeGreaterThanOrEqual(dailyMinor);
        if (most > dailyMinor) raised += 1;
        current = {
          ...current,
          items: current.items.map((each) =>
            each.id === id ? { ...each, dailyMinor: most } : each,
          ),
        };
        expect(running(current.items)).toBeLessThanOrEqual(bound);
      }
    }
    expect(raised).toBeGreaterThan(1000);
  });

  it('the order of the items changes nothing', () => {
    for (let seed = 1; seed <= 1000; seed += 1) {
      const one = generated(seed);
      const other = { ...one, items: seeded(seed + 1).shuffle(one.items) };
      expect(mostAccount(other)).toBe(mostAccount(one));
      for (const { id, dailyMinor } of one.items) {
        expect(mostDaily(other, id)).toBe(mostDaily(one, id));
        const asked = { id, dailyMinor: dailyMinor + 1 };
        expect(mayRun(other, asked)).toBe(mayRun(one, asked));
      }
    }
  });
});
