// @vitest-environment node
// `itemAfter` (Q41.112): every fixed case, what a moved end day does where, changes over midnight into a
// new week or month, and that it agrees with the reference.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ChangeAction } from '../src/change.ts';
import type { GuardAccount, GuardItem } from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import type { AdsPlatform } from '../src/model.ts';
import { referenceItemAfter } from './reference/spend.ts';
import { runItemAfter } from './run/spend.ts';
import { expectStrictEqual } from './same.ts';
import {
  budget,
  changeInFlight,
  costOf,
  iso,
  madeAccount,
  PLATFORMS,
  plain,
  rowsOf,
} from './spend-items.ts';

runItemAfter(itemAfter);

const NOON = '2027-01-13T12:00:00Z';
const at = (platform: AdsPlatform, sentAt = NOON, confirmedAt = sentAt) => ({
  sentAt,
  confirmedAt,
  platform,
  timeZone: 'UTC',
});
const itemWith = (changed: Partial<GuardItem>): GuardItem => {
  const [account] = plain('google', NOON, changed).accounts as [GuardAccount];
  return account.items[0] as GuardItem;
};
const move: ChangeAction = {
  kind: 'set_end_day',
  objectId: 'c',
  fromDay: '2027-02-10',
  toDay: '2027-02-12',
};
const budgetTo = (toMinor: number): ChangeAction => ({
  kind: 'set_budget',
  objectId: 'c',
  fromMinor: 1000,
  toMinor,
});

describe('a moved end day', () => {
  const since = { day: '2027-01-05', previousMaxMinor: 700 };
  const days = rowsOf('2027-01-12', '2027-01-13', 1000);
  const edits = ['2027-01-13T09:00:00Z'];

  it('writes `since` with `endDayMoved` at Google, and no edit', () => {
    const before = itemWith({ since, days, edits });
    expect(itemAfter(before, move, at('google'))).toStrictEqual({
      ...before,
      endDay: '2027-02-12',
      since: { day: '2027-01-13', previousMaxMinor: 1000, endDayMoved: true },
    });
  });

  it.each(PLATFORMS.filter((p) => p !== 'google'))('changes only the end day at %s', (platform) => {
    const before = itemWith({ since, days, edits });
    expect(itemAfter(before, move, at(platform))).toStrictEqual({
      ...before,
      endDay: '2027-02-12',
    });
  });

  it.each(PLATFORMS)('a budget change after it leaves no `endDayMoved` at %s', (platform) => {
    const before = itemWith({ since: { ...since, day: '2027-01-13', endDayMoved: true }, days });
    // the row of the day is higher than the 700 of the `since` that was there
    expect(itemAfter(before, budgetTo(900), at(platform)).since).toStrictEqual({
      day: '2027-01-13',
      previousMaxMinor: 1000,
    });
  });
});

describe('a change that works on another day', () => {
  // [platform, sent, confirmed, day, previousMaxMinor]; 1,000 raised to 2,000
  it.each<[AdsPlatform, string, string, string, number]>([
    // Sunday the 17th begins a week at Meta and TikTok: all 7 days are left, so nothing is added
    ['meta', '2027-01-16T23:50:00Z', '2027-01-16T23:50:00Z', '2027-01-17', 1000],
    ['tiktok', '2027-01-16T23:50:00Z', '2027-01-16T23:50:00Z', '2027-01-17', 1000],
    // LinkedIn's week goes on until Monday: x = 1,000, 2,000 x 1 / 2 more
    ['linkedin', '2027-01-16T23:50:00Z', '2027-01-16T23:50:00Z', '2027-01-17', 2000],
    ['linkedin', '2027-01-17T23:50:00Z', '2027-01-17T23:50:00Z', '2027-01-18', 1000],
    // from Friday to Tuesday: two days of the new week are over, 2,000 x 2 / 1.75 = 2,285.7 more
    ['meta', '2027-01-15T12:00:00Z', '2027-01-19T12:00:00Z', '2027-01-19', 3286],
    // three days within a month
    ['microsoft', '2027-01-12T12:00:00Z', '2027-01-15T12:00:00Z', '2027-01-15', 4000],
    // February has 28 days, Google counts 30.4: from the 2nd 27 are left, 2,000 x 3.4 / 2 more
    ['google', '2027-01-31T12:00:00Z', '2027-02-02T12:00:00Z', '2027-02-02', 4400],
  ])('%s, sent %s, confirmed %s', (platform, sent, confirmed, day, previousMaxMinor) => {
    const after = itemAfter(itemWith({}), budgetTo(2000), at(platform, sent, confirmed));
    expect(after.since).toStrictEqual({ day, previousMaxMinor });
    expect(after.days).toStrictEqual(rowsOf(sent.slice(0, 10), day, 2000));
  });

  it('Google: may have worked on the first of a month of 31 days (stricter than the text)', () => {
    const before = itemWith({ dailyMinor: 100, endDay: '2027-04-10' });
    const sent = '2027-02-28T12:00:00Z';
    const now = '2027-03-02T12:00:00Z';
    const after = itemAfter(before, budgetTo(1000), at('google', sent, now));
    // x = 31,000 - 30,000 = 1,000, not 30,400 - 30,000 = 400: 100 + 1,000 x 1 / 2
    expect(after.since).toStrictEqual({ day: '2027-03-02', previousMaxMinor: 600 });
    // Nothing was spent on 1 March. Had the change worked then, 31,000 could still come in the 30 days from
    // the 2nd. It may also have worked late on the 2nd: 2 x 1,000 and 30 days (Q41.111, 5c).
    const input = plain('google', '2027-03-03T12:00:00Z', after, {
      from: '2027-03-01',
      to: '2027-03-01',
      minor: 0,
    });
    expect(costOf(input, 'this')).toBe(32_000n);
  });

  it('never works before it was sent', () => {
    const after = itemAfter(
      itemWith({}),
      budgetTo(2000),
      at('google', '2027-01-15T12:00:00Z', '2027-01-13T12:00:00Z'),
    );
    expect(after.since?.day).toBe('2027-01-15');
    expect(after.days).toStrictEqual(rowsOf('2027-01-15', '2027-01-15', 2000));
  });
});

describe('what does not hold', () => {
  it('a budget below 0 and a row without an amount count as nothing in `days`', () => {
    const start: ChangeAction = {
      kind: 'set_status',
      objectId: 'c',
      planKey: null,
      status: 'active',
    };
    const nothing = [{ day: '2027-01-13', maxMinor: 0 }];
    const days = [{ day: '2027-01-13' }] as GuardItem['days'];
    const below = { status: 'active' as const, dailyMinor: -5 };
    expect(itemAfter(itemWith({ ...below, days: [] }), start, at('google')).days).toEqual(nothing);
    expect(itemAfter(itemWith({ ...below, days }), start, at('google')).days).toEqual(nothing);
  });

  it.each([
    ['an instant', { ...at('google'), sentAt: 'noon' }, budgetTo(1)],
    ['a zone', { ...at('google'), timeZone: 'Europe/Nowhere' }, budgetTo(1)],
    ['an amount', at('google'), budgetTo(1.5)],
  ])('throws for what is no %s', (_name, when, action) => {
    expect(() => itemAfter(itemWith({}), action, when)).toThrow(RangeError);
  });
});

describe.each(PLATFORMS)('generated changes at %s', (platform) => {
  it('agree with the reference; `previousMaxMinor` never falls on one day', async () => {
    const made = madeAccount(platform).chain((m) =>
      fc.record({
        m: fc.constant(m),
        first: changeInFlight(platform, m.today),
        second: changeInFlight(platform, m.today),
        minutes: fc.constantFrom(0, 0, 5, 1440, 4320),
        status: fc.constantFrom('active' as const, 'paused' as const, 'removed' as const),
        now: budget,
      }),
    );
    await fc.assert(
      fc.property(made, ({ m, first, second, minutes, status, now }) => {
        let item: GuardItem = { ...(m.account.items[0] as GuardItem), status, dailyMinor: now };
        const when = {
          sentAt: iso(Date.parse(m.input.now) - minutes * 60_000),
          confirmedAt: m.input.now,
          platform,
          timeZone: m.account.timeZone,
        };
        for (const { action } of [first, second]) {
          const after = itemAfter(item, action, when);
          expectStrictEqual(after, referenceItemAfter(item, action, when));
          if (after.since !== null && after.since.day === item.since?.day) {
            const { previousMaxMinor } = after.since;
            expect(previousMaxMinor).toBeGreaterThanOrEqual(item.since.previousMaxMinor);
          }
          item = after;
        }
      }),
      { numRuns: 120, seed: 21 },
    );
  });
});
