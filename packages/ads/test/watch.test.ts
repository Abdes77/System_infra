// @vitest-environment node
// The watchdog (Q41.123): the fixed cases, and what holds of every input: the order says nothing, an account
// without anything of ours running is never paused, and more known spending never makes a verdict milder.
// Broken data (Q41.116): it never throws, pauses the account that cannot be read, and takes a limit that is none
// as passed.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, dayStart, daysBetween } from '../src/calendar.ts';
import type { GuardAccount, GuardInput } from '../src/guard.ts';
import { type WatchVerdict, watchSpend } from '../src/watch.ts';
import { broken, deepFreeze, shuffled } from './guard-inputs.ts';
import { runWatchSpend, watchCases } from './run/guard.ts';
import { expectEqual, expectSame } from './same.ts';
import { runsOurs, sum, todayOf, watchInput } from './watch-inputs.ts';

runWatchSpend(watchSpend);

const seeds = fc.integer({ min: 1, max: 1 << 30 });
const textOf = (input: GuardInput): string => JSON.stringify(watchSpend(input));

/** The higher, the stricter. */
const RANK = { ok: 0, near: 1, pause: 2 };

/** `minor` more is known of an item on a day. */
function withMore(input: GuardInput, accountId: string, row: GuardAccount['spend'][0]): GuardInput {
  const accounts = input.accounts.map((account) => {
    if (account.id !== accountId) return account;
    const isIt = (s: typeof row) => s.itemId === row.itemId && s.day === row.day;
    const known = sum(account.spend.filter(isIt).map((s) => s.minor));
    const others = account.spend.filter((s) => !isIt(s));
    return { ...account, spend: [...others, { ...row, minor: known + row.minor }] };
  });
  return { ...input, accounts };
}

const amounts = fc.oneof(fc.integer({ min: 1, max: 20 }), fc.integer({ min: 1, max: 100_000 }));

/** `minor` more spent in one of the accounts on some day up to its today. */
function spendingMore(input: GuardInput, pick: number, minor: number): GuardInput {
  const account = input.accounts[pick % input.accounts.length] as GuardAccount;
  const today = todayOf(input, account);
  const daysAgo = (pick >>> 8) % (daysBetween(account.from, today) + 1);
  // In another currency than the total the two roundings can differ by one unit when what could come turns
  // into what is known (the last test here), so there it is spent by an item that has no budget and from
  // which nothing could come.
  const itemId = account.currency === 'USD' && pick % 5 > 0 ? 'c' : 'gone';
  return withMore(input, account.id, { itemId, day: addDays(today, -daysAgo), minor });
}

describe('every input', () => {
  // one property for all of it, because making an input and asking for its verdicts is what takes the time
  it.each([1, 2, 3, 4])(
    'any order gives the same bytes, nothing of ours is no pause, more spent is not milder: 500, seed %i',
    async (seed) => {
      const seen = new Set<string>();
      let stricter = 0;
      await fc.assert(
        fc.property(watchInput, seeds, amounts, (input, pick, minor) => {
          const before = JSON.stringify(input);
          const verdicts = watchSpend(deepFreeze(input));
          expectSame(JSON.stringify(input), before);
          expectSame(textOf(shuffled(input, pick)), JSON.stringify(verdicts));

          expectEqual(
            verdicts.map((v) => v.accountId),
            input.accounts.map((a) => a.id).sort(),
          );
          const after = watchSpend(spendingMore(input, pick, minor));
          const wrong = verdicts.filter((was, i) => {
            const is = after[i] as WatchVerdict;
            seen.add(was.cause ?? `${was.verdict} ${was.nextCheckMinutes}`);
            if (RANK[is.verdict] > RANK[was.verdict]) stricter += 1;
            const account = input.accounts.find(({ id }) => id === was.accountId) as GuardAccount;
            const isPause = was.verdict === 'pause';
            const isMilder = RANK[is.verdict] < RANK[was.verdict];
            const isLater = is.nextCheckMinutes > was.nextCheckMinutes;
            const isIdle = isPause && !runsOurs(input, account);
            return isPause !== (was.cause !== null) || isMilder || isLater || isIdle;
          });
          expectEqual(wrong, []);
        }),
        { numRuns: 500, seed },
      );
      expect([...seen].sort()).toEqual(
        ['blind', 'funds', 'limit', 'near 15', 'ok 180', 'ok 60', 'total'].sort(),
      );
      expect(stricter).toBeGreaterThan(20);
    },
  );
});

describe('a day that comes twice', () => {
  // In St. John's the clock went back at 00:01 on 7 November 2010 to 23:01 on the 6th, so at 23:15 the 7th had
  // begun already. Midnight came at 02:30 UTC for the first time.
  it('counts from its first midnight on', () => {
    const { input } = watchCases.find(
      (c) => c.name === 'Known 45,000 at noon',
    ) as (typeof watchCases)[0];
    expect(new Date(dayStart('2010-11-07', 'America/St_Johns')).toISOString()).toBe(
      '2010-11-07T02:30:00.000Z',
    );
    const at = (now: string) => {
      const accounts = input.accounts.map((account) => ({
        ...account,
        timeZone: 'America/St_Johns',
        figuresReadAt: now,
        from: '2010-11-01',
        spend: [],
        items: account.items.map((item) => ({ ...item, endDay: '2010-11-20', days: [] })),
      }));
      // over the total of 1, so what can come in 15 minutes, 60 of a pause on its way and the 30 until it works
      const total = { ...input.total, limitMinor: 1 };
      return watchSpend({ ...input, now, accounts, total }).map((v) => v.couldComeMinor);
    };
    expect(at('2010-11-07T00:44:59Z')).toEqual([2000]);
    expect(at('2010-11-07T00:45:00Z')).toEqual([4000]);
    // 02:45 UTC is 23:15 on the 6th once more
    expect(at('2010-11-07T02:00:00Z')).toEqual([4000]);
  });
});

describe('more known spending', () => {
  // Q41.123 converts known and what could come each by itself, so their sum hangs on how it is divided,
  // by one minor unit of the total at most, and is never lower than the sum converted once.
  it('can round one unit lower in another currency, never below the exact sum', () => {
    const name = 'The total in dollars, an account in euros, fits exactly';
    const { input } = watchCases.find((c) => c.name === name) as (typeof watchCases)[0];
    const readToday = (minor: number) => {
      const accounts = input.accounts.map((account) => ({
        ...account,
        spend: account.spend.map((s) => (s.day === '2027-01-20' ? { ...s, minor } : s)),
      }));
      return watchSpend({ ...input, accounts }).map((v) => [v.verdict, v.knownMinor]);
    };
    // 44,999 x 1.1 = 49,498.9, up 49,499; 1,101 x 1.1 = 1,211.1, up 1,212: 50,711 of 50,710
    expect(readToday(899)).toEqual([['pause', 44_999]]);
    // 49,500 + 1,210 = 50,710, and so is 46,100 x 1.1
    expect(readToday(900)).toEqual([['near', 45_000]]);
  });
});

// ---------- broken data ----------

const breaks: ((account: GuardAccount) => Partial<GuardAccount>)[] = [
  () => ({ timeZone: 'nowhere' }),
  () => ({ from: 'no day' }),
  () => ({ from: '2099-01-01' }),
  () => ({ figuresReadAt: 'never' }),
  () => ({ limitMinor: Number.NaN }),
  () => ({ spentBeforeMinor: -1 }),
  ({ items }) => ({ items: [...items, ...items] }),
  ({ items }) => ({ items: items.map((item) => ({ ...item, dailyMinor: 0.5 })) }),
  ({ items }) => ({ items: items.map((item) => ({ ...item, endDay: '2027-02-30' })) }),
  () => ({ spend: [{ itemId: 'c', day: '2027-13-01', minor: 1 }] }),
];

describe('broken data', () => {
  // both in one property, because making an input is a good part of the time
  it.each([5, 6, 7, 8])(
    'one value: nothing throws; one account: it is paused, and the total of all: 500 inputs, seed %i',
    async (seed) => {
      let others = 0;
      await fc.assert(
        fc.property(watchInput, seeds, seeds, (input, pick, which) => {
          const one = deepFreeze(broken(input, pick, which));
          expectSame(textOf(shuffled(one, pick)), textOf(one));

          const [first, ...rest] = input.accounts as [GuardAccount, ...GuardAccount[]];
          const bad = { ...first, ...breaks[pick % breaks.length]?.(first) };
          const answers = watchSpend({ ...input, accounts: [bad, ...rest] });
          const verdicts = rest.map((account) => (runsOurs(input, account) ? 'pause' : 'near'));
          expectEqual(
            answers.map(({ verdict }) => verdict),
            ['pause', ...verdicts],
          );
          expectEqual(answers[0], {
            accountId: first.id,
            verdict: 'pause',
            cause: 'blind',
            knownMinor: 0,
            couldComeMinor: 0,
            nextCheckMinutes: 15,
          });
          others += rest.length;
        }),
        { numRuns: 500, seed },
      );
      expect(others).toBeGreaterThan(300);
    },
  );
});

describe('a sum outside the safe integers', () => {
  // 1,700 campaigns at Google with 10^11 a day: each can cost 12 x 2 x 10^11 from the 20th to the 31st and 30.4 x
  // 10^11 in February, 5.44 x 10^12 up to its end day, together 9.248 x 10^15. The largest is 9.007 x 10^15.
  it('pauses the account as malformed', () => {
    const { input } = watchCases.find(
      (c) => c.name === 'Known 45,000 at noon',
    ) as (typeof watchCases)[0];
    const accounts = input.accounts.map((account) => ({
      ...account,
      items: Array.from({ length: 1700 }, (_, n) => ({
        ...(account.items[0] as GuardAccount['items'][0]),
        id: `c${n}`,
        dailyMinor: 100_000_000_000,
        endDay: '2027-02-28',
      })),
    }));
    expect(watchSpend({ ...input, accounts })).toEqual([
      {
        accountId: 'acc',
        verdict: 'pause',
        cause: 'blind',
        knownMinor: 0,
        couldComeMinor: 0,
        nextCheckMinutes: 15,
      },
    ]);
  });
});

describe('a limit that is no whole number from 0 up', () => {
  const one = watchCases.find(
    ({ name }) => name === 'Known 45,000 at noon',
  ) as (typeof watchCases)[0];
  const { input } = one;

  // `x > NaN` is false: compared that way, a broken limit would let everything pass
  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2 ** 53, 0.5, -1])(
    '%s is over',
    (minor) => {
      const total = watchSpend({ ...input, total: { ...input.total, limitMinor: minor } });
      expect(total.map(({ cause }) => cause)).toEqual(['total']);
      const funds = watchSpend({ ...input, funds: { receivedMinor: minor, currency: 'USD' } });
      expect(funds.map(({ cause }) => cause)).toEqual(['funds']);
    },
  );
});
