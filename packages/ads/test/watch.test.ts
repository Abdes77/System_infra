// @vitest-environment node
// The watchdog (Q41.123): the fixed cases, and what holds of every input: the order says nothing, an account
// without anything of ours running is never paused, and more known spending never makes a verdict milder.
// Broken data are in `watch-broken.test.ts`.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, dayStart, daysBetween } from '../src/calendar.ts';
import type { GuardAccount, GuardInput } from '../src/guard.ts';
import { type WatchVerdict, watchSpend } from '../src/watch.ts';
import { deepFreeze, shuffled } from './guard-inputs.ts';
import { runWatchSpend, watchCases } from './run/guard.ts';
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
          expect(JSON.stringify(input)).toBe(before);
          expect(textOf(shuffled(input, pick))).toBe(JSON.stringify(verdicts));

          expect(verdicts.map((v) => v.accountId)).toEqual(input.accounts.map((a) => a.id).sort());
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
          expect(wrong).toEqual([]);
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
      // over the total of 1, so what can come in 15 minutes and the 30 of a pause
      const total = { ...input.total, limitMinor: 1 };
      return watchSpend({ ...input, now, accounts, total }).map((v) => v.couldComeMinor);
    };
    expect(at('2010-11-07T01:44:59Z')).toEqual([2000]);
    expect(at('2010-11-07T01:45:00Z')).toEqual([4000]);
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
