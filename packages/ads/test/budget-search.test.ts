// @vitest-environment node
// `largestBudget` (Q41.124): the answers are those of trying every budget with `guardChanges`, also where a budget
// that fits is higher than one that does not, at a month end with the accounts in two months, and with an end day
// that is moved after it. And a change may be up to 60 minutes on its way to the platform, counted from its verdict
// (Q41.110, decision 30): the budgets and the funded day agree with the guard in the last two hours of a day (Q41.124,
// Q41.125). What the platform spends meanwhile is in `raise.test.ts`.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fundedUntil, largestBudget } from '../src/budget.ts';
import { addDays, localDayAt } from '../src/calendar.ts';
import type { GuardAccount, GuardInput, GuardItem } from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import type { AdsPlatform } from '../src/model.ts';
import {
  afterChange,
  answerTo,
  budgetChange,
  endDayChange,
  everyBudget,
  fromOf,
  jumpState,
  MONEY,
  moneyAgainst,
  type StateInput,
  smallState,
} from './budget-inputs.ts';
import { broken, changeOf, createOf, deepFreeze, guardInput } from './guard-inputs.ts';
import { iso, rowsOf } from './spend-items.ts';

const todayOf = (input: StateInput): string => {
  const { timeZone } = input.accounts[0] as GuardAccount;
  return localDayAt(Date.parse(input.now), timeZone);
};

/** Compares with every budget. `isPassedOver`: a budget that does not fit is lower than the answer. */
function isLargest(input: StateInput, endDay?: string): { most: number; isPassedOver: boolean } {
  const every = everyBudget(input, 'a', endDay);
  const wanted = Math.max(0, every.lastIndexOf(true));
  const most = largestBudget(input, 'a', 'c', endDay);
  expect(most).toBe(wanted);
  return { most, isPassedOver: every.slice(0, wanted).includes(false) };
}

describe('largestBudget is the largest that the guard finds no cap and not `funds` for', () => {
  it.each([1, 2, 3, 4])('in small states with changes in flight (%i)', async (seed) => {
    await fc.assert(
      fc.property(smallState(), (input) => {
        isLargest(input);
      }),
      { numRuns: 80, seed },
    );
  });

  it.each([1, 2])('at a month end with accounts in two months (%i)', async (seed) => {
    let held = 0;
    await fc.assert(
      fc.property(smallState(true), (input) => {
        const { most } = isLargest(input);
        const { reasons, worstCase } = answerTo(input, budgetChange(input, 'a', most + 1));
        if (worstCase === null && reasons.includes('total_cap')) {
          held += 1;
          // no higher one than the present budget, whatever the limits
          const present = input.accounts[0]?.items[0]?.dailyMinor as number;
          expect(most).toBeLessThanOrEqual(present);
        }
      }),
      { numRuns: 80, seed },
    );
    expect(held).toBeGreaterThan(10);
  });

  it.each([1, 2])('where the budget equal to `previousMaxMinor` costs more (%i)', async (seed) => {
    let passedOver = 0;
    await fc.assert(
      fc.property(jumpState(), (input) => {
        const { most, isPassedOver } = isLargest(input);
        if (isPassedOver) passedOver += 1;
        // nothing else stands against it there
        expect(answerTo(input, budgetChange(input, 'a', most)).verdict).toBe('allowed');
      }),
      { numRuns: 60, seed },
    );
    expect(passedOver).toBeGreaterThan(20);
  });
});

/** The first item had another budget, up to 9, until some minutes ago. */
const changedToday = fc
  .tuple(smallState(), fc.integer({ min: 1, max: 9 }), fc.constantFrom(5, 45, 300))
  .map(([input, before, ago]): StateInput => {
    const [account, ...others] = input.accounts as [GuardAccount, ...GuardAccount[]];
    const [item, ...rest] = account.items as [GuardItem, ...GuardItem[]];
    const { platform, timeZone } = account;
    const sentAt = new Date(Date.parse(input.now) - ago * 60_000).toISOString();
    const budget = { kind: 'set_budget', objectId: 'c', fromMinor: before } as const;
    const changed = itemAfter(
      { ...item, dailyMinor: before },
      { ...budget, toMinor: item.dailyMinor as number },
      { sentAt, confirmedAt: sentAt, platform, timeZone },
    );
    return { ...input, accounts: [{ ...account, items: [changed, ...rest] }, ...others] };
  });

describe('largestBudget after a change on the same day', () => {
  it.each([1, 2, 3])('up and down, and the budget it has sent again (%i)', async (seed) => {
    let [up, down] = [0, 0];
    await fc.assert(
      fc.property(changedToday, (input) => {
        isLargest(input);
        const [account] = input.accounts as [GuardAccount];
        const { since, dailyMinor } = account.items[0] as GuardItem;
        if ((since?.previousMaxMinor ?? 0) > (dailyMinor as number)) down += 1;
        else up += 1;
      }),
      { numRuns: 80, seed },
    );
    expect(Math.min(up, down)).toBeGreaterThan(10);
  });
});

describe('largestBudget with an end day', () => {
  it('that it has already: at Google this counts as a move that may start anew or not', async () => {
    await fc.assert(
      fc.property(changedToday, (input) => {
        const [account] = input.accounts as [GuardAccount];
        const { endDay, lifetimeLeftMinor } = account.items[0] as GuardItem;
        if (endDay !== null && lifetimeLeftMinor === null) isLargest(input, endDay);
      }),
      { numRuns: 80, seed: 9 },
    );
  });

  /** The move fits after the budget, and no higher budget leaves room for it. */
  function check(input: StateInput, ahead: number): void {
    const endDay = addDays(todayOf(input), ahead);
    const every = everyBudget(input, 'a', endDay);
    const most = largestBudget(input, 'a', 'c', endDay);
    const wanted = Math.max(0, every.lastIndexOf(true));
    // the move can raise nothing with a higher daily budget only; then the lower one. These states have it with a
    // lifetime budget; without one it needs a change in the last minutes of a day (2 of some 88,000 states)
    if (input.accounts[0]?.items[0]?.lifetimeLeftMinor === null) expect(most).toBe(wanted);
    else expect(most).toBeLessThanOrEqual(wanted);
    if (!every.includes(true)) return;
    const change = budgetChange(input, 'a', most);
    expect(moneyAgainst(input, change)).toStrictEqual([]);
    for (const way of [0, 60]) {
      const after = afterChange(input, change, way);
      expect(moneyAgainst(after, endDayChange(after, 'a', endDay))).toStrictEqual([]);
    }
  }
  const ahead = fc.integer({ min: 0, max: 35 });

  it.each([1, 2])('both changes fit on one day, and with no higher budget (%i)', async (seed) => {
    const states = fc.oneof(smallState(), smallState(true), jumpState());
    await fc.assert(fc.property(states, ahead, check), { numRuns: 100, seed });
  });
});

// ---------- by hand ----------

/** E3 of Q41.115: 1,000 a day at Google, 2,000 a day read up to 8 January, and it is the 10th. */
function e3(limitMinor: number, changed: Partial<GuardItem> = {}): StateInput {
  const now = '2027-01-10T12:00:00Z';
  const item: GuardItem = {
    id: 'c',
    ours: true,
    status: 'active',
    dailyMinor: 1000,
    lifetimeLeftMinor: null,
    endDay: '2027-02-05',
    days: rowsOf('2027-01-01', '2027-01-10', 1000),
    since: null,
    edits: [],
    ...changed,
  };
  const account: GuardAccount = {
    id: 'a',
    platform: 'google',
    origin: 'managed',
    currency: 'EUR',
    timeZone: 'UTC',
    mode: 'automatic',
    stopped: false,
    limitMinor,
    figuresReadAt: now,
    from: fromOf('google', '2027-01-10'),
    spend: rowsOf('2027-01-01', '2027-01-08', 2000).map(({ day, maxMinor }) => ({
      itemId: 'c',
      day,
      minor: maxMinor,
    })),
    spentBeforeMinor: 0,
    items: [item],
  };
  return {
    now,
    stopped: false,
    total: { limitMinor: 1_000_000, currency: 'EUR', rates: {} },
    funds: { receivedMinor: 1_000_000, currency: 'EUR' },
    accounts: [account],
    inFlight: [],
  };
}

const inAccount = (input: StateInput, changed: Partial<GuardAccount>): StateInput => ({
  ...input,
  accounts: input.accounts.map((account) => ({ ...account, ...changed })),
});

describe('largestBudget by hand', () => {
  it('case E4: a cut starts the month anew, so only a deeper one fits', () => {
    // 16,000 read, 2,000 for the 9th, 2,000 for the 10th and 22 days of the new budget
    expect(largestBudget(e3(40_000), 'a', 'c')).toBe(909);
    expect(largestBudget(e3(30_400), 'a', 'c')).toBe(472);
    // over the limit as it is: 30,400 can come, and 18,000 + 2,000 + 22 x 472 = 30,384 raises nothing
    expect(largestBudget(e3(20_000), 'a', 'c')).toBe(472);
    // the budget it has, sent again: 16,000 + 2,000 + 22 x 2,000; a change to 1,001 only 18,000 + 2 x 1,001 for
    // the 10th, which may be spent by the raise, + 22 x 1,001 = 42,024
    expect(largestBudget(e3(42_024), 'a', 'c')).toBe(1001);
    expect(largestBudget(e3(42_023), 'a', 'c')).toBe(999);
  });

  it('finds the higher ones that fit where the budget it has, sent again, does not', () => {
    // 2,000 cut to 1,000 today: 16,000 read, 4,000 for the 9th, 2 x 2,000 for the 10th and 22 days of the new
    // budget, 24,000 + 22 x 1,500 = 57,000. The 1,000 sent again: 24,000 + 21 x 2,000 by the day rule = 66,000
    const cut = {
      days: rowsOf('2027-01-01', '2027-01-10', 2000),
      since: { day: '2027-01-10', previousMaxMinor: 2000 },
    };
    expect(largestBudget(e3(57_000, cut), 'a', 'c')).toBe(1500);
    expect(largestBudget(e3(56_999, cut), 'a', 'c')).toBe(1499);
    const again = answerTo(e3(65_999, cut), budgetChange(e3(0, cut), 'a', 1000));
    expect([again.reasons, again.worstCase?.accountMinor]).toStrictEqual([['month_cap'], 66_000]);
  });

  it('with an end day: a day of the old budget is counted once for both', () => {
    expect(largestBudget(e3(40_000), 'a', 'c', '2027-02-10')).toBe(909);
    // 16,000 + 2,000, then twice the new budget for today and 22 days of it: 24 x 1,250 = 30,000
    expect(largestBudget(e3(48_000), 'a', 'c', '2027-02-10')).toBe(1250);
    // and so does the raise alone: 18,000 + 2 x 1,250 + 22 x 1,250
    expect(largestBudget(e3(48_000), 'a', 'c')).toBe(1250);
    expect(largestBudget(e3(48_000), 'a', 'c', '2027-02-30')).toBe(0);
  });

  it('with the end day it has: a budget between two that do not fit, because of the rounding', () => {
    // 9 a day since 1 January, nothing spent, today the 3rd, 29 days left: 18 for the 2nd, and after a cut to b
    // `previousMaxMinor` is 9 + ceil((31 x 9 - 29 x b) / 2) (Q41.112), so 18 + 2 x that + 29 x b (5c):
    // 6: 18 + 2 x 62 + 174 = 316; 7: 18 + 2 x 47 + 203 = 315; 8: 18 + 2 x 33 + 232 = 316
    const days = rowsOf('2027-01-01', '2027-01-03', 9);
    const now = '2027-01-03T12:00:00Z';
    const state = (limitMinor: number) => ({
      ...inAccount(e3(limitMinor, { dailyMinor: 9, days }), {
        figuresReadAt: now,
        from: fromOf('google', '2027-01-03'),
        spend: [],
      }),
      now,
    });
    expect(everyBudget(state(315), 'a', '2027-02-05').slice(5, 10)).toStrictEqual([
      true,
      false,
      true,
      false,
      false,
    ]);
    expect(largestBudget(state(315), 'a', 'c', '2027-02-05')).toBe(7);
    // and on others, close together where the rounding decides
    for (let limit = 20; limit <= 330; limit += 5) isLargest(state(limit), '2027-02-05');
    for (let limit = 310; limit <= 320; limit += 1) isLargest(state(limit), '2027-02-05');
  });

  it('is 0 for what is not there', () => {
    expect(largestBudget(e3(40_000), 'a', 'x')).toBe(0);
    expect(largestBudget(e3(40_000), 'x', 'c')).toBe(0);
    expect(largestBudget({ ...e3(40_000), accounts: [] }, 'a', 'c')).toBe(0);
  });

  it('finds a campaign that is only being made', () => {
    const input = inAccount(e3(40_000), { items: [], spend: [] });
    const start = { kind: 'set_status', objectId: null, planKey: 'c1', status: 'active' } as const;
    const inFlight = [changeOf('a', createOf('c1', 500, '2027-02-05')), changeOf('a', start)];
    // the start may have worked, so a change counts the month anew: 2 x 500 for today and 31 budgets
    const most = largestBudget({ ...input, inFlight }, 'a', 'a/c1');
    const caps = (toMinor: number) =>
      moneyAgainst({ ...input, inFlight }, budgetChange(input, 'a', toMinor, 'a/c1'));
    expect([most > 1000, caps(most), caps(most + 1)]).toStrictEqual([true, [], ['month_cap']]);
    expect(largestBudget({ ...input, inFlight }, 'a', 'a/c1', '2027-02-10')).toBe(most);
  });

  it('gives a campaign that is only being made what it is made with where there is no limit', () => {
    const input = inAccount(e3(40_000), { items: [], spend: [] });
    const inFlight = [changeOf('a', createOf('c1', 500, '2027-02-05'))];
    const noTotal = { ...input.total, limitMinor: null };
    for (const state of [
      { ...inAccount(input, { limitMinor: null }), inFlight },
      { ...inAccount(input, { limitMinor: 300 }), inFlight, total: noTotal },
    ]) {
      const verdictOf = (toMinor: number) => {
        const change = budgetChange(state, 'a', toMinor, 'a/c1');
        const { verdict, reasons } = answerTo(state, change);
        return [verdict, ...reasons];
      };
      expect(largestBudget(state, 'a', 'a/c1')).toBe(500);
      expect([verdictOf(500), verdictOf(501)]).toStrictEqual([
        ['allowed'],
        ['refused', 'no_limit'],
      ]);
    }
  });

  it('is the largest that raises nothing where the amounts cannot be compared', () => {
    const paused: Partial<GuardItem> = { status: 'paused', days: [] };
    const input = inAccount(e3(40_000, paused), { spend: [] });
    // a paused campaign costs nothing, so only the account's limit holds the budget
    expect(largestBudget(input, 'a', 'c')).toBe(40_000);
    const { total, accounts } = input;
    const other = { ...(accounts[0] as GuardAccount), id: 'b', currency: 'USD' };
    const running = { ...other, items: e3(0).accounts[0]?.items ?? [] };
    const unknown: StateInput[] = [
      { ...input, total: { ...total, limitMinor: null } },
      inAccount(input, { limitMinor: null }),
      { ...input, total: { ...total, limitMinor: Number.NaN } },
      { ...input, accounts: [...accounts, { ...running, origin: 'connected' }] },
      { ...input, accounts: [...accounts, { ...running, timeZone: 'nowhere' }] },
      inAccount(input, { timeZone: 'nowhere' }),
      { ...input, now: 'never' },
    ];
    for (const one of unknown) expect(largestBudget(one, 'a', 'c')).toBe(1000);
    // no budget may be put in place of one that is not known
    expect(largestBudget(e3(40_000, { dailyMinor: null }), 'a', 'c')).toBe(0);
    // no funds: every raise needs them
    expect(largestBudget({ ...input, funds: null }, 'a', 'c')).toBe(1000);
  });

  it('gives a budget that raises nothing while others have left the month', () => {
    // 30 April 19:00 in New York; Amsterdam has left April and spent in it
    const now = '2027-04-30T23:00:00Z';
    const input = (platform: GuardAccount['platform']): StateInput => {
      const e = e3(100_000, {
        endDay: '2027-05-20',
        days: rowsOf('2027-04-01', '2027-04-30', 1000),
      });
      const account = {
        ...(e.accounts[0] as GuardAccount),
        figuresReadAt: now,
        from: '2027-04-01',
        platform,
        timeZone: 'America/New_York',
        spend: rowsOf('2027-04-01', '2027-04-29', 1000).map(({ day, maxMinor }) => ({
          itemId: 'c',
          day,
          minor: maxMinor,
        })),
      };
      const left = { ...account, id: 'b', timeZone: 'Europe/Amsterdam', items: [] };
      return { ...e, now, accounts: [account, left] };
    };
    // 28,000 read: yesterday and today can cost 2,400 of the 30,400, but 4,000 after any change
    expect(largestBudget(input('google'), 'a', 'c')).toBe(0);
    // up to the 20th: as it is 4 budgets are left of this week, and 20.25 follow. After a change its last four days
    // can cost 3 x 1,250 and 1.25 of the new budget: 3,750 + 21.5 x 953 = 24,239.5, and not over 24,250
    const tiktok = input('tiktok');
    expect(largestBudget(tiktok, 'a', 'c')).toBe(953);
    const { reasons, worstCase } = answerTo(tiktok, budgetChange(tiktok, 'a', 954));
    expect([reasons, worstCase]).toStrictEqual([['total_cap'], null]);
  });
});

describe('broken data (Q41.116)', () => {
  it('never throws, changes nothing and gives a budget the guard finds no cap for', async () => {
    const picks = fc.record({ pick: fc.nat(), which: fc.nat({ max: 8 }) });
    await fc.assert(
      fc.property(guardInput(), picks, fc.boolean(), (made, { pick, which }, isSound) => {
        const input: GuardInput = deepFreeze(isSound ? made : broken(made, pick, which));
        const [{ id, items }] = input.accounts as [GuardAccount];
        const objectId = items[0]?.id ?? 'c';
        const most = largestBudget(input, id, objectId);
        expect(Number.isSafeInteger(most) && most >= 0).toBe(true);
        const withEnd = largestBudget(input, id, objectId, '2027-02-03');
        expect(Number.isSafeInteger(withEnd) && withEnd >= 0).toBe(true);
        if (most === 0) return;
        const change = budgetChange(input, id, most, objectId);
        const { reasons } = answerTo(input, change);
        expect(reasons.filter((reason) => MONEY.includes(reason))).toStrictEqual([]);
      }),
      { numRuns: 250, seed: 6 },
    );
  });
});

/** The same state so many minutes before the end of its day; the zones of these states have no offset. */
const atEnd = (states: fc.Arbitrary<StateInput>): fc.Arbitrary<StateInput> =>
  fc.tuple(states, fc.integer({ min: 1, max: 120 })).map(([input, minutes]) => {
    const midnight = Date.parse(`${addDays(input.now.slice(0, 10), 1)}T00:00:00Z`);
    const now = iso(midnight - minutes * 60_000);
    const accounts = input.accounts.map((account) => ({ ...account, figuresReadAt: now }));
    return { ...input, now, accounts };
  });

describe('largestBudget in the last two hours of a day', () => {
  const states = atEnd(fc.oneof(smallState(), smallState(), jumpState()));

  it.each([1, 2])('is the largest of all budgets: 120 states (%i)', async (seed) => {
    await fc.assert(
      fc.property(states, (input) => {
        const wanted = Math.max(0, everyBudget(input, 'a').lastIndexOf(true));
        expect(largestBudget(input, 'a', 'c')).toBe(wanted);
      }),
      { numRuns: 120, seed },
    );
  });

  it.each([1, 2])('also with an end day that is moved after it: 120 states (%i)', async (seed) => {
    let least = 0;
    await fc.assert(
      fc.property(states, fc.integer({ min: 0, max: 35 }), (input, ahead) => {
        const endDay = addDays(input.now.slice(0, 10), ahead);
        const every = everyBudget(input, 'a', endDay);
        const wanted = Math.max(0, every.lastIndexOf(true));
        const most = largestBudget(input, 'a', 'c', endDay);
        // the move can raise nothing with a higher daily budget only, with a lifetime budget
        if (input.accounts[0]?.items[0]?.lifetimeLeftMinor === null) expect(most).toBe(wanted);
        else expect(most).toBeLessThanOrEqual(wanted);
        if (!every.includes(true)) return;
        for (const way of [0, 60]) {
          const after = afterChange(input, budgetChange(input, 'a', most), way);
          expect(moneyAgainst(after, endDayChange(after, 'a', endDay))).toStrictEqual([]);
        }
        least += 1;
      }),
      { numRuns: 120, seed },
    );
    expect(least).toBeGreaterThan(60);
  });
});

/** A campaign of 1,000 a day at 22:45 of this day that started today, or whose start is in flight; nothing was spent. */
function campaignAt(
  platform: AdsPlatform,
  receivedMinor: number,
  isStarting: boolean,
  day = '2027-01-16',
): StateInput {
  const now = `${day}T22:45:00Z`;
  const item: GuardItem = {
    id: 'c',
    ours: true,
    status: isStarting ? 'paused' : 'active',
    dailyMinor: 1000,
    lifetimeLeftMinor: null,
    endDay: addDays(day, 4),
    days: isStarting ? [] : [{ day, maxMinor: 1000 }],
    since: null,
    edits: [],
  };
  const account: GuardAccount = {
    id: 'a',
    platform,
    origin: 'managed',
    currency: 'EUR',
    timeZone: 'UTC',
    mode: 'automatic',
    stopped: false,
    limitMinor: 1_000_000,
    figuresReadAt: now,
    from: '2027-01-01',
    spend: [],
    spentBeforeMinor: 0,
    items: [item],
  };
  const start = { kind: 'set_status', objectId: 'c', planKey: null, status: 'active' } as const;
  return {
    now,
    stopped: false,
    total: { limitMinor: 1_000_000, currency: 'EUR', rates: {} },
    funds: { receivedMinor, currency: 'EUR' },
    accounts: [account],
    inFlight: isStarting ? [changeOf('a', start, { platform })] : [],
  };
}

describe('fundedUntil at 22:45', () => {
  it('counts a move that works tomorrow at Google', () => {
    // up to 31 January, moved at once: 2 x 1,000 for the 16th + 16 x 1,000 = 18,000 (5c). When it works tomorrow: 2,000
    // for the 16th, then `previousMaxMinor` = 1,000 + 1,000 / 2 = 1,500 and 2 x 1,500 + 15 x 1,000 = 18,000: 20,000. Of
    // 19,999 eight days of 2 x 1,000 are left after the 16th
    expect(fundedUntil(campaignAt('google', 20_000, false))).toBe('2027-01-31');
    expect(fundedUntil(campaignAt('google', 19_999, false))).toBe('2027-01-24');
    // an hour earlier it works today
    const earlier = campaignAt('google', 19_999, false);
    const now = '2027-01-16T21:45:00Z';
    const accounts = earlier.accounts.map((one) => ({ ...one, figuresReadAt: now }));
    expect(fundedUntil({ ...earlier, now, accounts })).toBe('2027-01-31');
  });

  it('counts all four looks at Google when the start is in flight too', () => {
    // moved to 28 February on 31 January; the start worked and the move works tomorrow: `previousMaxMinor` is 1,000 +
    // 1,000 x 2.4 / 2 = 2,200, so 2,000 + 2 x 2,200 + 28 x 1,000 = 34,400. In each other look it is 2,000 + 30,400
    const until = (receivedMinor: number) => {
      const input = campaignAt('google', receivedMinor, true, '2027-01-31');
      const day = fundedUntil(input) as string;
      expect(moneyAgainst(input, endDayChange(input, 'a', day))).toStrictEqual([]);
      expect(moneyAgainst(input, endDayChange(input, 'a', addDays(day, 1)))).toStrictEqual([
        'funds',
      ]);
      return day;
    };
    expect(until(34_400)).toBe('2027-02-28');
    // 16 days of 2 x 1,000 are left after 31 January
    expect(until(34_399)).toBe('2027-02-16');
  });

  it.each(['google', 'amazon'] as const)('%s: agrees with the guard to the day', (platform) => {
    const create = changeOf('a', createOf('c1', 1000, '2027-01-20', platform), { platform });
    const byKey = { kind: 'set_status', objectId: null, planKey: 'c1', status: 'active' } as const;
    const unlisted = (receivedMinor: number): StateInput => {
      const input = campaignAt(platform, receivedMinor, false);
      const accounts = input.accounts.map((account) => ({ ...account, items: [] }));
      return { ...input, accounts, inFlight: [create, changeOf('a', byKey, { platform })] };
    };
    let next = 0;
    for (let received = 12_000; received < 70_000; received += 1700) {
      for (const [input, id] of [
        [campaignAt(platform, received, false), 'c'],
        [campaignAt(platform, received, true), 'c'],
        [unlisted(received), 'a/c1'],
      ] as const) {
        const until = fundedUntil(input) as string;
        expect(until >= '2027-01-20').toBe(true);
        expect(moneyAgainst(input, endDayChange(input, 'a', until, id))).toStrictEqual([]);
        if (until === '2027-02-20') continue;
        next += 1;
        const later = endDayChange(input, 'a', addDays(until, 1), id);
        expect(moneyAgainst(input, later)).toStrictEqual(['funds']);
      }
    }
    expect(next).toBeGreaterThan(20);
  });

  it.each([1, 2])('is a day the guard finds no `funds` for: 150 states (%i)', async (seed) => {
    let asked = 0;
    await fc.assert(
      fc.property(smallState(), (made) => {
        // one managed campaign; others would keep an end day of their own
        const now = `${made.now.slice(0, 10)}T22:45:00Z`;
        const [first] = made.accounts as [GuardAccount];
        const account: GuardAccount = {
          ...first,
          origin: 'managed',
          figuresReadAt: now,
          items: first.items.filter(({ id }) => id === 'c'),
          spend: first.spend.filter(({ itemId }) => itemId === 'c'),
        };
        const inFlight = made.inFlight.filter(({ action }) => action.kind !== 'create_campaign');
        const input = { ...made, now, accounts: [account], inFlight };
        const until = fundedUntil(input);
        // the end day it has: nothing to send, and at Google a move to the same day would cost more
        if (until === null || until === account.items[0]?.endDay) return;
        // while it can cost more as it is, the guard refuses every move that raises
        const pause = {
          kind: 'set_status',
          objectId: 'c',
          planKey: null,
          status: 'paused',
        } as const;
        const asItIs = answerTo(input, changeOf('a', pause, { platform: account.platform }));
        const need = asItIs.worstCase?.fundsNeededMinor ?? Number.POSITIVE_INFINITY;
        if (need > (made.funds?.receivedMinor as number)) return;
        asked += 1;
        expect(moneyAgainst(input, endDayChange(input, 'a', until))).not.toContain('funds');
      }),
      { numRuns: 150, seed },
    );
    expect(asked).toBeGreaterThan(40);
  });
});
