// @vitest-environment node
// `largestDaily` and `largestMovableDaily` (Q41.124): the table of the spec, and that the guard allows a start or
// a moved end day with what they answer, and refuses it with one minor unit more. `fundedUntil` (Q41.125): the need on
// its day, worked out with `test/reference/spend.ts`, is covered and on no later one, and the guard finds no `funds`
// for the end day moved there.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fundedUntil, largestDaily, largestMovableDaily } from '../src/budget.ts';
import { addDays, dayStart, daysInMonth, firstDay, localDayAt, monthOf } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { GuardAccount, GuardInput, GuardItem } from '../src/guard.ts';
import type { AdsPlatform } from '../src/model.ts';
import {
  afterChange,
  answerTo,
  endDayChange,
  fromOf,
  moneyAgainst,
  type StateInput,
  smallState,
} from './budget-inputs.ts';
import { broken, changeOf, createOf, deepFreeze, guardInput } from './guard-inputs.ts';
import { referenceItemAfter, referenceUntilEnd, referenceWorstCase } from './reference/spend.ts';
import { PLATFORMS, rowsOf } from './spend-items.ts';

/** One account at noon in UTC, all figures just read, with funds and a total that do not matter. */
function stateOf(
  today: string,
  platform: AdsPlatform,
  {
    limitMinor,
    items,
    spend,
    currency,
  }: Pick<GuardAccount, 'limitMinor' | 'items' | 'spend' | 'currency'>,
): StateInput {
  const now = `${today}T12:00:00Z`;
  const account: GuardAccount = {
    id: 'a',
    platform,
    origin: 'managed',
    currency,
    timeZone: 'UTC',
    mode: 'automatic',
    stopped: false,
    limitMinor,
    figuresReadAt: now,
    from: fromOf(platform, today),
    spend,
    spentBeforeMinor: 0,
    items,
  };
  return {
    now,
    stopped: false,
    total: { limitMinor: 1e12, currency, rates: {} },
    funds: { receivedMinor: 1e12, currency },
    accounts: [account],
    inFlight: [],
  };
}

const paused = (id: string, dailyMinor: number, endDay: string | null): GuardItem => ({
  id,
  ours: true,
  status: 'paused',
  dailyMinor,
  lifetimeLeftMinor: null,
  endDay,
  days: [],
  since: null,
  edits: [],
});

/** The answer of the guard to the start of a new campaign, in an account where others spent this month. */
function startWith(
  { platform, limitMinor, spent, startDay }: Start,
  dailyMinor: number,
): { verdict: string; reasons: readonly string[] } {
  const items = [paused('c', dailyMinor, addDays(startDay, 35)), paused('old', 0, null)];
  // on the first of a month everything of this month was spent today
  const day = startDay.endsWith('-01') ? startDay : firstDay(monthOf(startDay));
  const spend = [{ itemId: 'old', day, minor: spent }];
  const start = { kind: 'set_status', objectId: 'c', planKey: null, status: 'active' } as const;
  const input = stateOf(startDay, platform, { limitMinor, items, spend, currency: 'USD' });
  const { verdict, reasons } = answerTo(input, changeOf('a', start, { platform }));
  return { verdict, reasons };
}

interface Start {
  platform: AdsPlatform;
  limitMinor: number;
  spent: number;
  startDay: string;
}
// even TikTok's 50 dollars a day fit into the lowest limit less the most that was spent
const starts: fc.Arbitrary<Start> = fc.record({
  platform: fc.constantFrom(...PLATFORMS),
  limitMinor: fc.integer({ min: 400_000, max: 5_000_000 }),
  spent: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 190_000 })),
  startDay: fc.integer({ min: 0, max: 1200 }).map((n) => addDays('2026-12-01', n)),
});

const isCap = (reasons: readonly string[]): boolean =>
  reasons.length > 0 && reasons.every((one) => one === 'month_cap' || one === 'next_month_cap');

describe('largestDaily', () => {
  const TABLE: [string, number[]][] = [
    ['2027-01-01', [1973, 1751, 1935, 1889, 967, 1935]],
    ['2027-01-28', [1973, 1951, 2142, 2051, 1071, 2142]],
  ];
  const ORDER = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'] as const;

  it.each(TABLE)('is the table of Q41.124 for a start on %s', (startDay, wanted) => {
    const given = { limitMinor: 60_000, spentThisMonthMinor: 0, startDay };
    expect(ORDER.map((platform) => largestDaily({ ...given, platform }))).toStrictEqual(wanted);
  });

  it('takes what was spent off this month only', () => {
    const given = { platform: 'microsoft', limitMinor: 60_000, startDay: '2027-01-16' } as const;
    // 16 days of up to 2 budgets, at most 31 in the month: 40,000 / 31; February 60,000 / 28
    expect(largestDaily({ ...given, spentThisMonthMinor: 20_000 })).toBe(1290);
    // 31 January: one day of 2 budgets, 10,000 / 2; February 60,000 / 28
    const last = { ...given, startDay: '2027-01-31' };
    expect(largestDaily({ ...last, spentThisMonthMinor: 50_000 })).toBe(2142);
    expect(largestDaily({ ...last, spentThisMonthMinor: 58_000 })).toBe(1000);
  });

  it('is 0 when nothing is left, and for data that are none', () => {
    const given = {
      platform: 'google',
      limitMinor: 60_000,
      spentThisMonthMinor: 0,
      startDay: '2027-01-01',
    } as const;
    const none = [
      { spentThisMonthMinor: 60_000 },
      { spentThisMonthMinor: 60_001 },
      { limitMinor: 0 },
      { limitMinor: 30 },
      { limitMinor: -1 },
      { limitMinor: 0.5 },
      { limitMinor: Number.NaN },
      { limitMinor: Number.POSITIVE_INFINITY },
      { limitMinor: 1e12 },
      { spentThisMonthMinor: -1 },
      { spentThisMonthMinor: Number.NaN },
      { startDay: '2027-02-30' },
      { startDay: '' },
      { startDay: '0001-01-01' },
      { startDay: '9999-12-31' },
    ];
    for (const wrong of none) {
      expect([wrong, largestDaily({ ...given, ...wrong })]).toStrictEqual([wrong, 0]);
      expect([wrong, largestMovableDaily({ ...given, ...wrong, moveBy: 3 })]).toEqual([wrong, 0]);
    }
    expect(largestDaily({ ...given, startDay: '9998-12-31' })).toBe(1973);
  });

  it.each([1, 2, 3, 4])('is what the guard allows a start with, and no more (%i)', async (seed) => {
    await fc.assert(
      fc.property(starts, (start) => {
        const { spent, ...given } = start;
        const most = largestDaily({ ...given, spentThisMonthMinor: spent });
        expect(startWith(start, most)).toStrictEqual({ verdict: 'allowed', reasons: [] });
        const { verdict, reasons } = startWith(start, most + 1);
        expect([verdict, isCap(reasons)]).toStrictEqual(['refused', true]);
      }),
      { numRuns: 300, seed },
    );
  });
});

// ---------- a moved end day ----------

/** What a campaign spent on the days before `date`: each a share of what the day and the month can still bring. */
function spentBy(dailyMinor: number, date: number, shares: readonly number[]): number[] {
  // the platform's own limit: 30.4 budgets a month, 2 a day
  let left = Math.floor(30.4 * dailyMinor);
  return Array.from({ length: date - 1 }, (_, n) => {
    const minor = Math.floor(Math.min(left, 2 * dailyMinor) * (shares[n % shares.length] ?? 1));
    left -= minor;
    return minor;
  });
}

/** The caps the guard finds for an end day moved at noon of a day of the month, `date` counted from 1. */
function capsForMove(
  month: string,
  date: number,
  dailyMinor: number,
  limitMinor: number,
  shares: readonly number[],
): string[] {
  const first = firstDay(month);
  const today = addDays(first, date - 1);
  const from = fromOf('google', today);
  const item: GuardItem = {
    ...paused('c', dailyMinor, addDays(today, 10)),
    status: 'active',
    days: rowsOf(from, today, dailyMinor),
  };
  const spend = spentBy(dailyMinor, date, shares).map((minor, n) => ({
    itemId: 'c',
    day: addDays(first, n),
    minor,
  }));
  const input = stateOf(today, 'google', { limitMinor, items: [item], spend, currency: 'EUR' });
  const toDay = addDays(today, 35);
  const move = { kind: 'set_end_day', objectId: 'c', fromDay: item.endDay, toDay } as const;
  return moneyAgainst(input, changeOf('a', move));
}

describe('largestMovableDaily', () => {
  const given = { limitMinor: 60_000, spentThisMonthMinor: 0, startDay: '2027-01-01' };

  it.each([
    // greedy: 2 budgets a day up to 30.4; the move on day d brings 2 + (32 - d) and leaves what was spent
    [1, 1818], // 33
    [2, 1764], // 34
    [3, 1714], // 35
    [5, 1621], // 37
    [10, 1428], // 42
    [15, 1276], // 47
    [28, 1224], // the 17th: 30 read, the 16th not settled 2, today 2, 15 days left: 49
  ])('at Google with `moveBy` %i: %i', (moveBy, wanted) => {
    expect(largestMovableDaily({ ...given, platform: 'google', moveBy })).toBe(wanted);
  });

  it('is 0 when `moveBy` is not a whole number from 1 to 28', () => {
    for (const moveBy of [0, 29, 1.5, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      for (const platform of PLATFORMS) {
        expect(largestMovableDaily({ ...given, platform, moveBy })).toBe(0);
      }
    }
  });

  it('is never over `largestDaily`, which knows what was spent in the first month', () => {
    const late = { platform: 'google', limitMinor: 60_000, startDay: '2027-01-31' } as const;
    // one day of 2 budgets for the 1,000 that are left
    expect(largestDaily({ ...late, spentThisMonthMinor: 59_000 })).toBe(500);
    expect(largestMovableDaily({ ...late, spentThisMonthMinor: 59_000, moveBy: 3 })).toBe(500);
  });

  it('is `largestDaily` where a moved end day starts nothing anew', async () => {
    await fc.assert(
      fc.property(starts, fc.integer({ min: 1, max: 28 }), ({ spent, ...start }, moveBy) => {
        const asked = { ...start, spentThisMonthMinor: spent };
        fc.pre(start.platform !== 'google');
        expect(largestMovableDaily({ ...asked, moveBy })).toBe(largestDaily(asked));
      }),
      { numRuns: 100, seed: 5 },
    );
  });

  const plans = fc.record({
    limitMinor: fc.integer({ min: 1000, max: 300_000 }),
    moveBy: fc.integer({ min: 1, max: 28 }),
    month: fc.constantFrom('2027-02', '2027-03', '2027-04', '2027-08', '2027-12', '2028-02'),
    shares: fc.oneof(
      fc.constant([1]),
      fc.array(fc.constantFrom(0, 0.3, 0.5, 1, 1), { minLength: 1, maxLength: 28 }),
    ),
  });
  it.each([1, 2, 3, 4, 5])(
    'leaves room for a move on each of the days, and one unit more does not (%i)',
    async (seed) => {
      await fc.assert(
        fc.property(plans, ({ limitMinor, moveBy, month, shares }) => {
          const platform = 'google';
          const asked = { platform, limitMinor, spentThisMonthMinor: 0, startDay: '2027-01-01' };
          const most = largestMovableDaily({ ...asked, platform, moveBy });
          const daysOf = Array.from({ length: moveBy }, (_, n) => n + 1);
          const against = daysOf.flatMap((date) =>
            capsForMove(month, date, most, limitMinor, shares),
          );
          expect(against).toStrictEqual([]);
          // the greediest pattern, in a month of 31 days
          const long = daysInMonth(month) === 31 ? month : '2027-05';
          const over = daysOf.some(
            (date) => capsForMove(long, date, most + 1, limitMinor, [1]).length > 0,
          );
          expect(over).toBe(true);
        }),
        { numRuns: 110, seed },
      );
    },
  );
});

const todayIn = ({ now }: StateInput, { timeZone }: GuardAccount): string =>
  localDayAt(Date.parse(now), timeZone);
const managedOf = ({ accounts }: StateInput): GuardAccount[] =>
  accounts.filter(({ origin }) => origin === 'managed');
const earliest = (input: StateInput): string =>
  managedOf(input)
    .map((account) => todayIn(input, account))
    .sort()[0] as string;

// ---------- the need, a second time ----------

/** What was read since `from` on days that are settled. */
function settled({ figuresReadAt, platform, from, timeZone, spend }: GuardAccount): number {
  if (figuresReadAt === null) return 0;
  const to = Date.parse(figuresReadAt) - CAPABILITIES[platform].spend.settleHours * 3_600_000;
  return spend
    .filter(({ day }) => day >= from && dayStart(addDays(day, 1), timeZone) <= to)
    .reduce((sum, { minor }) => sum + minor, 0);
}

/** The state with every campaign that runs ending on `day`; only for states without a start in flight. */
function endingOn(input: StateInput, day: string): StateInput {
  const accounts = managedOf(input).map((account) => {
    const { platform, timeZone } = account;
    const today = todayIn(input, account);
    const at = { sentAt: input.now, confirmedAt: input.now, platform, timeZone };
    const items = account.items.map((item): GuardItem => {
      const flying = input.inFlight.flatMap(({ accountId, action }) =>
        accountId === account.id && action.kind === 'set_end_day' && action.objectId === item.id
          ? [action.toDay]
          : [],
      );
      const isPast = item.endDay !== null && [item.endDay, ...flying].every((end) => end < today);
      if (item.status !== 'active' || isPast || item.endDay === day) return item;
      if (platform !== 'google') return { ...item, endDay: day };
      const move = { kind: 'set_end_day', objectId: item.id, fromDay: null, toDay: day } as const;
      return referenceItemAfter(item, move, at);
    });
    return { ...account, items };
  });
  return { ...input, accounts };
}

function needOn(input: StateInput, day: string): number {
  const costs = referenceUntilEnd(endingOn(input, day));
  return managedOf(input).reduce((sum, account) => {
    const open = costs[account.id] as number;
    return sum + account.spentBeforeMinor + settled(account) + open;
  }, 0);
}

const isStart = ({ action }: StateInput['inFlight'][number]): boolean =>
  action.kind === 'set_status';
const states = fc
  .oneof(smallState(), smallState(true))
  .filter((input) => managedOf(input).length > 0);

describe('fundedUntil', () => {
  it.each([1, 2, 3])('is the last day whose need is covered (%i)', async (seed) => {
    let between = 0;
    await fc.assert(
      fc.property(states, (made) => {
        const input = { ...made, inFlight: made.inFlight.filter((change) => !isStart(change)) };
        const first = earliest(input);
        const all = Array.from({ length: 36 }, (_, n) => addDays(first, n));
        const received = input.funds?.receivedMinor as number;
        const covered = all.filter((day) => needOn(input, day) <= received);
        expect(fundedUntil(input)).toBe(covered.at(-1) ?? null);
        if (covered.length > 0 && covered.length < 36) between += 1;
      }),
      { numRuns: 80, seed },
    );
    expect(between).toBeGreaterThan(15);
  });

  it.each([1, 2, 3])('is a day the guard finds no `funds` for (%i)', async (seed) => {
    let asked = 0;
    await fc.assert(
      fc.property(states, (made) => {
        // one campaign, of the first managed account; others would keep an end day of their own
        const [account] = managedOf(made) as [GuardAccount];
        const items = account.items.filter(({ id }) => id === 'c');
        const spend = account.spend.filter(({ itemId }) => itemId === 'c');
        const inFlight = made.inFlight
          .filter(({ action }) => action.kind !== 'create_campaign')
          .map((change) => ({ ...change, accountId: account.id }));
        const input = { ...made, accounts: [{ ...account, items, spend }], inFlight };
        const until = fundedUntil(input);
        // the end day it has: nothing to send, and at Google a move to the same day would cost more
        if (until === items[0]?.endDay) return;
        // while it can cost more as it is, the guard refuses every move that raises
        const need = referenceWorstCase(input)[account.id]?.untilEndMinor ?? Infinity;
        const received = made.funds?.receivedMinor as number;
        if (until === null || need + settled(account) > received) return;
        asked += 1;
        expect(moneyAgainst(input, endDayChange(input, account.id, until))).not.toContain('funds');
      }),
      { numRuns: 150, seed },
    );
    expect(asked).toBeGreaterThan(40);
  });
});

// ---------- by hand ----------

const NOW = '2027-01-16T12:00:00Z';
/** A campaign of 1,000 a day that starts today; nothing was spent. */
function fundedState(
  receivedMinor: number,
  changed: Partial<GuardAccount> = {},
  item: Partial<GuardItem> = {},
): StateInput {
  const campaign: GuardItem = {
    id: 'c',
    ours: true,
    status: 'active',
    dailyMinor: 1000,
    lifetimeLeftMinor: null,
    endDay: '2027-01-20',
    days: [{ day: '2027-01-16', maxMinor: 1000 }],
    since: null,
    edits: [],
    ...item,
  };
  const account: GuardAccount = {
    id: 'a',
    platform: 'amazon',
    origin: 'managed',
    currency: 'EUR',
    timeZone: 'UTC',
    mode: 'automatic',
    stopped: false,
    limitMinor: 1_000_000,
    figuresReadAt: NOW,
    from: '2027-01-01',
    spend: [],
    spentBeforeMinor: 0,
    items: [campaign],
    ...changed,
  };
  return {
    now: NOW,
    stopped: false,
    total: { limitMinor: 1_000_000, currency: 'EUR', rates: {} },
    funds: { receivedMinor, currency: 'EUR' },
    accounts: [account],
    inFlight: [],
  };
}
const running = (changed: Partial<GuardAccount>): GuardAccount =>
  fundedState(0, changed).accounts[0] as GuardAccount;

describe('fundedUntil by hand', () => {
  it('counts a day at the most it can cost', () => {
    // 2 budgets a day from the 16th on
    expect(fundedUntil(fundedState(10_000))).toBe('2027-01-20');
    expect(fundedUntil(fundedState(9999))).toBe('2027-01-19');
    expect(fundedUntil(fundedState(2000))).toBe('2027-01-16');
    // what was spent before counts too
    expect(fundedUntil(fundedState(10_000, { spentBeforeMinor: 5000 }))).toBe('2027-01-17');
    // at most 31 budgets in January: the 31st and all after it up to 28 in February
    expect(fundedUntil(fundedState(31_000))).toBe('2027-01-31');
    expect(fundedUntil(fundedState(33_000))).toBe('2027-02-01');
    expect(fundedUntil(fundedState(10_000_000))).toBe('2027-02-20');
  });

  it('knows the days of the last year there is', () => {
    // on Kiritimati it is the first of January 9999 already
    const state = fundedState(
      1e9,
      { timeZone: 'Pacific/Kiritimati', figuresReadAt: null, from: '9998-12-01' },
      { days: [], endDay: null },
    );
    expect(fundedUntil({ ...state, now: '9998-12-31T12:00:00Z' })).toBe('9999-02-05');
  });

  it('at Google counts what moving the end day costs', () => {
    const days = rowsOf('2027-01-01', '2027-01-16', 1000);
    const spend = rowsOf('2027-01-01', '2027-01-14', 2000).map(({ day, maxMinor }) => ({
      itemId: 'c',
      day,
      minor: maxMinor,
    }));
    const google = (receivedMinor: number) =>
      fundedUntil(fundedState(receivedMinor, { platform: 'google', spend }, { days }));
    // 28,000 read. As it is only 2,400 can follow in January, up to the 20th that it has. A move brings 2,000 for
    // the 15th and 2 budgets a day again
    expect(google(30_400)).toBe('2027-01-20');
    expect(google(37_999)).toBe('2027-01-20');
    expect(google(40_000)).toBe('2027-01-20');
    expect(google(41_999)).toBe('2027-01-20');
    expect(google(42_000)).toBe('2027-01-21');
    expect(google(30_399)).toBeNull();
  });

  it('takes the earliest today of several accounts, and what all of them need', () => {
    const east = running({ id: 'e', timeZone: 'Pacific/Kiritimati' }); // the 17th
    const west = running({ id: 'w', timeZone: 'Pacific/Pago_Pago' }); // the 16th
    const night = { ...fundedState(0), now: '2027-01-16T11:30:00Z' };
    const input = (receivedMinor: number, accounts = [east, west]): StateInput => ({
      ...night,
      accounts: accounts.map((one) => ({ ...one, figuresReadAt: night.now })),
      funds: { receivedMinor, currency: 'EUR' },
    });
    // Pago Pago shows the 16th at 00:30, Kiritimati the 17th at 01:30: its 16th is over, and can cost 2,000
    expect(fundedUntil(input(1e9))).toBe('2027-02-20');
    expect(fundedUntil(input(1e9, [east]))).toBe('2027-02-21');
    expect(fundedUntil(input(4000))).toBe('2027-01-16');
    expect(fundedUntil(input(3999))).toBeNull();
    expect(fundedUntil(input(8000))).toBe('2027-01-17');
    // a connected account is not paid from the funds and has no part in it
    const theirs = { ...west, origin: 'connected' as const };
    expect(fundedUntil(input(4000, [east, theirs]))).toBe('2027-01-17');
  });

  it('is a day for several campaigns when the moves to an earlier day go first', () => {
    for (const platform of ['amazon', 'google'] as const) {
      const [early] = running({}).items.map((item) => ({ ...item, endDay: '2027-01-17' })) as [
        GuardItem,
      ];
      const items = [early, { ...early, id: 'd', endDay: '2027-01-27' }];
      const input = fundedState(28_000, { platform, items });
      // 2 campaigns, 2 budgets a day, 7 days; as they are it is 2 and 12 days, also 28,000
      expect(fundedUntil(input)).toBe('2027-01-22');
      const later = endDayChange(input, 'a', '2027-01-22', 'c');
      const nearer = endDayChange(input, 'a', '2027-01-22', 'd');
      expect(moneyAgainst(input, later)).toStrictEqual(['funds']);
      expect(moneyAgainst(input, nearer)).toStrictEqual([]);
      expect(moneyAgainst(afterChange(input, nearer), later)).toStrictEqual([]);
    }
  });

  it('counts a campaign without an end day, one in flight, and none that is over or paused', () => {
    expect(fundedUntil(fundedState(10_000, {}, { endDay: null }))).toBe('2027-01-20');
    const over = { endDay: '2027-01-15', days: [] };
    expect(fundedUntil(fundedState(0, {}, over))).toBe('2027-02-20');
    expect(fundedUntil(fundedState(0, {}, { status: 'paused', days: [] }))).toBe('2027-02-20');
    // nothing runs, but more was spent than received
    expect(fundedUntil(fundedState(4999, { spentBeforeMinor: 5000 }, over))).toBeNull();

    const empty = fundedState(10_000, { items: [] });
    const start = { kind: 'set_status', objectId: null, planKey: 'c1', status: 'active' } as const;
    const made = changeOf('a', createOf('c1', 1000, '2027-02-05', 'amazon'));
    expect(fundedUntil({ ...empty, inFlight: [made] })).toBe('2027-02-20');
    expect(fundedUntil({ ...empty, inFlight: [made, changeOf('a', start)] })).toBe('2027-01-20');
  });

  it('agrees with the guard on a campaign at Google whose start or making is in flight', () => {
    const start = { kind: 'set_status', objectId: 'c', planKey: null, status: 'active' } as const;
    const made = createOf('c1', 1000, '2027-01-20');
    const byKey = { ...start, objectId: null, planKey: 'c1' };
    const listed = (receivedMinor: number) => ({
      ...fundedState(receivedMinor, { platform: 'google' }, { status: 'paused', days: [] }),
      inFlight: [changeOf('a', start)],
    });
    const unlisted = (receivedMinor: number) => ({
      ...fundedState(receivedMinor, { platform: 'google', items: [] }),
      inFlight: [changeOf('a', made), changeOf('a', byKey)],
    });
    for (let received = 12_000; received < 70_000; received += 1700) {
      for (const [input, id] of [
        [listed(received), 'c'],
        [unlisted(received), 'a/c1'],
      ] as const) {
        const until = fundedUntil(input) as string;
        expect(until >= '2027-01-20').toBe(true);
        expect(moneyAgainst(input, endDayChange(input, 'a', until, id))).toStrictEqual([]);
        if (until === '2027-02-20') continue;
        const next = endDayChange(input, 'a', addDays(until, 1), id);
        expect(moneyAgainst(input, next)).toStrictEqual(['funds']);
      }
    }
  });

  it('is null in each case of Q41.125', () => {
    const covered = fundedState(1e9);
    const { accounts } = covered;
    const nulls: [string, StateInput][] = [
      ['not even today', fundedState(1999)],
      ['no funds', { ...covered, funds: null }],
      ['no managed account', fundedState(1e9, { origin: 'connected' })],
      ['no account', { ...covered, accounts: [] }],
      ['a budget is not known', fundedState(1e9, {}, { dailyMinor: null })],
      ['another currency', { ...covered, funds: { receivedMinor: 1e9, currency: 'USD' } }],
      ['data that are none', fundedState(1e9, { timeZone: 'nowhere' })],
      ['two accounts with one id', { ...covered, accounts: [...accounts, ...accounts] }],
      ['no instant', { ...covered, now: 'never' }],
      ['funds that are no amount', fundedState(Number.NaN)],
      ['funds below 0', fundedState(-1, {}, { status: 'paused', days: [] })],
    ];
    for (const [why, input] of nulls) {
      expect([why, fundedUntil(input)]).toStrictEqual([why, null]);
    }
  });

  it('never throws, changes nothing and is at most 35 days ahead', async () => {
    const picks = fc.record({ pick: fc.nat(), which: fc.nat({ max: 8 }) });
    await fc.assert(
      fc.property(guardInput(), picks, fc.boolean(), (made, { pick, which }, isSound) => {
        const input: GuardInput = deepFreeze(isSound ? made : broken(made, pick, which));
        const until = fundedUntil(input);
        if (until === null) return;
        const first = earliest(input);
        expect(until >= first && until <= addDays(first, 35)).toBe(true);
      }),
      { numRuns: 200, seed: 9 },
    );
  });
});
