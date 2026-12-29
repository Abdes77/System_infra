// @vitest-environment node
// The total of a calendar month while the accounts stand in two of them (Q41.114, Q41.118, Q41.119):
// the guard against `reference/total.ts`, and what a month end does not change (Q41.118, Q41.123): whatever raises
// nothing is allowed, and the watchdog says what it said before unless two clocks are more than 24 hours apart.
// And stories over the end of a month, told with the sums as they are and with those of before (`toldTwice`): no
// calendar month ends over the total by what the guard allowed (Q41.114; `story-guard.ts`), nor by what the
// watchdog let run (Q41.123; `story-watch.ts`).
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, dayStart, localDayAt } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type {
  GuardAccount,
  GuardInput,
  GuardItem,
  GuardReason,
  GuardVerdict,
} from '../src/guard.ts';
import { deepFreeze, shuffled } from './guard-inputs.ts';
import {
  applied,
  costsWith,
  FAR_ZONES,
  now as is,
  monthEndInput,
  NEAR_ZONES,
  old,
  openLedger,
  toldTwice,
  watchBefore,
  weigh,
  worstCase,
} from './month-inputs.ts';
import { referenceTotals, totalsOf } from './reference/total.ts';
import { watchCases } from './run/guard.ts';
import { expectEqual, expectSame, expectStrictEqual } from './same.ts';
import { guardStory, isSameGuard } from './story-guard.ts';
import { isSameWatch, watchStory } from './story-watch.ts';

const { guardChanges } = is;
const seeds = fc.integer({ min: 1, max: 1 << 30 });

/** Reasons of the rules before rule 6; with them no money was looked at. */
const EARLIER: ReadonlySet<GuardReason> = new Set([
  'stopped',
  'not_ours',
  'edit_rate',
  'not_lowering',
]);

/** What an item alone can still cost this month, beyond what was read on settled days; null: unknown. */
function openThisMonth(input: GuardInput, account: GuardAccount, item: GuardItem): number | null {
  const now = Date.parse(input.now);
  const spend = account.spend.filter((row) => row.itemId === item.id);
  // a connected one, because only the range up to the end day needs an end day
  const alone = { ...account, origin: 'connected' as const, items: [item], spend };
  const cost = worstCase({ ...input, accounts: [alone], inFlight: [] })[account.id];
  if (!cost) return null;
  const wait = CAPABILITIES[account.platform].spend.settleHours * 3_600_000;
  const month = localDayAt(now, account.timeZone).slice(0, 7);
  const settled = spend.filter(
    ({ day }) => day.startsWith(month) && dayStart(addDays(day, 1), account.timeZone) + wait <= now,
  );
  return cost.minor - settled.reduce((sum, { minor }) => sum + minor, 0);
}

/** With the change counted, applied or not, its item can cost something this month (Q41.118). */
function canCost(input: GuardInput): boolean {
  const [change] = input.changes as [GuardInput['changes'][0]];
  return [input, ...applied(input, change)].some(({ accounts }) => {
    const account = accounts.find(({ id }) => id === change.accountId) as GuardAccount;
    const { action } = change;
    const item = account.items.find((one) => 'objectId' in action && one.id === action.objectId);
    const open = item && openThisMonth(input, account, item);
    return open === null || (open !== undefined && open > 0);
  });
}

describe('guardChanges at a month end', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'has the totals and the caps of the reference: 260 inputs, seed %i',
    async (seed) => {
      const seen = { held: 0, free: 0, known: 0, later: 0, total: 0, next: 0, one: 0, calm: 0 };
      await fc.assert(
        fc.property(
          monthEndInput(seed % 2 === 0 ? FAR_ZONES : NEAR_ZONES),
          seeds,
          (input, order) => {
            const [change] = input.changes as [GuardInput['changes'][0]];
            const { accountId } = change;
            const [verdict] = guardChanges(deepFreeze(input)) as [GuardVerdict];
            const { reasons, worstCase: figures } = verdict;

            const costs = costsWith(input, change);
            const reference = referenceTotals(input, costs);
            const { month, next } = totalsOf(reference, accountId);
            const months = new Set(reference.monthOf.values());
            const isOne = months.size === 1;
            const isOlder = !isOne && reference.monthOf.get(accountId) === [...months].sort()[0];
            // both totals, and no figures where one is not known
            if (figures === null) {
              expectSame(costs[accountId] === null || month === null || next === null, true);
            } else {
              expectEqual([figures.totalMinor, figures.totalNextMinor], [month, next]);
            }
            if (isOne) {
              seen.one += 1;
              expectStrictEqual(old.guardChanges(input), [verdict]);
            } else expectStrictEqual(guardChanges(shuffled(input, order)), [verdict]);

            const { isRaising } = weigh(openLedger(input), change);
            const isOurs = !reasons.includes('not_ours');
            if (!isRaising && isOurs) {
              expectEqual([verdict.verdict, reasons], ['allowed', []]);
              if (isOlder) seen.calm += 1;
            }
            if (!isRaising || reasons.some((reason) => EARLIER.has(reason))) return;
            const limit = input.total.limitMinor;
            const isOver = (minor: number | null) =>
              minor !== null && limit !== null && minor > limit;
            const isLeft = isOlder && reference.isLeft;
            const isHeld = isLeft && limit !== null && canCost(input);
            const caps = reasons.filter((one) => one === 'total_cap' || one === 'next_total_cap');
            const want: GuardReason[] = [];
            if (isHeld || isOver(month)) want.push('total_cap');
            if (isOver(next)) want.push('next_total_cap');
            expectEqual(caps, want);
            if (isHeld) seen.held += 1;
            else if (isLeft && limit !== null) seen.free += 1;
            else if (isOlder) seen.known += 1;
            else if (!isOne) seen.later += 1;
            if (isOver(month)) seen.total += 1;
            if (isOver(next)) seen.next += 1;
          },
        ),
        { numRuns: 260, seed },
      );
      expect(Object.entries(seen).filter(([, n]) => n < 2)).toEqual([]);
    },
  );
});

describe('the month after the later one', () => {
  // 31 January, 23:00 UTC: Amsterdam is in February, where a person's campaign costs 28 x 400 = 11,200, and
  // 31 x 400 = 12,400 in March; the other account is in January still, and its campaign ends on 10 February
  const at = '2027-01-31T23:00:00Z';
  const account = (id: string, change: Partial<GuardAccount>, one: Partial<GuardItem>) => ({
    id,
    platform: 'microsoft' as const,
    origin: 'connected' as const,
    currency: 'USD',
    timeZone: 'UTC',
    mode: 'automatic' as const,
    stopped: false,
    limitMinor: 1_000_000,
    figuresReadAt: at,
    from: '2027-01-01',
    spend: [],
    spentBeforeMinor: 0,
    items: [
      {
        id: `${id}-c`,
        ours: true,
        status: 'paused' as const,
        dailyMinor: 200,
        lifetimeLeftMinor: null,
        endDay: '2027-02-10',
        days: [],
        since: null,
        edits: [],
        ...one,
      },
    ],
    ...change,
  });
  const inputOf = (limitMinor: number): GuardInput => {
    return {
      now: at,
      stopped: false,
      total: { limitMinor, currency: 'USD', rates: {} },
      funds: null,
      accounts: [
        account('utc', {}, {}),
        account(
          'ams',
          { timeZone: 'Europe/Amsterdam', from: '2027-02-01', spentBeforeMinor: 5000 },
          { ours: false, status: 'active', dailyMinor: 400, endDay: null },
        ),
      ],
      inFlight: [],
      changes: [
        {
          key: 'k',
          accountId: 'utc',
          platform: 'microsoft',
          action: { kind: 'set_budget', objectId: 'utc-c', fromMinor: 200, toMinor: 300 },
          basis: { kind: 'runner', day: '2027-01-31' },
          reason: { code: 'test', figures: {} },
        },
      ],
      approved: [],
    };
  };
  const ask = (limitMinor: number) => is.guardChanges(inputOf(limitMinor));

  it('is judged too for an account that is in the older one: no later month is dearer (Q41.119)', () => {
    // 11,200 in February would fit
    expect(ask(12_399)).toMatchObject([{ verdict: 'refused', reasons: ['next_total_cap'] }]);
    expect(ask(12_400)).toMatchObject([{ verdict: 'allowed', reasons: [] }]);
  });

  it('has no figures when only one of the two totals after the older month is known', () => {
    // Amsterdam ran on 1 February alone, in euros without a rate: February is not known, March costs nothing
    const { accounts, ...input } = inputOf(1_000_000);
    const [utc, ams] = accounts as [GuardAccount, GuardAccount];
    const days = [{ day: '2027-02-01', maxMinor: 400 }];
    const items = ams.items.map((one) => ({ ...one, ours: true, status: 'paused' as const, days }));
    const other = { ...ams, currency: 'EUR', spentBeforeMinor: 0, items };
    const ran = (currency: string) =>
      is.guardChanges({ ...input, accounts: [utc, { ...other, currency }] });
    expect(ran('USD')).toMatchObject([{ verdict: 'allowed', worstCase: { totalMinor: 0 } }]);
    expect(ran('EUR')).toMatchObject([
      { verdict: 'refused', reasons: ['no_rate'], worstCase: null },
    ]);
  });
});

describe('what raises nothing at a month end', () => {
  it.each([21, 22, 23])('is allowed, with every basis: 200 inputs, seed %i', async (seed) => {
    let without = 0;
    await fc.assert(
      fc.property(monthEndInput([...NEAR_ZONES, ...FAR_ZONES]), (input) => {
        const [first] = input.changes as [GuardInput['changes'][0]];
        const changes = input.accounts.flatMap(({ id, platform, items }) =>
          items.flatMap(({ id: objectId, ours }) => {
            if (!ours) return [];
            const pause = {
              kind: 'set_status',
              objectId,
              planKey: null,
              status: 'paused',
            } as const;
            const one = {
              ...first,
              key: `${id} ${objectId}`,
              accountId: id,
              platform,
              action: pause,
            };
            const basis = { kind: 'safety', cause: 'total', at: input.now } as const;
            return [one, { ...one, action: { ...pause, status: 'removed' as const }, basis }];
          }),
        );
        for (const { verdict, reasons, worstCase: figures } of is.guardChanges({
          ...input,
          changes,
        })) {
          const isAllowed = verdict === 'allowed' && Array.isArray(reasons) && reasons.length === 0;
          if (!isAllowed) expect([verdict, reasons]).toEqual(['allowed', []]);
          if (figures === null) without += 1;
        }
      }),
      { numRuns: 200, seed },
    );
    expect(without).toBeGreaterThan(40);
  });
});

describe('watchSpend at a month end', () => {
  it.each([31, 32, 33, 34])(
    'up to 24 hours apart is as before; further apart never milder: 200 inputs, seed %i',
    async (seed) => {
      const seen = { paused: 0, near: 0, ok: 0, stricter: 0 };
      const RANK = { ok: 0, near: 1, pause: 2 };
      await fc.assert(
        fc.property(
          monthEndInput(NEAR_ZONES, false),
          monthEndInput(FAR_ZONES, false),
          fc.constantFrom(-1, 0, 0, 1000, 5000, 200_000),
          (near, far, above) => {
            const at = (input: GuardInput, before: typeof old.watchSpend) => {
              // near what counts for the total in the code before: known and what could come in 15 minutes
              const loose = { ...input, total: { ...input.total, limitMinor: 1_000_000_000 } };
              const rate = Number(input.total.rates.EUR ?? 1);
              const counted = before(loose).map((verdict, n) => {
                const isEuro = input.accounts[n]?.currency === 'EUR';
                return Math.ceil(
                  (verdict.knownMinor + verdict.couldComeMinor) * (isEuro ? rate : 1),
                );
              });
              const limitMinor = Math.max(0, counted.reduce((a, b) => a + b, 0) + above);
              return { ...input, total: { ...input.total, limitMinor } };
            };
            const close = at(near, old.watchSpend);
            const verdicts = is.watchSpend(close);
            expectStrictEqual(verdicts, old.watchSpend(close));
            for (const { verdict } of verdicts) {
              if (verdict === 'pause') seen.paused += 1;
              else seen[verdict] += 1;
            }
            const apart = at(far, watchBefore);
            const [later, was] = [is.watchSpend(apart), watchBefore(apart)];
            for (const [n, { verdict }] of later.entries()) {
              const before = was[n]?.verdict ?? 'pause';
              const isMilder = !(RANK[verdict] >= RANK[before]);
              if (isMilder) expect(RANK[verdict]).toBeGreaterThanOrEqual(RANK[before]);
              if (verdict !== before) seen.stricter += 1;
            }
          },
        ),
        { numRuns: 200, seed },
      );
      expect(Math.min(...Object.values(seen))).toBeGreaterThan(0);
    },
  );

  it('gives the fixed cases of Amsterdam and New York the answers it gave before', () => {
    const cases = watchCases.filter(({ tags }) => tags.includes('two-months-near'));
    expect(cases.length).toBeGreaterThan(2);
    for (const { input, expected } of cases) expect(old.watchSpend(input)).toStrictEqual(expected);
  });
});

describe('stories over a month end', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'no month ends over the total; by the sum of two months some do: 30 stories, part %i',
    (part) => {
      const seeds = Array.from({ length: 30 }, (_, n) => 30 * part + n + 1);
      const told = seeds.map((seed) =>
        toldTwice(is.guardChanges, old.guardChanges, isSameGuard, (guard) => ({
          seed,
          ...guardStory(seed, guard),
        })),
      );
      const now = told.map((one) => one.now);
      const sum = (key: 'held' | 'raised') => now.reduce((all, one) => all + one[key], 0);
      expect(now.filter(({ isOver }) => isOver).map(({ seed }) => seed)).toEqual([]);
      expect(sum('held')).toBeGreaterThan(60);
      expect(sum('raised')).toBeGreaterThan(60);
      const before = told.map((one) => one.old);
      expect(before.filter(({ isOver }) => isOver).length).toBeGreaterThan(0);
      expect(before.every(({ held }) => held === 0)).toBe(true);
    },
  );
});

describe('stories with Kiritimati and Pago Pago', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'January never ends over the total; without the days to its end it does: 21 stories, part %i',
    (part) => {
      const seeds = Array.from({ length: 21 }, (_, n) => 21 * part + n + 1);
      const told = seeds.map((seed) =>
        toldTwice(
          is.watchSpend,
          watchBefore,
          isSameWatch,
          (watch) => ({ seed, ...watchStory(seed, watch) }),
          true,
        ),
      );
      const now = told.map((one) => one.now);
      expect(now.filter(({ isOver }) => isOver).map(({ seed }) => seed)).toEqual([]);
      const before = told.map((one) => one.old);
      expect(now.filter(({ paused }) => paused).length).toBeGreaterThan(4);
      expect(now.some(({ paused }) => !paused)).toBe(true);
      expect(before.filter(({ isOver }) => isOver).length).toBeGreaterThan(0);
    },
  );
});
