// @vitest-environment node
// A later month is never dearer than what was judged (Q41.119): the dearest month against every month of eight
// years, against `reference/total.ts`, and in stories over the three months after a raise. Each story is judged
// a second time by a guard that takes the next month as it is, which is what the rule replaces. And where the
// rule has nothing to say, both give the same bytes.
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { addDays, daysInMonth, firstDay, localDayAt, monthOf, weekStart } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { ChangeAction } from '../src/change.ts';
import type { GuardAccount, GuardInput, GuardItem, GuardVerdict } from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import type { AdsPlatform } from '../src/model.ts';
import { changeOf, guardInput } from './guard-inputs.ts';
import { referenceWorstCase } from './reference/spend.ts';
import { judgedCosts } from './reference/total.ts';
import { expectEqual, expectSame } from './same.ts';
import { iso, madeAccount, PLATFORMS, rowsOf } from './spend-items.ts';

// ---------- the guard with either next month ----------

let isPlain = false;
// loaded once for both, as in `month-inputs.ts`
vi.doMock('../src/spend.ts', async (original) => {
  const spend = await original<typeof import('../src/spend.ts')>();
  const dearestNext: typeof spend.dearestNext = (book, item, next) =>
    isPlain ? next : spend.dearestNext(book, item, next);
  return { ...spend, dearestNext };
});
const { guardChanges } = await import('../src/guard.ts');
const { worstCase } = await import('../src/funds.ts');
const { dearestNext, itemCost, readAccount } = await import('../src/spend.ts');
vi.doUnmock('../src/spend.ts');

function plainGuard(input: GuardInput): GuardVerdict[] {
  isPlain = true;
  try {
    return guardChanges(input);
  } finally {
    isPlain = false;
  }
}

const HOUR = 3_600_000;
const LARGE = 1_000_000_000_000;

const itemOf = (changed: Partial<GuardItem>): GuardItem => ({
  id: 'p',
  ours: false,
  status: 'active',
  dailyMinor: 1000,
  lifetimeLeftMinor: null,
  endDay: null,
  days: [],
  since: null,
  edits: [],
  ...changed,
});

// in euros, so that no smallest budget is compared
const accountOf = (changed: Partial<GuardAccount>): GuardAccount => ({
  id: 'acc',
  platform: 'google',
  origin: 'connected',
  currency: 'EUR',
  timeZone: 'UTC',
  mode: 'automatic',
  stopped: false,
  limitMinor: 100_000_000_000,
  figuresReadAt: null,
  from: '2027-01-01',
  spend: [],
  spentBeforeMinor: 0,
  items: [],
  ...changed,
});

// ---------- the dearest month ----------

/** What the first of a month costs and counts for a campaign of 1,000 a day that ran all along, in budgets. */
function onTheFirst(platform: AdsPlatform, first: string, endDay: string | null, back: number) {
  const from = addDays(first, -back);
  const item = itemOf({ endDay, days: rowsOf(from, first, 1000) });
  const now = `${first}T12:00:00Z`;
  const account = accountOf({ platform, figuresReadAt: now, from, items: [item] });
  const book = readAccount({ now, accounts: [account], inFlight: [] }, account);
  const [read] = book?.items ?? [];
  if (!book || !read) throw new Error('an account that cannot be read');
  const costs = [
    itemCost(book, read, 'this'),
    dearestNext(book, read, itemCost(book, read, 'next')),
  ];
  return costs.map((cost) => Number(cost?.open) / 1_000_000) as [number, number];
}

const MONTHS = Array.from({ length: 96 }, (_, n) => {
  const [year, month] = [2026 + Math.floor(n / 12), (n % 12) + 1];
  return `${year}-${String(month).padStart(2, '0')}-01`;
});

describe('the dearest month', () => {
  it.each([
    ['google', 30.4, 30.4],
    ['microsoft', 31, 31],
    ['amazon', 31, 31],
    ['meta', 35, 36.25],
    ['tiktok', 33.5, 33.5],
    ['linkedin', 35, 62],
  ] as const)(
    'of %s is the dearest of 2026 to 2033: %d, with an end day %d',
    (platform, ...want) => {
      for (const [n, isEnding] of [false, true].entries()) {
        // with the whole week before in the account, so that the budgets of a week that began earlier are known
        const all = MONTHS.map((first) =>
          onTheFirst(platform, first, isEnding ? addDays(first, 400) : null, 6),
        );
        expect(Math.max(...all.map(([month]) => month))).toBe(want[n]);
        expect(new Set(all.map(([, dearest]) => dearest))).toEqual(new Set([want[n]]));
      }
    },
  );

  it('at LinkedIn is one budget less than the estimate for a week that began before the account does', () => {
    // 1 July 2027 is a Thursday and `from` the Tuesday before: the week began on the Monday, so only the rule of
    // a day holds for its last 4 days, 8 budgets in place of 7. LinkedIn itself keeps to 7 in that week.
    expect(onTheFirst('linkedin', '2027-07-01', null, 2)).toEqual([36, 35]);
    expect(onTheFirst('linkedin', '2027-07-01', null, 3)).toEqual([35, 35]);
  });
});

describe('what the guard counts for next month', () => {
  it.each(PLATFORMS)(
    'is the reference with everything in flight: %s, 170 accounts',
    async (platform) => {
      let dearer = 0;
      await fc.assert(
        fc.property(madeAccount(platform), ({ input, account }) => {
          const cap: ChangeAction = { kind: 'set_account_cap', moreMinor: 1 };
          const total = { limitMinor: LARGE, currency: 'USD', rates: {} };
          const whole = { ...input, stopped: false, total, funds: null };
          const [verdict] = guardChanges({
            ...whole,
            changes: [changeOf('acc', cap)],
            approved: [],
          });
          const known = referenceWorstCase(whole);
          const cost = judgedCosts(whole, (one) =>
            one === whole ? known : referenceWorstCase(one),
          )[account.id];
          const figures = verdict?.worstCase;
          expectEqual(
            figures && [figures.accountMinor, figures.accountNextMinor],
            cost && [cost.minor, cost.nextMinor],
          );
          const real = known[account.id];
          if (cost && real && cost.nextMinor > real.nextMinor) dearer += 1;
        }),
        { numRuns: 170, seed: 41 },
      );
      if (platform !== 'google') expect(dearer).toBeGreaterThan(10);
    },
  );
});

// ---------- the three months after a raise ----------

/** What an item may still spend before the platform stops it for the rest of the week or month. */
interface Room {
  period: string;
  left: number;
}

/**
 * What a platform that spends as much as it may takes on a day, in thousandths: the rule of the day while the
 * week or the month has room. A changed budget starts the rest of it anew, or leaves only the rule of the day.
 */
function greedy(platform: AdsPlatform, item: GuardItem, day: string, budget: number, room: Room) {
  const { period, dayPerMille } = CAPABILITIES[platform].spend;
  const isWeek = period.kind === 'week';
  const first = isWeek ? weekStart(day, period.startsOn) : firstDay(monthOf(day));
  const length = isWeek ? 7 : daysInMonth(monthOf(day));
  const isFree = platform === 'linkedin' && item.endDay !== null;
  const extra = platform === 'meta' ? 250 : 0;
  if (room.period !== first) {
    const whole = isWeek ? 7000 + (item.endDay === null ? 0 : extra) : null;
    room.period = first;
    room.left = (whole ?? (platform === 'google' ? 30_400 : 1000 * length)) * budget;
  }
  if (item.since?.day === day) {
    const isRestKnown = platform === 'google' || platform === 'microsoft' || platform === 'meta';
    const days = daysFrom(day, addDays(first, length));
    room.left = isRestKnown ? (1000 * days + extra) * budget : Number.POSITIVE_INFINITY;
  }
  const spent = Math.min(dayPerMille * budget, isFree ? Number.POSITIVE_INFINITY : room.left);
  room.left -= spent;
  return spent;
}
const daysFrom = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / (24 * HOUR);

const ZONES = ['UTC', 'America/New_York', 'Asia/Kolkata'];
const HOURS = ['00:10', '12:00', '12:00', '23:40'];
/** Often January, before the shortest month; and every other length of the three months after. */
const NOWS = [
  ...Array<string>(6).fill('2027-01'),
  ...['2026-11', '2026-12', '2027-02', '2027-03', '2027-06', '2027-11', '2028-01'],
];

const personsParts = fc.record({
  dailyMinor: fc.constantFrom(700, 1000, 2500),
  // none, near ones, and ones more than 35 days ahead
  ends: fc.constantFrom(null, null, null, 20, 35, 36, 50, 90),
  lifetimeLeftMinor: fc.constantFrom(null, null, null, null, null, 40_000),
  // one that began lately leaves this month cheap
  ran: fc.constantFrom(40, 12, 3, 3, 0, 0),
});
const accountParts = fc.record({
  platform: fc.constantFrom(...PLATFORMS),
  timeZone: fc.constantFrom(...ZONES),
  persons: fc.array(personsParts, { minLength: 1, maxLength: 2 }),
  isGreedy: fc.boolean(),
});
const storyParts = fc.record({
  month: fc.constantFrom(...NOWS),
  day: fc.oneof(fc.nat({ max: 30 }), fc.integer({ min: 14, max: 30 })),
  hour: fc.constantFrom(...HOURS),
  accounts: fc.array(accountParts, { minLength: 1, maxLength: 3 }),
  own: fc.record({
    dailyMinor: fc.constantFrom(100, 100, 100, 1000),
    ends: fc.integer({ min: 1, max: 35 }),
    ran: fc.constantFrom(0, 0, 3, 12),
    toMinor: fc.constantFrom(150, 200, 1100, 4000),
  }),
  /** The limit is what one of the two guards says is just enough. */
  isPlainEnough: fc.constantFrom(true, true, false),
  less: fc.constantFrom(0, 0, 0, 0, 0, 1),
});
type Story = typeof storyParts extends fc.Arbitrary<infer T> ? T : never;

/** `from` a week before the month or the last three days, so that the week the month begins in is known. */
const fromOf = (today: string) =>
  [addDays(firstDay(monthOf(today)), -6), addDays(today, -4)].sort()[0] as string;

function told({ month, day, hour, accounts, own }: Story): GuardInput {
  const date = addDays(`${month}-01`, Math.min(day, daysInMonth(month) - 1));
  const now = `${date}T${hour}:00Z`;
  const made = accounts.map(({ platform, timeZone, persons }, n) => {
    const today = localDayAt(Date.parse(now), timeZone);
    const from = fromOf(today);
    const items = persons.map(({ ends, ran, ...rest }, i) =>
      itemOf({
        ...rest,
        id: `p${i}`,
        endDay: ends === null ? null : addDays(today, ends),
        days: rowsOf([addDays(today, -ran), from].sort()[1] as string, today, rest.dailyMinor),
      }),
    );
    if (n === 0) {
      const { dailyMinor, ends, ran } = own;
      const first = [addDays(today, -ran), from].sort()[1] as string;
      const days = ran === 0 ? [] : rowsOf(first, today, dailyMinor);
      const status = ran === 0 ? 'paused' : 'active';
      const endDay = addDays(today, ends);
      items.push(itemOf({ id: 'c', ours: true, status, dailyMinor, endDay, days }));
    }
    const spend = items.flatMap(({ id, days }) =>
      days.slice(0, -1).map((row) => ({ itemId: id, day: row.day, minor: row.maxMinor })),
    );
    return accountOf({ id: `a${n}`, platform, timeZone, figuresReadAt: now, from, items, spend });
  });
  const { dailyMinor, ran, toMinor } = own;
  const action: ChangeAction =
    ran === 0
      ? { kind: 'set_status', objectId: 'c', planKey: null, status: 'active' }
      : { kind: 'set_budget', objectId: 'c', fromMinor: dailyMinor, toMinor };
  return {
    now,
    stopped: false,
    total: { limitMinor: LARGE, currency: 'EUR', rates: {} },
    funds: null,
    accounts: made,
    inFlight: [],
    changes: [changeOf('a0', action, { platform: accounts[0]?.platform as AdsPlatform, key: 'k' })],
    approved: [],
  };
}

/** What each account can cost and does spend in the three months after the raise. */
function monthsAfter(input: GuardInput, isGreedy: readonly boolean[]) {
  const [change] = input.changes as [GuardInput['changes'][0]];
  const start = firstDay(monthOf(input.now.slice(0, 10)));
  const firsts = [start];
  for (let n = 0; n < 4; n += 1) {
    const last = firsts.at(-1) as string;
    firsts.push(addDays(last, daysInMonth(monthOf(last))));
  }
  const after = input.accounts.map((account, n) => {
    const { platform, timeZone } = account;
    const at = { sentAt: input.now, confirmedAt: input.now, platform, timeZone };
    const today = localDayAt(Date.parse(input.now), timeZone);
    const items = account.items.map((one) => {
      const is = n === 0 && one.id === 'c' ? itemAfter(one, change.action, at) : one;
      const rows = new Map(is.days.map((row) => [row.day, row.maxMinor]));
      const spent = new Map<string, number>();
      const room: Room = { period: '', left: 0 };
      let total = 0;
      const last = firsts[4] as string;
      for (let day = today; day < last; day = addDays(day, 1)) {
        const runs = is.status === 'active' && (is.endDay === null || day <= is.endDay);
        const budget = Math.max(rows.get(day) ?? 0, runs ? (is.dailyMinor ?? 0) : 0);
        if (budget === 0) continue;
        rows.set(day, budget);
        if (!isGreedy[n]) continue;
        const left = (is.lifetimeLeftMinor ?? LARGE) - total;
        const minor = Math.min(left, Math.floor(greedy(platform, is, day, budget, room) / 1000));
        total += minor;
        spent.set(day, minor);
      }
      return { is, rows: [...rows], spent: [...spent] };
    });
    return { account, items };
  });
  const sumOf = (rows: [string, number][], holds: (day: string) => boolean) =>
    rows.reduce((sum, [day, minor]) => (holds(day) ? sum + minor : sum), 0);

  return firsts.slice(1, 4).map((first, k) => {
    const now = `${first}T12:00:00Z`;
    const from = fromOf(first);
    const accounts = after.map(({ account, items }) => ({
      ...account,
      figuresReadAt: now,
      from,
      items: items.map(({ is, rows, spent }) => ({
        ...is,
        days: rows
          .filter(([day]) => day >= from && day <= first)
          .map(([day, maxMinor]) => ({ day, maxMinor })),
        lifetimeLeftMinor:
          is.lifetimeLeftMinor && is.lifetimeLeftMinor - sumOf(spent, (day) => day < first),
      })),
      spend: items.flatMap(({ is, spent }) =>
        spent
          .filter(([day]) => day >= from && day < first)
          .map(([day, minor]) => ({ itemId: is.id, day, minor })),
      ),
    }));
    const costs = worstCase({ ...input, now, accounts });
    const next = firsts[k + 2] as string;
    const months = after.map(({ account: { id }, items }) => ({
      cost: costs[id]?.minor ?? Number.NaN,
      spent: items.reduce((sum, one) => sum + sumOf(one.spent, (d) => d >= first && d < next), 0),
    }));
    return { month: monthOf(first), months };
  });
}

describe('a raise that is allowed, and the three months after it', () => {
  it.each([
    [51, 'the account'],
    [52, 'the account'],
    [53, 'the account'],
    [54, 'the total'],
    [55, 'the total'],
    [56, 'the total'],
  ])(
    'no month passes the limit; by the next month as it is some do: 300 stories, seed %i, %s',
    async (seed, which) => {
      const isTotal = which === 'the total';
      const seen = { raised: 0, refused: 0, over: 0, exact: 0 };
      const overIn = new Set<string>();
      await fc.assert(
        fc.property(storyParts, (story) => {
          const open = told(story);
          const [said] = (story.isPlainEnough ? plainGuard : guardChanges)(open);
          const figures = said?.worstCase;
          // the last hours of a month that another account has left: nothing is raised then (Q41.118)
          if (!figures) return expectEqual(said?.reasons, ['total_cap']);
          const most = isTotal
            ? Math.max(figures.totalMinor, figures.totalNextMinor)
            : Math.max(figures.accountMinor, figures.accountNextMinor);
          const limit = most - story.less;
          const [first, ...rest] = open.accounts as [GuardAccount, ...GuardAccount[]];
          const input: GuardInput = isTotal
            ? { ...open, total: { ...open.total, limitMinor: limit } }
            : { ...open, accounts: [{ ...first, limitMinor: limit }, ...rest] };

          const [is] = guardChanges(input);
          const [plain] = plainGuard(input);
          const isAllowed = is?.verdict === 'allowed';
          // the rule only ever refuses more, for a cap of next month
          if (isAllowed) expectSame(plain?.verdict, 'allowed');
          if (!isAllowed) seen.refused += 1;
          if (plain?.verdict !== 'allowed') return;
          const months = monthsAfter(
            input,
            story.accounts.map(({ isGreedy }) => isGreedy),
          );
          const over = months.filter(({ months: all }) => {
            const counted = isTotal ? all : all.slice(0, 1);
            const sum = (key: 'cost' | 'spent') => counted.reduce((a, one) => a + one[key], 0);
            const isWithin = sum('cost') <= limit && sum('spent') <= limit;
            if (sum('cost') === limit) seen.exact += 1;
            return !isWithin;
          });
          if (isAllowed) {
            seen.raised += 1;
            if (over.length > 0) expect(over).toEqual([]);
          } else if (over.length > 0) {
            seen.over += 1;
            for (const { month } of over) overIn.add(month);
          }
        }),
        { numRuns: 300, seed },
      );
      expect(seen.raised).toBeGreaterThan(100);
      expect(seen.refused).toBeGreaterThan(40);
      expect(seen.over).toBeGreaterThan(0);
      expect(seen.exact).toBeGreaterThan(4);
      expect([...overIn].some((month) => month.endsWith('-03'))).toBe(true);
    },
  );
});

// ---------- where the rule has nothing to say ----------

describe('campaigns that end at most 35 days ahead', () => {
  it.each([61, 62, 63, 64])('are judged as before: 300 inputs, seed %i', async (seed) => {
    let allowed = 0;
    await fc.assert(
      fc.property(guardInput(), (made) => {
        const accounts = made.accounts.map((account) => {
          const last = addDays(localDayAt(Date.parse(made.now), account.timeZone), 35);
          const items = account.items.map((one) => ({ ...one, endDay: one.endDay ?? last }));
          const isRead = account.origin === 'managed' || account.figuresReadAt !== null;
          return { ...account, items, figuresReadAt: isRead ? account.figuresReadAt : made.now };
        });
        const input = { ...made, accounts };
        const verdicts = guardChanges(input);
        expectSame(JSON.stringify(verdicts), JSON.stringify(plainGuard(input)));
        if (verdicts.some(({ verdict }) => verdict === 'allowed')) allowed += 1;
      }),
      { numRuns: 300, seed },
    );
    expect(allowed).toBeGreaterThan(100);
  });
});

describe('a change that makes the real next month dearer', () => {
  /**
   * Ours, 1,000 a day without an end day, begun on 31 January: this month costs the rule of one day before the
   * change and after it, so only next month can show what the change does.
   */
  const judged = (platform: AdsPlatform, now: string, action: ChangeAction, limitMinor: number) => {
    const days = [{ day: '2027-01-31', maxMinor: 1000 }];
    const items = [itemOf({ id: 'c', ours: true, days })];
    const input: GuardInput = {
      now,
      stopped: false,
      total: { limitMinor: LARGE, currency: 'EUR', rates: {} },
      funds: null,
      accounts: [accountOf({ platform, figuresReadAt: now, limitMinor, items })],
      inFlight: [],
      changes: [changeOf('acc', action, { platform })],
      approved: [],
    };
    return [guardChanges(input), plainGuard(input)].map(([said]) =>
      [said?.verdict, ...(said?.reasons ?? []), said?.worstCase?.accountNextMinor].join(' '),
    );
  };

  it('is raising, though the dearest month counted before it: a first end day at Meta', () => {
    // February: 29,750 without an end day, 30,750 with one (Q41.115, E2)
    const end = { kind: 'set_end_day', objectId: 'c', fromDay: null, toDay: '2027-02-20' } as const;
    expect(judged('meta', '2027-01-31T12:00:00Z', end, 34_000)).toEqual([
      'refused next_month_cap 35000',
      'allowed 30750',
    ]);
    expect(judged('meta', '2027-01-31T12:00:00Z', end, 35_000)[0]).toBe('allowed 35000');
  });
});

describe('what raises nothing', () => {
  it('is allowed, whatever was never read and however long a campaign runs: 300 inputs', async () => {
    let seen = 0;
    await fc.assert(
      fc.property(guardInput(), (made) => {
        const accounts = made.accounts.map((account) => ({
          ...account,
          mode: 'automatic' as const,
          limitMinor: 0,
          figuresReadAt: null,
          items: account.items.map((one) => ({ ...one, endDay: null })),
        }));
        const pauses = accounts.flatMap(({ id, platform, items }) =>
          items
            .filter(({ ours }) => ours)
            .map(({ id: objectId }) => {
              const planKey = null;
              const pause = { kind: 'set_status', objectId, planKey, status: 'paused' } as const;
              return changeOf(id, pause, { platform });
            }),
        );
        for (const { verdict } of guardChanges({ ...made, accounts, changes: pauses })) {
          expectSame(verdict, 'allowed');
          seen += 1;
        }
      }),
      { numRuns: 300, seed: 65 },
    );
    expect(seen).toBeGreaterThan(300);
  });

  it('a start is refused while any connected account was never read, a managed one refuses nothing', () => {
    const start = { kind: 'set_status', objectId: 'c', planKey: null, status: 'active' } as const;
    const now = '2027-01-20T12:00:00Z';
    const own = accountOf({
      figuresReadAt: now,
      items: [itemOf({ id: 'c', ours: true, status: 'paused', endDay: '2027-02-10' })],
    });
    const other = (
      origin: GuardAccount['origin'],
      figuresReadAt: string | null,
      items: GuardItem[] = [],
    ) =>
      guardChanges({
        now,
        stopped: false,
        total: { limitMinor: LARGE, currency: 'EUR', rates: {} },
        funds: { receivedMinor: 0, currency: 'EUR' },
        accounts: [own, accountOf({ id: 'other', origin, figuresReadAt, items })],
        inFlight: [],
        changes: [changeOf('acc', start)],
        approved: [],
      }).map(({ verdict, reasons }) => [verdict, ...reasons].join(' '));
    expect(other('connected', null)).toEqual(['refused no_figures']);
    // idle, and read long ago: nothing ran since, as far as anybody knows (Q41.118)
    expect(other('connected', iso(Date.parse(now) - 72 * HOUR))).toEqual(['allowed']);
    expect(other('managed', null)).toEqual(['allowed']);
    // but not when a campaign runs there of which nobody saw the start; one that was over before January may stay
    const old = iso(Date.parse(now) - 25 * HOUR);
    expect(other('connected', old, [itemOf({})])).toEqual(['refused no_figures']);
    expect(other('connected', now, [itemOf({})])).toEqual(['allowed']);
    expect(other('connected', old, [itemOf({ endDay: '2026-12-31' })])).toEqual(['allowed']);
  });
});
