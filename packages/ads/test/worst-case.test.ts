// @vitest-environment node
// `worstCase` (Q41.114): every fixed case in all three figures, 2,340 generated accounts against the
// reference, why an account has no figures, and every kind of malformed data of Q41.116.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/calendar.ts';
import type { ChangeAction } from '../src/change.ts';
import { worstCase } from '../src/funds.ts';
import type { GuardAccount, GuardItem } from '../src/guard.ts';
import type { AdsPlatform } from '../src/model.ts';
import { accountCost } from '../src/spend.ts';
import { referenceWorstCase } from './reference/spend.ts';
import { runWorstCase, type SpendInput } from './run/spend.ts';
import { flying, madeAccount, PLATFORMS, plain, withItem } from './spend-items.ts';

runWorstCase(worstCase);

/** The rest of the input, which the figures of an account do not depend on. */
const whole = (input: Pick<SpendInput, 'now' | 'accounts' | 'inFlight'>): SpendInput => ({
  ...input,
  stopped: false,
  total: { limitMinor: null, currency: 'USD', rates: {} },
  funds: null,
});
const COSTLESS = {
  status: 'active',
  dailyMinor: 0,
  lifetimeLeftMinor: 0,
  endDay: null,
} as const;

/** An account of the generator, also managed, with a costless item, or with an end day far ahead. */
function made(platform: AdsPlatform, farEnd: fc.Arbitrary<number | null>) {
  const twist = fc.record({
    origin: fc.constantFrom('managed' as const, 'connected' as const),
    costless: fc.constantFrom(false, false, true),
    farEnd,
    farRow: fc.option(fc.integer({ min: 2, max: 90 }), { freq: 1 }),
  });
  return fc.tuple(madeAccount(platform), twist).map(([{ input, account, today }, t]) => {
    const [first, second] = account.items as [GuardItem, GuardItem?];
    const item = { ...first };
    if (t.farEnd !== null) {
      item.endDay = addDays(today, t.farEnd);
      if (t.farRow !== null) {
        item.days = [...item.days, { day: addDays(today, t.farRow), maxMinor: 1500 }];
      }
    }
    const items = [item];
    if (t.costless) items.push({ ...first, ...COSTLESS, id: 'd', days: [], since: null });
    else if (second !== undefined) items.push(second);
    return whole({ ...input, accounts: [{ ...account, origin: t.origin, items }] });
  });
}

describe('worstCase, against the reference', () => {
  it.each(PLATFORMS)('%s: 350 accounts, managed and connected', async (platform) => {
    const seen = { managed: 0, connected: 0, none: 0 };
    await fc.assert(
      fc.property(made(platform, fc.constant(null)), (input) => {
        const got = worstCase(input);
        expect(got).toEqual(referenceWorstCase(input));
        seen[got.acc ? (input.accounts[0] as GuardAccount).origin : 'none'] += 1;
      }),
      { numRuns: 350, seed: 21 },
    );
    expect(Math.min(seen.managed, seen.connected, seen.none)).toBeGreaterThan(30);
  });

  it.each(PLATFORMS)('%s: 40 accounts with an end day up to 14 months ahead', async (platform) => {
    await fc.assert(
      fc.property(made(platform, fc.integer({ min: 46, max: 430 })), (input) => {
        expect(worstCase(input)).toEqual(referenceWorstCase(input));
      }),
      { numRuns: 40, seed: 22 },
    );
  });
});

const NOON = '2027-01-16T12:00:00Z';

describe('up to the end day', () => {
  const endOf = (input: ReturnType<typeof plain>) => worstCase(whole(input)).acc?.untilEndMinor;

  it.each([
    // the 16th on 2 x, at most 31,000 in January, then every day of every month once: 2,912,047 days
    ['microsoft', 31_000 + 2_912_047_000],
    // the 16th, a Saturday, 1.25 x; then 416,009 weeks of 7 x, the last without its Saturday
    ['tiktok', 1250 + 7000 * 416_009],
  ] as const)('%s: the last day of the calendar', (platform, minor) => {
    expect(endOf(plain(platform, NOON, { endDay: '9999-12-31' }))).toBe(minor);
  });

  it('counts what is open since `from`, also before this month, and not what is settled', () => {
    // Google, 1 January at noon: 30 December is settled (700), the 31st open: 2 x 1,000 more than the 400
    // read; 1 and 2 January 2 x 1,000 each
    const input = plain(
      'google',
      '2027-01-01T12:00:00Z',
      { endDay: '2027-01-02', days: [{ day: '2026-12-31', maxMinor: 1000 }] },
      null,
      '2026-12-01',
    );
    const account = input.accounts[0] as GuardAccount;
    account.spend = [
      { itemId: 'c', day: '2026-12-30', minor: 700 },
      { itemId: 'c', day: '2026-12-31', minor: 400 },
    ];
    expect(accountCost(input, account)).toStrictEqual({
      figures: { minor: 4000, nextMinor: 30_400, untilEndMinor: 6000, spentMinor: 700 },
      missing: [],
    });
  });

  it.each(PLATFORMS)('%s: a `since` and a row far ahead, against the reference', (platform) => {
    // the months and weeks before `since` have the day rule only (4a, 5a), those after it a limit
    const input = whole(
      plain(platform, NOON, {
        endDay: '2027-10-20',
        since: { day: '2027-06-15', previousMaxMinor: 700 },
        days: [{ day: '2027-08-20', maxMinor: 1500 }],
      }),
    );
    expect(worstCase(input)).toEqual(referenceWorstCase(input));
  });

  it('throws at neither end of the calendar', () => {
    for (const platform of PLATFORMS) {
      const early = plain(platform, '1970-01-01T00:00:00Z', {}, null, '0001-01-01');
      expect(endOf(early)).toBeGreaterThan(0);
      (early.accounts[0] as GuardAccount).timeZone = 'America/New_York';
      expect(endOf(early)).toBeGreaterThan(0);
      expect(endOf(plain(platform, '9998-12-31T23:59:00Z', { endDay: null }))).toBeGreaterThan(0);
    }
  });
});

describe('why an account has no figures', () => {
  const managed = (item: Partial<GuardItem>, action?: ChangeAction) => {
    const input = plain('google', NOON, item);
    (input.accounts[0] as GuardAccount).origin = 'managed';
    return { ...input, inFlight: action ? [flying('google', action)] : [] };
  };
  const missing = (input: ReturnType<typeof plain>) =>
    accountCost(input, input.accounts[0] as GuardAccount).missing;
  const budget = { kind: 'set_budget', objectId: 'c', fromMinor: 0, toMinor: 1000 } as const;
  const start = {
    kind: 'set_status',
    objectId: 'c',
    planKey: null,
    status: 'active',
  } as const;
  const endDay = {
    kind: 'set_end_day',
    objectId: 'c',
    fromDay: null,
    toDay: '2027-02-10',
  } as const;

  it.each<[string, ReturnType<typeof plain>, string[]]>([
    ['a sound account', managed({}), []],
    ['no end day', managed({ endDay: null }), ['no_end_day']],
    [
      'no end day, one in flight (Q41.113: null is latest)',
      managed({ endDay: null }, endDay),
      ['no_end_day'],
    ],
    ['no end day, paused', managed({ endDay: null, status: 'paused' }), []],
    [
      'no end day, a start in flight',
      managed({ endDay: null, status: 'paused' }, start),
      ['no_end_day'],
    ],
    ['a costless item', managed(COSTLESS), []],
    ['a costless item, a budget in flight', managed(COSTLESS, budget), ['no_end_day']],
    ['a costless item, a budget of 0 in flight', managed(COSTLESS, { ...budget, toMinor: 0 }), []],
    [
      'a budget of 0 alone does not make an item costless',
      managed({ dailyMinor: 0, endDay: null }),
      ['no_end_day'],
    ],
    ['a budget that is not known', managed({ dailyMinor: null }), ['unknown_budget']],
    ['neither', managed({ dailyMinor: null, endDay: null }), ['unknown_budget', 'no_end_day']],
    ['broken data go first', managed({ dailyMinor: null, endDay: '2027-02-30' }), ['malformed']],
    ['a connected account needs no end day', plain('google', NOON, { endDay: null }), []],
  ])('%s', (_name, input, expected) => {
    expect(missing(input)).toStrictEqual(expected);
    expect(worstCase(whole(input)).acc === null).toBe(expected.length > 0);
  });
});

describe('malformed data give null for their account only, and never throw (Q41.116)', () => {
  const sound = plain('google', NOON, {});
  const good = { ...(sound.accounts[0] as GuardAccount), id: 'good' };
  const goodCost = { minor: 30_400, nextMinor: 30_400, untilEndMinor: 50_400 };
  const beside = (input: ReturnType<typeof plain>): SpendInput =>
    whole({ ...input, accounts: [...input.accounts, good] });
  const account = (changed: Partial<GuardAccount>) => ({
    ...sound,
    accounts: [{ ...(sound.accounts[0] as GuardAccount), ...changed }],
  });
  const item = (changed: Partial<GuardItem>) => withItem(sound, changed);
  const sent = (action: ChangeAction) => ({ ...sound, inFlight: [flying('google', action)] });
  const day = '2027-01-10';
  const objectId = 'c';
  const create = (dailyMinor: number, endDay: string) =>
    sent({
      kind: 'create_campaign',
      planKey: 'k',
      marker: 'abcdefghijkl',
      endDay,
      campaign: { dailyMinor } as Extract<ChangeAction, { kind: 'create_campaign' }>['campaign'],
    });

  /** Everything in an input that is an amount, a day or an instant. */
  const amounts: Record<string, (minor: number) => typeof sound> = {
    limitMinor: (limitMinor) => account({ limitMinor }),
    'spend.minor': (minor) => account({ spend: [{ itemId: 'c', day, minor }] }),
    'spend.minor before `from`': (minor) =>
      account({ spend: [{ itemId: 'c', day: '2026-12-01', minor }] }),
    dailyMinor: (dailyMinor) => item({ dailyMinor }),
    lifetimeLeftMinor: (lifetimeLeftMinor) => item({ lifetimeLeftMinor }),
    'days.maxMinor': (maxMinor) => item({ days: [{ day, maxMinor }] }),
    'since.previousMaxMinor': (previousMaxMinor) => item({ since: { day, previousMaxMinor } }),
    'set_budget to': (toMinor) => sent({ kind: 'set_budget', objectId, fromMinor: 1, toMinor }),
    'set_budget from': (fromMinor) => sent({ kind: 'set_budget', objectId, fromMinor, toMinor: 1 }),
    create_campaign: (minor) => create(minor, '2027-02-10'),
  };
  const days: Record<string, (day: string) => typeof sound> = {
    from: (from) => account({ from }),
    'spend.day': (d) => account({ spend: [{ itemId: 'c', day: d, minor: 1 }] }),
    endDay: (endDay) => item({ endDay }),
    'days.day': (d) => item({ days: [{ day: d, maxMinor: 1 }] }),
    'since.day': (d) => item({ since: { day: d, previousMaxMinor: 1 } }),
    'set_end_day to': (toDay) => sent({ kind: 'set_end_day', objectId, fromDay: null, toDay }),
    'set_end_day from': (fromDay) =>
      sent({ kind: 'set_end_day', objectId, fromDay, toDay: '2027-02-10' }),
    create_campaign: (endDay) => create(1, endDay),
  };
  const instants: Record<string, (at: string) => typeof sound> = {
    figuresReadAt: (figuresReadAt) => account({ figuresReadAt }),
    edits: (edit) => item({ edits: [edit] }),
  };
  const isNull = (input: typeof sound) => {
    expect(worstCase(beside(input))).toStrictEqual({ acc: null, good: goodCost });
    expect(accountCost(input, input.accounts[0] as GuardAccount).missing).toEqual(['malformed']);
  };

  it.each(Object.entries(amounts))('the amount %s', (_name, inputWith) => {
    for (const bad of [-1, 0.5, 100_000_000_001, Number.NaN, Number.POSITIVE_INFINITY]) {
      isNull(inputWith(bad));
    }
    for (const fine of [0, 100_000_000_000]) {
      expect(worstCase(beside(inputWith(fine))).acc).not.toBeNull();
    }
  });

  it('the amount spentBeforeMinor, which may be ten times higher', () => {
    for (const spentBeforeMinor of [-1, 0.5, 1_000_000_000_001, Number.NaN]) {
      isNull(account({ spentBeforeMinor }));
    }
    const most = account({ spentBeforeMinor: 1_000_000_000_000 });
    expect(worstCase(beside(most))).toStrictEqual({ acc: goodCost, good: goodCost });
  });

  it.each(Object.entries(days))('the day %s', (_name, inputWith) => {
    for (const bad of ['2027-02-29', '2027-13-01', '2027-1-1', '', '0000-01-01']) {
      isNull(inputWith(bad));
    }
  });

  it.each(Object.entries(instants))('the instant %s', (_name, inputWith) => {
    for (const bad of ['', 'now', '2027-01-16', '2027-02-30T00:00:00Z', '2027-01-16T25:00:00Z']) {
      isNull(inputWith(bad));
    }
  });

  it('two items with one id, two rows of one item and day, an unknown zone', () => {
    const [first] = (sound.accounts[0] as GuardAccount).items as [GuardItem];
    isNull(account({ items: [first, { ...first }] }));
    isNull(
      item({
        days: [
          { day, maxMinor: 1 },
          { day, maxMinor: 2 },
        ],
      }),
    );
    const row = { itemId: 'c', day, minor: 1 };
    isNull(account({ spend: [row, { ...row }] }));
    for (const timeZone of ['', 'Mars/Base', '+01:00']) isNull(account({ timeZone }));
  });

  it('a sum outside the safe integers', () => {
    // 100,000,000,000 on every day up to the year 2300: 99,700 days are 9.97 x 10^15
    const most = { dailyMinor: 100_000_000_000 };
    isNull(item({ ...most, endDay: '2300-01-01' }));
    expect(worstCase(beside(item({ ...most, endDay: '2100-01-01' }))).acc).not.toBeNull();
  });

  it('two accounts with one id, or a bad `now`, for every account', () => {
    const twice = beside(sound);
    twice.accounts.push({ ...good, platform: 'meta' });
    expect(worstCase(twice)).toStrictEqual({ acc: null, good: null });
    for (const now of ['', 'now', '2027-02-30T00:00:00Z', '2027-01-16T12:00:00']) {
      expect(worstCase({ ...beside(sound), now })).toStrictEqual({ acc: null, good: null });
    }
  });
});
