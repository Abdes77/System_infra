// @vitest-environment node
// The simulated platform never spends more by the end of this month or of the next than the worst case said, told in
// stories: whatever is changed, and however late it works (Q41.111, 4c to 5d; Q41.112; docs/DECISIONS.md, TADKS15B);
// a change up to 60 minutes on its way to the platform, counted from its verdict (Q41.110, decision 30), at any moment
// on that way (Q41.113) and as the guard said at the sending (Q41.119). The rules of before are found by both. A
// budget or an end day sent again never makes the worst case lower (Q41.112): the platform may start the month or the
// week anew on it, or not. In one file, because each file has to get quick by itself. The budgets and the funded day of
// those 60 minutes are in `budget-search.test.ts`.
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
import { deepFreeze } from './guard-inputs.ts';
import { referenceItemAfter } from './reference/spend.ts';
import { expectStrictEqual } from './same.ts';
import { drive, outcomes } from './simulate/driver.ts';
import { iso, madeAccount, PLATFORMS, withItem } from './spend-items.ts';
import {
  type Before,
  type LateStory,
  latePair,
  lateStory,
  type Story,
  sentAgain,
  story,
  tell,
  tellLate,
} from './story-raise.ts';

const samples = new Map<object, Map<string, Promise<readonly unknown[]>>>();

/** The stories of a seed, drawn once: they are the same for every platform, and frozen, so that telling changes none. */
function drawn<T>(stories: fc.Arbitrary<T>, numRuns: number, seed: number): Promise<readonly T[]> {
  const ofStories = samples.get(stories) ?? new Map<string, Promise<readonly unknown[]>>();
  samples.set(stories, ofStories);
  const key = `${numRuns} of ${seed}`;
  const made = ofStories.get(key) ?? fc.sample(stories, { numRuns, seed }).then(deepFreeze);
  ofStories.set(key, made);
  return made as Promise<readonly T[]>;
}

/** All stories of a seed, told and added up. */
async function tellAll(
  platform: AdsPlatform,
  stories: fc.Arbitrary<Story>,
  { numRuns, seed }: { numRuns: number; seed: number },
  before?: Before,
) {
  const sum = { stories: 0, looks: 0, close: 0, unknown: 0, raised: 0, over: 0 };
  const above: string[] = [];
  for (const made of await drawn(stories, numRuns, seed)) {
    const told = tell(platform, made, before);
    sum.stories += 1;
    sum.looks += told.looks;
    sum.close += told.close;
    sum.unknown += told.unknown;
    if (told.hasRaise) sum.raised += 1;
    if (told.above.length > 0) sum.over += 1;
    if (told.above.length > 0 && above.length < 3) {
      above.push(`${JSON.stringify(made)}: ${told.above.join('; ')}`);
    }
  }
  return { ...sum, above };
}

describe.each(PLATFORMS)('%s never spends more than the worst case', (platform) => {
  it.each([1, 2, 3, 4])('in 250 stories of one to four changes (%i)', async (seed) => {
    const told = await tellAll(platform, story, { numRuns: 250, seed });
    expect(told.above).toEqual([]);
    expect(told.stories).toBe(250);
    expect(told.unknown).toBe(0);
    expect(told.raised).toBeGreaterThan(125);
    // no tame opponent
    expect(told.close).toBeGreaterThan(told.looks / 3);
  });

  it('when the budget or the end day it has is sent again: 250 stories', async () => {
    const told = await tellAll(platform, sentAgain, { numRuns: 250, seed: 5 });
    expect(told.above).toEqual([]);
    expect(told.unknown).toBe(0);
  });
});

describe('the stories find the rules of before', () => {
  it.each<AdsPlatform>(['google', 'meta', 'microsoft'])(
    '%s: the day of a raise counted by the old budget',
    async (platform) => {
      const told = await tellAll(platform, story, { numRuns: 500, seed: 6 }, 'day');
      expect(told.over).toBeGreaterThan(0);
    },
  );

  it.each<AdsPlatform>(['google', 'microsoft'])(
    '%s: a change that changes nothing counted as a new start',
    async (platform) => {
      const told = await tellAll(platform, sentAgain, { numRuns: 250, seed: 5 }, 'again');
      expect(told.over).toBeGreaterThan(0);
    },
  );
});

it.each<AdsPlatform>(['google', 'microsoft'])(
  '%s: 1,000 raised to 2,000 on 5 January at noon costs 66,000 when it works late',
  (platform) => {
    const january = (seed: number): number => {
      const sim = drive(platform, { seed });
      const id = sim.start('2027-01-01T00:00:00Z', 1000, '2027-02-10');
      sim.setBudget('2027-01-05T12:00:00Z', id, 2000);
      return sim.days('2027-01-01', '2027-01-31');
    };
    // a start that works at once: 4 x 2,000; then 27 x 2,000 and the day by the higher budget. A raise that works at
    // once has only 2,000 of the day spent when the month starts anew: 8,000 + 2,000 + 27 x 2,000
    expect(outcomes(january).at(-1)).toBe(66_000);
    expect(outcomes(january)).toContain(64_000);
  },
);

/** All stories of a seed, told and added up; `inFlight` and `judged` are the stories above. */
async function tellAllLate(
  platform: AdsPlatform,
  stories: fc.Arbitrary<LateStory>,
  { numRuns, seed, isOld = false }: { numRuns: number; seed: number; isOld?: boolean },
) {
  const sum = { sent: 0, nearEnd: 0, looks: 0, verdicts: 0, unknown: 0, inFlight: 0, judged: 0 };
  const above: string[] = [];
  for (const made of await drawn(stories, numRuns, seed)) {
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
    const told = await tellAllLate(platform, lateStory, { numRuns: 250, seed });
    expect(told.above).toEqual([]);
    expect(told.unknown).toBe(0);
    expect(told.verdicts).toBeGreaterThan(250);
    expect(told.looks).toBeGreaterThan(2 * told.verdicts);
    // in the last 150 minutes of a week or a month
    expect(told.nearEnd).toBeGreaterThan(told.sent / 2);
  });

  it('nor in 250 with two changes on their way together, arriving in any order', async () => {
    const told = await tellAllLate(platform, latePair, { numRuns: 250, seed: 5 });
    expect(told.above).toEqual([]);
    expect(told.unknown).toBe(0);
    expect(told.nearEnd).toBeGreaterThan(told.sent / 2);
  });
});

describe('the stories find the rules of before', () => {
  it.each(PLATFORMS)('%s: a change taken as already there', async (platform) => {
    const told = await tellAllLate(platform, lateStory, { numRuns: 250, seed: 7, isOld: true });
    expect(told.judged).toBeGreaterThan(0);
    // at the other two a change in flight has the rule of a single day alone
    if (platform !== 'tiktok' && platform !== 'linkedin') {
      expect(told.inFlight).toBeGreaterThan(0);
    } else expect(told.inFlight).toBe(0);
  });
});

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
