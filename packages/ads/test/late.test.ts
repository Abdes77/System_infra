// @vitest-environment node
// A change may be up to 60 minutes on its way to the platform, counted from its verdict (Q41.110, decision 30).
// The simulated platform never spends more by the end of this month or of the next than the worst case with the
// change in flight says at any moment on that way (Q41.113), nor more than the guard said at the sending (Q41.119),
// and both were passed by the rules of before, which counted no way. The budgets and the funded day agree with the
// guard in the last two hours of a day (Q41.124, Q41.125).
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fundedUntil, largestBudget } from '../src/budget.ts';
import { addDays } from '../src/calendar.ts';
import type { GuardAccount, GuardItem } from '../src/guard.ts';
import type { AdsPlatform } from '../src/model.ts';
import {
  afterChange,
  answerTo,
  budgetChange,
  endDayChange,
  everyBudget,
  jumpState,
  moneyAgainst,
  type StateInput,
  smallState,
} from './budget-inputs.ts';
import { changeOf, createOf } from './guard-inputs.ts';
import { iso, PLATFORMS } from './spend-items.ts';
import { type LateStory, latePair, lateStory, tellLate } from './story-raise.ts';

/** All stories of a seed, told and added up; `inFlight` and `judged` are the stories above. */
async function tellAll(
  platform: AdsPlatform,
  stories: fc.Arbitrary<LateStory>,
  { numRuns, seed, isOld = false }: { numRuns: number; seed: number; isOld?: boolean },
) {
  const sum = { sent: 0, nearEnd: 0, looks: 0, verdicts: 0, unknown: 0, inFlight: 0, judged: 0 };
  const above: string[] = [];
  for (const made of await fc.sample(stories, { numRuns, seed })) {
    const told = tellLate(platform, made, isOld);
    for (const key of ['sent', 'nearEnd', 'looks', 'verdicts', 'unknown'] as const) {
      sum[key] += told[key];
    }
    if (told.aboveInFlight.length > 0) sum.inFlight += 1;
    if (told.aboveJudged.length > 0) sum.judged += 1;
    const lines = [...told.aboveInFlight, ...told.aboveJudged];
    if (lines.length > 0 && above.length < 3) {
      above.push(`${JSON.stringify(made)}: ${lines.join('; ')}`);
    }
  }
  return { ...sum, above };
}

describe.each(PLATFORMS)('%s never spends more than was said at the sending', (platform) => {
  it.each([1, 2, 3, 4])('in 250 stories of one to three changes (%i)', async (seed) => {
    const told = await tellAll(platform, lateStory, { numRuns: 250, seed });
    expect(told.above).toEqual([]);
    expect(told.unknown).toBe(0);
    expect(told.verdicts).toBeGreaterThan(250);
    expect(told.looks).toBeGreaterThan(2 * told.verdicts);
    // in the last 150 minutes of a week or a month
    expect(told.nearEnd).toBeGreaterThan(told.sent / 2);
  });

  it('nor in 250 with two changes on their way together, arriving in any order', async () => {
    const told = await tellAll(platform, latePair, { numRuns: 250, seed: 5 });
    expect(told.above).toEqual([]);
    expect(told.unknown).toBe(0);
    expect(told.nearEnd).toBeGreaterThan(told.sent / 2);
  });
});

describe('the stories find the rules of before', () => {
  it.each(PLATFORMS)('%s: a change taken as already there', async (platform) => {
    const told = await tellAll(platform, lateStory, { numRuns: 250, seed: 7, isOld: true });
    expect(told.judged).toBeGreaterThan(0);
    // at the other two a change in flight has the rule of a single day alone
    if (platform !== 'tiktok' && platform !== 'linkedin') {
      expect(told.inFlight).toBeGreaterThan(0);
    } else expect(told.inFlight).toBe(0);
  });
});

// ---------- budgets and funds in the last two hours of a day ----------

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
        // the move can raise nothing with a higher daily budget only, with a lifetime budget (budget-search.test.ts)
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
