// @vitest-environment node
// `managed.hardLimit` says that a platform can stop spending by itself. It is a second net and never a
// reason to look less closely (Q41.103, design 4.8): with any other value at any platform the guard, the
// watchdog, the worst case, the budgets and the funded days give the same bytes. `src` has no switch for it, so the module is replaced.
// It is loaded once for all values, with a table that counts every look at one: nothing may look, not even while it is
// loaded, so no module can have kept a value of before.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fundedUntil, largestBudget, largestDaily, largestMovableDaily } from '../src/budget.ts';
import { type Capability, CAPABILITIES as REAL } from '../src/capabilities.ts';
import { worstCase } from '../src/funds.ts';
import { guardChanges } from '../src/guard.ts';
import type { AdsPlatform } from '../src/index.ts';
import { watchSpend } from '../src/watch.ts';
import { guardCases, watchCases } from './run/guard.ts';
import { spendCases } from './run/spend.ts';

type Table = Record<AdsPlatform, Capability>;
type HardLimit = Capability['managed']['hardLimit'];

const VALUES: HardLimit[] = ['cap', 'balance', null];
const PLATFORMS = Object.keys(REAL) as AdsPlatform[];

interface Asked {
  guardChanges: typeof guardChanges;
  watchSpend: typeof watchSpend;
  worstCase: typeof worstCase;
  largestDaily: typeof largestDaily;
  largestMovableDaily: typeof largestMovableDaily;
  largestBudget: typeof largestBudget;
  fundedUntil: typeof fundedUntil;
}

/** A new campaign at each platform, and whether its end day will be moved. */
const NEW = PLATFORMS.flatMap((platform) =>
  ['2027-01-01', '2027-01-28', '2027-02-15'].map((startDay) => ({
    platform,
    limitMinor: 60_000,
    spentThisMonthMinor: 5000,
    startDay,
    moveBy: 3,
  })),
);
/** Every third case of the guard with a campaign in it; an answer takes some twenty of the guard. */
const RUNNING = guardCases
  .filter((_, n) => n % 3 === 0)
  .flatMap(({ input }) => {
    const [account] = input.accounts.filter(({ items }) => items.length > 0);
    return account ? [{ input, accountId: account.id, objectId: account.items[0]?.id ?? '' }] : [];
  });

type Budgets = Omit<Asked, 'guardChanges' | 'watchSpend' | 'worstCase'>;
const budgetAnswersOf = (asked: Budgets): string[] => [
  ...NEW.map((input) => `${asked.largestDaily(input)} ${asked.largestMovableDaily(input)}`),
  ...RUNNING.map(({ input, accountId, objectId }) => {
    const budget = asked.largestBudget(input, accountId, objectId);
    const movable = asked.largestBudget(input, accountId, objectId, '2027-02-01');
    return `${budget} ${movable} ${asked.fundedUntil(input)}`;
  }),
];

const answersOf = ({ guardChanges, watchSpend, worstCase, ...budgets }: Asked): string[] => [
  ...guardCases.map(({ input }) => JSON.stringify(guardChanges(input))),
  ...watchCases.map(({ input }) => JSON.stringify(watchSpend(input))),
  ...spendCases.map(({ input }) => JSON.stringify(worstCase(input))),
  ...budgetAnswersOf(budgets),
];
const expected = answersOf({
  guardChanges,
  watchSpend,
  worstCase,
  largestDaily,
  largestMovableDaily,
  largestBudget,
  fundedUntil,
});
const budgetsExpected = expected.slice(guardCases.length + watchCases.length + spendCases.length);

/** What is asked, loaded anew with every module under it and another table of capabilities. */
async function withTable(CAPABILITIES: Table): Promise<Asked> {
  vi.resetModules();
  vi.doMock('../src/capabilities.ts', () => ({ CAPABILITIES }));
  const { guardChanges } = await import('../src/guard.ts');
  const { watchSpend } = await import('../src/watch.ts');
  const { worstCase } = await import('../src/funds.ts');
  const budgets = await import('../src/budget.ts');
  expect((await import('../src/capabilities.ts')).CAPABILITIES).toBe(CAPABILITIES);
  const { largestDaily, largestMovableDaily, largestBudget, fundedUntil } = budgets;
  return {
    guardChanges,
    watchSpend,
    worstCase,
    largestDaily,
    largestMovableDaily,
    largestBudget,
    fundedUntil,
  };
}

afterEach(() => {
  vi.doUnmock('../src/capabilities.ts');
  vi.resetModules();
});

/** The value that stands in the watched table in place of the real one, and how often any of them was looked at. */
let instead: { platform: AdsPlatform; hardLimit: HardLimit } | null = null;
let looks = 0;

const WATCHED = Object.fromEntries(
  PLATFORMS.map((platform) => {
    const { managed, ...rest } = REAL[platform];
    const watched = {
      ...managed,
      get hardLimit() {
        looks += 1;
        return instead?.platform === platform ? instead.hardLimit : managed.hardLimit;
      },
    };
    return [platform, { ...rest, managed: watched }];
  }),
) as Table;

describe('managed.hardLimit', () => {
  let loaded: Asked;
  beforeAll(async () => {
    loaded = await withTable(WATCHED);
    expect(looks).toBe(0);
  });

  const others = PLATFORMS.flatMap((platform) =>
    VALUES.filter((value) => value !== REAL[platform].managed.hardLimit).map(
      (value) => [platform, value] as const,
    ),
  );

  it('has two other values at each platform', () => {
    expect(others).toHaveLength(12);
  });

  it.each(others)('of %s as %s changes no answer', (platform, hardLimit) => {
    instead = { platform, hardLimit };
    looks = 0;
    expect(answersOf(loaded)).toStrictEqual(expected);
    expect(looks).toBe(0);
    // the table has the other value, and a look at it is seen
    expect(WATCHED[platform]).toEqual({
      ...REAL[platform],
      managed: { ...REAL[platform].managed, hardLimit },
    });
    expect(looks).toBeGreaterThan(0);
  });

  it('stands in a table that is read: a higher day factor in it changes answers', async () => {
    const higher = PLATFORMS.map((platform) => {
      const { spend, ...rest } = REAL[platform];
      return [platform, { ...rest, spend: { ...spend, dayPerMille: spend.dayPerMille + 100 } }];
    });
    const other = await withTable(Object.fromEntries(higher) as Table);
    const changed = answersOf(other).filter((answer, i) => answer !== expected[i]);
    expect(changed.length).toBeGreaterThan(100);
    const own = budgetAnswersOf(other).filter((answer, i) => answer !== budgetsExpected[i]);
    expect(own.length).toBeGreaterThan(20);
  });
});
