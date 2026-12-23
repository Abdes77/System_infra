// @vitest-environment node
// A budget sent again, or an end day sent again, never makes the worst case lower (Q41.112; docs/DECISIONS.md,
// TADKS15B): the platform may start the month or the week anew on it, or not.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, localDayAt, weekStart } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { ChangeAction } from '../src/change.ts';
import { worstCase } from '../src/funds.ts';
import type { GuardAccount, GuardItem } from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import type { AdsPlatform } from '../src/model.ts';
import type { SpendInput } from '../src/spend.ts';
import { referenceItemAfter } from './reference/spend.ts';
import { expectStrictEqual } from './same.ts';
import { iso, madeAccount, PLATFORMS, withItem } from './spend-items.ts';

const costOf = (input: SpendInput) =>
  worstCase({
    ...input,
    stopped: false,
    total: { limitMinor: null, currency: 'USD', rates: {} },
    funds: null,
  }).acc;

/**
 * Two budgets over 0 in one week, and `since` is null or before it: a change that nothing shows, so the week has
 * the day rule alone (Q41.111, 4b). `itemAfter` never leaves such an item, and after it there is a `since`, or
 * the row of today holds the budget of the other days.
 */
function hidesAChange(platform: AdsPlatform, { days, since }: GuardItem): boolean {
  const { period } = CAPABILITIES[platform].spend;
  if (period.kind !== 'week') return false;
  const seen = new Map<string, number>();
  for (const { day, maxMinor } of days) {
    if (maxMinor === 0) continue;
    const week = weekStart(day, period.startsOn);
    if (since !== null && since.day >= week) continue;
    if ((seen.get(week) ?? maxMinor) !== maxMinor) return true;
    seen.set(week, maxMinor);
  }
  return false;
}

/** What it costs before and after the same is sent again. */
async function check(platform: AdsPlatform, seed: number, again: 'budget' | 'end day') {
  let [asked, dearer] = [0, 0];
  const made = fc.record({
    made: madeAccount(platform),
    // confirmed now, sent some minutes or days ago
    minutes: fc.constantFrom(0, 0, 0, 20, 1440, 4320),
  });
  await fc.assert(
    fc.property(made, ({ made: { input, account, today }, minutes }) => {
      const item = account.items[0] as GuardItem;
      fc.pre(!hidesAChange(platform, item));
      fc.pre(again === 'budget' ? item.dailyMinor !== null : item.endDay !== null);
      const action: ChangeAction =
        again === 'budget'
          ? { kind: 'set_budget', objectId: 'c', fromMinor: 0, toMinor: item.dailyMinor as number }
          : { kind: 'set_end_day', objectId: 'c', fromDay: null, toDay: item.endDay as string };
      const at = {
        sentAt: iso(Date.parse(input.now) - minutes * 60_000),
        confirmedAt: input.now,
        platform,
        timeZone: account.timeZone,
      };
      const sent = itemAfter(item, action, at);
      expectStrictEqual(sent, referenceItemAfter(item, action, at));
      const [was, is] = [costOf(input), costOf(withItem(input, sent))];
      asked += 1;
      if (is === null || is === undefined) return;
      if (was === null || was === undefined) throw new Error(`a cost for what had none, ${today}`);
      if (is.minor > was.minor) dearer += 1;
      const isLower =
        is.minor < was.minor ||
        is.nextMinor < was.nextMinor ||
        is.untilEndMinor < was.untilEndMinor;
      if (isLower) expect(is).toEqual(was);
    }),
    { numRuns: 500, seed },
  );
  expect(asked).toBe(500);
  return dearer;
}

describe.each(PLATFORMS)('%s: sent again it never costs less', (platform) => {
  it.each([1, 2])('the budget it has: 500 accounts (%i)', async (seed) => {
    await check(platform, seed, 'budget');
  });

  it.each([3, 4])('the end day it has: 500 accounts (%i)', async (seed) => {
    const dearer = await check(platform, seed, 'end day');
    // only Google starts anew on it (Q41.111, 5c)
    if (platform === 'google') expect(dearer).toBeGreaterThan(50);
  });
});

it('Google: the same end day on every later day of a month', () => {
  // 1,000 a day since 1 January, an even month of 30,400. On day c the 2,000 of the day and the day before can
  // still come, and the month anew after them: whatever was read before, at least what an even month spent and
  // 1,000 for each day left
  const item: GuardItem = {
    id: 'c',
    ours: true,
    status: 'active',
    dailyMinor: 1000,
    lifetimeLeftMinor: null,
    endDay: '2027-02-10',
    days: Array.from({ length: 31 }, (_, n) => ({
      day: addDays('2027-01-01', n),
      maxMinor: 1000,
    })),
    since: null,
    edits: [],
  };
  for (let c = 3; c <= 31; c += 1) {
    const now = `${addDays('2027-01-01', c - 1)}T12:00:00Z`;
    expect(localDayAt(Date.parse(now), 'UTC')).toBe(now.slice(0, 10));
    const days = item.days.slice(0, c);
    const spend = days.slice(0, c - 2).map(({ day }) => ({ itemId: 'c', day, minor: 1000 }));
    const sent = itemAfter(
      { ...item, days },
      { kind: 'set_end_day', objectId: 'c', fromDay: null, toDay: '2027-02-10' },
      { sentAt: now, confirmedAt: now, platform: 'google', timeZone: 'UTC' },
    );
    const account: GuardAccount = {
      id: 'acc',
      platform: 'google',
      origin: 'managed',
      currency: 'USD',
      timeZone: 'UTC',
      mode: 'automatic',
      stopped: false,
      limitMinor: null,
      figuresReadAt: now,
      from: '2027-01-01',
      spend,
      spentBeforeMinor: 0,
      items: [sent],
    };
    const cost = costOf({ now, accounts: [account], inFlight: [] });
    // anew: read, 2,000 for the day before, 2,000 for the day, 1,000 for each day left; by the day rule at most
    // 2,000 for each day that is not settled
    const anew = (c - 2) * 1000 + 2000 + 2000 + (32 - c) * 1000;
    const byDay = (c - 2) * 1000 + 2000 * (33 - c);
    expect(cost?.minor).toBeGreaterThanOrEqual(Math.max(30_400, Math.min(anew, byDay)));
    expect(cost?.minor).toBeLessThanOrEqual(byDay);
  }
});
