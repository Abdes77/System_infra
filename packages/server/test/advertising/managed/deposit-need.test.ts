// What a week and an account can cost (Q41.1240): cases worked out by hand, broken and foreign data, the
// agreement with the guard's own funds, and seeded properties. TikTok where nothing else is said: a day can
// cost 1.25 budgets, a week from Sunday to Saturday 7, and a day is settled 48 hours after its end.
import { type Change, type GuardAccount, type GuardInput, guardChanges } from '@erp/ads';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { costOf, needOf } from '../../../src/advertising/managed/deposit-need.ts';

type CostInput = Parameters<typeof needOf>[0];
type Item = GuardAccount['items'][number];
type Action = Change['action'];

const DAY_MS = 86_400_000;
/** A Wednesday; the 7 days are the 13th to the 19th, the first open day is the 11th. */
const NOW = '2027-01-13T12:00:00Z';
const FAR = '2027-03-31';
/** Four days of this week and three of the next, each 1.25 budgets of 1,000. */
const FULL = 8750;

const jan = (day: number) => `2027-01-${String(day).padStart(2, '0')}`;
const plusDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

const campaign = (more: Partial<Item> = {}): Item => ({
  id: 'c',
  ours: true,
  status: 'active',
  dailyMinor: 1000,
  lifetimeLeftMinor: null,
  endDay: FAR,
  days: [],
  since: null,
  edits: [],
  ...more,
});

const accountOf = (more: Partial<GuardAccount> = {}): GuardAccount => ({
  id: 'a',
  platform: 'tiktok',
  origin: 'managed',
  currency: 'EUR',
  timeZone: 'UTC',
  mode: 'automatic',
  stopped: false,
  limitMinor: null,
  figuresReadAt: NOW,
  from: '2027-01-01',
  spend: [],
  spentBeforeMinor: 0,
  items: [campaign()],
  ...more,
});

const flight = (action: Action, accountId = 'a'): Change => ({
  key: 'f',
  accountId,
  platform: 'tiktok',
  action,
  basis: { kind: 'runner', day: '2027-01-13' },
  reason: { code: 'test', figures: {} },
});

const createOf = (planKey: string, dailyMinor: number, endDay: string): Action => ({
  kind: 'create_campaign',
  planKey,
  marker: 'abcdefghijkl',
  endDay,
  campaign: {
    key: planKey,
    accountId: 'a',
    platform: 'tiktok',
    kind: 'social',
    name: 'Spring',
    dailyMinor,
    startDay: '2027-01-13',
    endDay: null,
    bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: null },
    targeting: {
      places: [],
      excludedPlaces: [],
      languages: [],
      ageMin: null,
      ageMax: null,
      gender: 'all',
      targets: [],
    },
    categories: [],
    localServices: false,
    negativeKeywords: [],
  },
});
const startOf = (planKey: string): Action => ({
  kind: 'set_status',
  objectId: null,
  planKey,
  status: 'active',
});
const startItem: Action = {
  kind: 'set_status',
  objectId: 'c',
  planKey: null,
  status: 'active',
};
const budgetTo = (toMinor: number): Action => ({
  kind: 'set_budget',
  objectId: 'c',
  fromMinor: 1000,
  toMinor,
});
const endTo = (toDay: string, fromDay: string | null = null): Action => ({
  kind: 'set_end_day',
  objectId: 'c',
  fromDay,
  toDay,
});

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) freeze(member);
    Object.freeze(value);
  }
  return value;
}

/** Frozen, so that a rule that changed its input would throw. */
const inputOf = (
  accounts: GuardAccount[],
  inFlight: Change[] = [],
  more: Partial<CostInput> = {},
): CostInput =>
  freeze({
    now: NOW,
    stopped: false,
    total: { limitMinor: null, currency: 'EUR', rates: {} },
    funds: { receivedMinor: 1_000_000, currency: 'EUR' },
    accounts,
    inFlight,
    ...more,
  });

/** The need and the cost of one account with one campaign. */
const both = (
  item: Partial<Item>,
  inFlight: Action[] = [],
  account: Partial<GuardAccount> = {},
): [number | null, number | null] => {
  const input = inputOf(
    [accountOf({ items: [campaign(item)], ...account })],
    inFlight.map((action) => flight(action)),
  );
  return [needOf(input, 'a'), costOf(input, 'a', 0)];
};

describe('the 7 days, worked out by hand', () => {
  it.each([
    ['that is over', '2027-01-12', 0, 0],
    ['of today', '2027-01-13', 1250, 1250],
    ['on the 6th day', '2027-01-18', 7500, 7500],
    ['on the 7th day', '2027-01-19', FULL, FULL],
    ['on the 8th day', '2027-01-20', FULL, 10_000],
    // without the cut the managed account has no cost at all
    ['that is missing', null, FULL, null],
  ])('an end day %s', (_, endDay, need, cost) => {
    expect(both({ endDay })).toEqual([need, cost]);
  });

  it('a week that is half spent, by the limit of the platform week', () => {
    // the 4th to the 12th at 900 a day, today 300. Open: the 11th to the 16th, six days, at most 7,500 but
    // 7,000 less the 900 of the 10th = 6,100; the 17th to the 19th 3,750. 9,850 less 900 + 900 + 300 = 7,750
    const ran = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
    const days = ran.map((n) => ({ day: jan(n), maxMinor: 1000 }));
    const spend = ran.map((n) => ({ itemId: 'c', day: jan(n), minor: n === 13 ? 300 : 900 }));
    const [need, cost] = both({ days, endDay: jan(19) }, [], { spend, spentBeforeMinor: 50 });
    expect(need).toBe(7750);
    // before the 1st 50, settled 7 x 900 = 6,300, and the 9,850
    expect(cost).toBe(16_200);
  });

  it('a Friday night in Amsterdam, with an end day moved and a campaign made in flight', () => {
    // 23:30 on Friday the 15th there, read at 21:00: open from the 13th, the 7 days end on Thursday the 21st.
    // c: the week of the 10th has 7,000 less the settled 3,300 = 3,700 for the 13th to the 16th, and the 17th
    // to the 21st can cost 6,250. n, 600 a day: the 15th and 16th 1,500, the 17th to the 21st 3,750.
    const ran = [10, 11, 12, 13, 14, 15];
    const read = [1000, 1200, 1100, 900, 1250, 400];
    const account = accountOf({
      timeZone: 'Europe/Amsterdam',
      figuresReadAt: '2027-01-15T20:00:00Z',
      spentBeforeMinor: 70,
      items: [
        campaign({ endDay: jan(18), days: ran.map((n) => ({ day: jan(n), maxMinor: 1000 })) }),
      ],
      spend: ran.map((n, at) => ({ itemId: 'c', day: jan(n), minor: read[at] as number })),
    });
    const inFlight = [endTo('2027-02-10', jan(18)), createOf('n', 600, '2027-03-01'), startOf('n')];
    const input = inputOf(
      [account],
      inFlight.map((action) => flight(action)),
      { now: '2027-01-15T22:30:00Z' },
    );
    // less the 900 + 1,250 + 400 read since the 13th
    expect(needOf(input, 'a')).toBe(3700 + 6250 + 1500 + 3750 - 2550);
    // up to 10 February and 1 March: c 3,700, three weeks of 7,000 and four days; n 1,500, six weeks of 4,200
    // and two days; and what was spent for good, 70 and the 3,300
    expect(costOf(input, 'a', 0)).toBe(70 + 3300 + (3700 + 21_000 + 5000) + (1500 + 25_200 + 1500));
  });

  it('the turn of a month inside the 7 days', () => {
    // Google: a day 2 budgets, a month 30.4, settled after 24 hours. Settled are the 1st to the 26th with
    // 28,600, so January has 1,800 left from the 27th on; the 1st to the 3rd of February can cost 6,000
    const ran = Array.from({ length: 28 }, (_, n) => n + 1);
    const minorOf = (n: number) => (n < 27 ? 1100 : n === 27 ? 500 : 100);
    const account = accountOf({
      platform: 'google',
      figuresReadAt: '2027-01-28T12:00:00Z',
      items: [campaign({ days: ran.map((n) => ({ day: jan(n), maxMinor: 1000 })) })],
      spend: ran.map((n) => ({ itemId: 'c', day: jan(n), minor: minorOf(n) })),
    });
    const input = inputOf([account], [], { now: '2027-01-28T12:00:00Z' });
    expect(needOf(input, 'a')).toBe(1800 + 6000 - 600);
  });

  it('two accounts at one instant, each in the days of its zone', () => {
    // the 14th in Kiritimati and still the 12th in Pago Pago: up to the 20th and up to the 18th
    const one = (id: string, timeZone: string, endDay: string) =>
      accountOf({ id, timeZone, items: [campaign({ endDay })] });
    const needs = (endDay: string) => {
      const accounts = [
        one('k', 'Pacific/Kiritimati', endDay),
        one('p', 'Pacific/Pago_Pago', endDay),
      ];
      const input = inputOf(accounts, [], { now: '2027-01-13T10:30:00Z' });
      return [needOf(input, 'k'), needOf(input, 'p')];
    };
    expect(needs(FAR)).toEqual([FULL, FULL]);
    expect(needs(jan(19))).toEqual([7500, FULL]);
    expect(needs(jan(18))).toEqual([6250, FULL]);
    expect(needs(jan(17))).toEqual([5000, 7500]);
  });

  it('a paused campaign costs what may still be reported, and all when its start is on the way', () => {
    expect(both({ status: 'paused' })).toEqual([0, 0]);
    // it ran on the 12th: 1,250 at most, 500 are read
    const ranYesterday = { status: 'paused' as const, days: [{ day: jan(12), maxMinor: 1000 }] };
    const spend = [{ itemId: 'c', day: jan(12), minor: 500 }];
    expect(both(ranYesterday, [], { spend })).toEqual([750, 1250]);
    expect(both({ status: 'paused', endDay: jan(19) }, [startItem])).toEqual([FULL, FULL]);
  });
});

describe('what is in flight', () => {
  it('a raised budget counts, a lowered one does not yet', () => {
    // the new budget may begin the week anew, so only the day limits: 7 x 2,500
    expect(both({ endDay: jan(19) }, [budgetTo(2000)])).toEqual([17_500, 17_500]);
    expect(both({}, [budgetTo(500)])[0]).toBe(FULL);
  });

  it('an end day that is moved is cut too', () => {
    const moved = (toDay: string) => both({ endDay: jan(15) }, [endTo(toDay, jan(15))])[0];
    expect(both({ endDay: jan(15) })[0]).toBe(3750);
    expect([jan(14), jan(17), jan(19), jan(20), FAR].map(moved)).toEqual([
      3750,
      6250,
      FULL,
      FULL,
      FULL,
    ]);
    // one that is over runs again
    expect(both({ endDay: jan(12) }, [endTo(FAR, jan(12))])[0]).toBe(FULL);
    expect(both({ endDay: null }, [endTo(jan(14))])[0]).toBe(FULL);
  });

  it('a campaign that is made counts once it is started, and is cut too', () => {
    const made = (endDay: string, ...more: Action[]) =>
      both({ status: 'paused' }, [createOf('n', 1000, endDay), ...more])[0];
    expect(made(FAR)).toBe(0);
    expect(made(FAR, startOf('n'))).toBe(FULL);
    expect(made(jan(20), startOf('n'))).toBe(FULL);
    expect(made(jan(18), startOf('n'))).toBe(7500);
    expect(both({}, [createOf('n', 1000, FAR), startOf('n')])[0]).toBe(2 * FULL);
  });
});

describe('what was read', () => {
  const read = (day: string, more: Partial<GuardAccount> = {}) =>
    both({ endDay: jan(19) }, [], { spend: [{ itemId: 'c', day, minor: 100 }], ...more });

  it('on a day that is not settled lowers the need, on a settled day the cost grows', () => {
    expect(read(jan(13))).toEqual([FULL - 100, FULL]);
    expect(read(jan(11))).toEqual([FULL - 100, FULL]);
    expect(read(jan(10))).toEqual([FULL, FULL + 100]);
    expect(read(jan(8))).toEqual([FULL, FULL + 100]);
  });

  it('a day is settled 48 hours after its end, to the millisecond', () => {
    expect(read(jan(10), { figuresReadAt: '2027-01-13T00:00:00Z' })[0]).toBe(FULL);
    expect(read(jan(10), { figuresReadAt: '2027-01-12T23:59:59.999Z' })[0]).toBe(FULL - 100);
    // in New York the 10th ends at 05:00 in UTC
    const timeZone = 'America/New_York';
    expect(read(jan(10), { timeZone, figuresReadAt: '2027-01-13T05:00:00Z' })[0]).toBe(FULL);
    expect(read(jan(10), { timeZone, figuresReadAt: '2027-01-13T04:59:00Z' })[0]).toBe(FULL - 100);
  });

  it('a reading of later than now settles no more than one of now', () => {
    expect(read(jan(11), { figuresReadAt: '2027-01-20T00:00:00Z' })[0]).toBe(FULL - 100);
  });

  it('without a reading no day is settled, and nothing is counted twice', () => {
    expect(read(jan(2), { figuresReadAt: null })).toEqual([FULL, FULL + 100]);
  });

  it('a row before `from` is in what was spent before', () => {
    expect(read('2026-12-31', { spentBeforeMinor: 100 })).toEqual([FULL, FULL + 100]);
    // also when the figures are so old that such a day is not settled
    const old = { figuresReadAt: '2027-01-01T00:00:00Z', spentBeforeMinor: 100 };
    expect(read('2026-12-31', old)).toEqual([FULL, FULL + 100]);
  });

  it('figures of a campaign that is no longer listed count', () => {
    const spend = [
      { itemId: 'gone', day: jan(12), minor: 70 },
      { itemId: 'gone', day: jan(5), minor: 40 },
    ];
    expect(both({ status: 'paused' }, [], { spend })).toEqual([0, 110]);
  });

  it('the clock was put back over midnight: the day that was over is settled', () => {
    // St. John's until 2011: at 00:01 of 7 November 2010 it was 23:01 of the 6th again
    const now = '2010-11-09T02:40:00Z';
    const account = accountOf({
      timeZone: 'America/St_Johns',
      figuresReadAt: now,
      from: '2010-11-01',
      items: [],
      spend: [{ itemId: 'c', day: '2010-11-06', minor: 900 }],
    });
    expect(costOf(inputOf([account], [], { now }), 'a', 0)).toBe(900);
  });
});

describe('the cost is never below what was booked', () => {
  it('takes the higher one', () => {
    const input = inputOf([accountOf({ items: [campaign({ endDay: jan(19) })] })]);
    expect([0, FULL - 1, FULL + 1, 10 ** 15].map((booked) => costOf(input, 'a', booked))).toEqual([
      FULL,
      FULL,
      FULL + 1,
      10 ** 15,
    ]);
    for (const wrong of [0.5, Number.NaN, 2 ** 53]) {
      expect(() => costOf(input, 'a', wrong)).toThrow(RangeError);
    }
  });
});

describe('one unknown figure makes the answer unknown', () => {
  const none = [null, null];

  it('an unknown budget', () => {
    expect(both({ dailyMinor: null })).toEqual(none);
    expect(both({ dailyMinor: null, status: 'paused' })).toEqual([0, 0]);
    expect(both({ dailyMinor: null, status: 'paused' }, [startItem])).toEqual(none);
    // another account's unknown budget says nothing of this one
    const other = accountOf({ id: 'b', items: [campaign({ dailyMinor: null })] });
    const input = inputOf([accountOf(), other]);
    expect([needOf(input, 'a'), needOf(input, 'b')]).toEqual([FULL, null]);
  });

  it('an account that is not in the input, also with the name of a member of every object', () => {
    for (const id of ['b', '', 'constructor', '__proto__']) {
      expect([needOf(inputOf([accountOf()]), id), costOf(inputOf([accountOf()]), id, 5)]).toEqual(
        none,
      );
    }
    const named = inputOf([accountOf({ id: '__proto__' })]);
    expect(needOf(named, '__proto__')).toBe(FULL);
  });

  it('one id twice', () => {
    const input = inputOf([accountOf(), accountOf({ items: [] })]);
    expect([needOf(input, 'a'), costOf(input, 'a', 0)]).toEqual(none);
  });

  it('a text that is no day is not cut into one', () => {
    for (const bad of ['2027-02-30', '9999-99-99', 'never', '']) {
      expect(both({ endDay: bad })).toEqual(none);
      expect(both({}, [endTo(bad)])).toEqual(none);
      expect(both({}, [createOf('n', 1000, bad)])).toEqual(none);
    }
  });

  it('a clock or a zone that cannot be read', () => {
    for (const now of ['', 'soon', '2027-01-13', '2027-02-30T12:00:00Z', '0000-01-01T00:00:00Z']) {
      const input = inputOf([accountOf()], [], { now });
      expect([needOf(input, 'a'), costOf(input, 'a', 0)]).toEqual(none);
    }
    // the guard reads no instant after the year 9998, and none of them throws here
    for (const now of ['9999-06-01T12:00:00Z', '9999-12-31T23:30:00Z', '+010000-01-01T00:00:00Z']) {
      for (const timeZone of ['UTC', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        const input = inputOf([accountOf({ timeZone })], [], { now });
        expect([needOf(input, 'a'), costOf(input, 'a', 0)]).toEqual(none);
      }
    }
    // the last instant the guard reads still has its 7 days: it is Saturday 2 January 9999 in Kiritimati, which
    // can cost 1,250, and the six days of the next week 7,000
    const account = accountOf({
      timeZone: 'Pacific/Kiritimati',
      figuresReadAt: null,
      from: '9999-01-01',
      items: [campaign({ endDay: '9999-12-31' })],
    });
    const last = inputOf([account], [], { now: '9998-12-31T23:59:59-12:00' });
    expect(needOf(last, 'a')).toBe(1250 + 7000);
    for (const account of [{ timeZone: 'Mars/Base' }, { timeZone: '' }, { figuresReadAt: 'x' }]) {
      expect(both({}, [], account)).toEqual(none);
    }
  });

  it('a figure of 10^15 anywhere', () => {
    const huge = 10 ** 15;
    expect(both({ dailyMinor: huge })).toEqual(none);
    expect(both({ lifetimeLeftMinor: huge })).toEqual(none);
    expect(both({}, [budgetTo(huge)])).toEqual(none);
    expect(both({}, [createOf('n', huge, FAR)])).toEqual(none);
    expect(both({}, [], { spentBeforeMinor: huge })).toEqual(none);
    for (const day of [jan(5), jan(13)]) {
      expect(both({}, [], { spend: [{ itemId: 'c', day, minor: huge }] })).toEqual(none);
    }
  });

  it('a sum beyond the safe integers is no cost, and the 7 days are still known', () => {
    // 5 budgets this week and 7 in each of 12,866 weeks: 9.0067 x 10^15, and 10^12 before
    const item = { dailyMinor: 10 ** 11, endDay: plusDays(jan(16), 7 * 12_866) };
    expect(both(item)).toEqual([FULL * 10 ** 8, 90_067 * 10 ** 11]);
    expect(both(item, [], { spentBeforeMinor: 10 ** 12 })).toEqual([FULL * 10 ** 8, null]);
  });
});

describe('another account', () => {
  const other = accountOf({
    id: 'b',
    items: [campaign({ id: 'd', dailyMinor: 7000 })],
    spend: [{ itemId: 'c', day: jan(13), minor: 600 }],
  });
  const answers = (inFlight: Change[]) => {
    const own = accountOf({ items: [campaign({ endDay: jan(18) })] });
    const input = inputOf([own, other], inFlight);
    return [needOf(input, 'a'), costOf(input, 'a', 0), needOf(input, 'b')];
  };
  const usual = [7500, 7500, 7 * FULL];

  it('its campaigns, figures and changes never count', () => {
    expect(answers([])).toEqual(usual);
    const changes = [createOf('n', 1000, FAR), startOf('n')].map((one) => flight(one, 'b'));
    expect(answers(changes)).toEqual([7500, 7500, 8 * FULL]);
  });

  it('a day is settled by the platform and the reading of its own account, whichever comes first', () => {
    // 100 read on the 11th: on the 13th that day is open at TikTok and settled at Google, after 24 hours
    const tiktok = accountOf({
      items: [campaign({ endDay: jan(19) })],
      spend: [{ itemId: 'c', day: jan(11), minor: 100 }],
    });
    const google = accountOf({
      id: 'b',
      platform: 'google',
      items: [campaign({ id: 'd', endDay: jan(19) })],
      spend: [{ itemId: 'd', day: jan(11), minor: 100 }],
    });
    for (const accounts of [
      [tiktok, google],
      [google, tiktok],
    ]) {
      const input = inputOf(accounts);
      expect([needOf(input, 'a'), costOf(input, 'a', 0)]).toEqual([FULL - 100, FULL]);
      // seven days of two budgets each
      expect([needOf(input, 'b'), costOf(input, 'b', 0)]).toEqual([14_000, 14_100]);
    }
  });

  it('with the ids of the two swapped in flight no change reaches the campaign of the other', () => {
    const mine: Action[] = [budgetTo(9000), endTo(FAR)];
    const theirs: Action = { kind: 'set_budget', objectId: 'd', fromMinor: 7000, toMinor: 9000 };
    expect(answers([flight(mine[0] as Action), flight(theirs, 'b')])).not.toEqual(usual);
    const swapped = [...mine.map((one) => flight(one, 'b')), flight(theirs, 'a')];
    expect(answers(swapped)).toEqual(usual);
  });

  it('a campaign that is made belongs to the account its change names', () => {
    const made = [createOf('n', 1000, FAR), startOf('n')];
    const cost = 7500 + 4 * 1250 + 7000 * 10 + 4 * 1250;
    expect(answers(made.map((one) => flight(one, 'a')))).toEqual([7500 + FULL, cost, 7 * FULL]);
    // the start of the one is no start of the other
    const [create, start] = made as [Action, Action];
    expect(answers([flight(create, 'a'), flight(start, 'b')])).toEqual(usual);
  });
});

// ---------- generated inputs ----------

const PLATFORMS = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'] as const;
const ZONES = [
  'UTC',
  'America/New_York',
  'Europe/Amsterdam',
  'Asia/Kolkata',
  'Asia/Beirut',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
];
const NOWS = [
  NOW,
  '2027-01-10T23:50:00Z',
  '2027-01-28T09:30:00Z',
  '2027-01-31T23:50:00Z',
  '2027-02-28T10:15:00Z',
  '2027-03-29T04:00:00Z',
  '2027-11-02T04:30:00Z',
];
const dayIn = (at: number, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);

const budgets = fc.constantFrom(1, 333, 1000, 1000, 1001, 5000);
const parts = fc.record({
  status: fc.constantFrom('active' as const, 'active' as const, 'paused' as const),
  daily: fc.oneof({ weight: 20, arbitrary: budgets }, { weight: 1, arbitrary: fc.constant(null) }),
  lifetime: fc.constantFrom(null, null, null, 0, 9000),
  end: fc.integer({ min: -2, max: 40 }),
  ran: fc.integer({ min: 0, max: 35 }),
  share: fc.constantFrom(0, 0.37, 1, 1.25),
  changed: fc.option(fc.record({ ago: fc.integer({ min: 0, max: 9 }), before: budgets })),
});
type Parts = typeof parts extends fc.Arbitrary<infer T> ? T : never;

function campaignOf(x: Parts, id: string, today: string, from: string) {
  const days: Item['days'] = [];
  const spend: GuardAccount['spend'] = [];
  for (let n = x.ran; n >= 0; n -= 1) {
    const day = plusDays(today, -n);
    if (day < from) continue;
    const maxMinor = x.changed && n > x.changed.ago ? x.changed.before : (x.daily ?? 1000);
    days.push({ day, maxMinor });
    spend.push({ itemId: id, day, minor: Math.floor(maxMinor * x.share) });
  }
  const since = x.changed && {
    day: plusDays(today, -x.changed.ago),
    previousMaxMinor: x.changed.before,
  };
  const item = campaign({
    id,
    status: x.status,
    dailyMinor: x.daily,
    lifetimeLeftMinor: x.lifetime,
    endDay: plusDays(today, x.end),
    days,
    since,
  });
  return { item, spend };
}

const changesOf = (today: string) => {
  const day = fc.integer({ min: 0, max: 40 }).map((n) => plusDays(today, n));
  return fc.array(
    fc.oneof(
      fc.constantFrom(startItem, startOf('n')),
      budgets.map(budgetTo),
      day.map((toDay) => endTo(toDay)),
      fc.tuple(budgets, day).map(([minor, endDay]) => createOf('n', minor, endDay)),
    ),
    { maxLength: 4 },
  );
};

/** One managed account with one or two campaigns that agree with their rows, and changes in flight. */
const inputs: fc.Arbitrary<CostInput> = fc
  .record({
    now: fc.constantFrom(...NOWS),
    timeZone: fc.constantFrom(...ZONES),
    platform: fc.constantFrom(...PLATFORMS),
    back: fc.constantFrom(0, 4),
    readAgo: fc.constantFrom(0, 0, 5, 20, 60, null),
    before: fc.constantFrom(0, 50_000),
    items: fc.array(parts, { minLength: 1, maxLength: 2 }),
  })
  .chain(({ now, timeZone, platform, back, readAgo, before, items }) => {
    const at = Date.parse(now);
    const today = dayIn(at, timeZone);
    const from = plusDays(`${today.slice(0, 7)}-01`, -back);
    const made = items.map((x, n) => campaignOf(x, n === 0 ? 'c' : 'd', today, from));
    const account = accountOf({
      timeZone,
      platform,
      from,
      figuresReadAt: readAgo === null ? null : new Date(at - readAgo * 3_600_000).toISOString(),
      spentBeforeMinor: before,
      items: made.map(({ item }) => item),
      spend: made.flatMap(({ spend }) => spend),
    });
    return changesOf(today).map((actions) =>
      inputOf(
        [account],
        actions.map((action) => ({ ...flight(action), platform })),
        { now },
      ),
    );
  });

const only = (input: CostInput) => input.accounts[0] as GuardAccount;
/** What the account can still cost, without all that was read. */
function costWithoutSpent(input: CostInput): number | null {
  const { spentBeforeMinor, spend } = only(input);
  const cost = costOf(input, 'a', 0);
  return cost && cost - spend.reduce((sum, { minor }) => sum + minor, spentBeforeMinor);
}
/** Every end day of the input, those in flight too, moved by the rule. */
const withEnds = (input: CostInput, move: (day: string) => string): CostInput =>
  freeze({
    ...input,
    accounts: input.accounts.map((account) => ({
      ...account,
      items: account.items.map((item) => ({ ...item, endDay: item.endDay && move(item.endDay) })),
    })),
    inFlight: input.inFlight.map((change): Change => {
      const { action } = change;
      if (action.kind === 'set_end_day') {
        return { ...change, action: { ...action, toDay: move(action.toDay) } };
      }
      if (action.kind !== 'create_campaign') return change;
      return { ...change, action: { ...action, endDay: move(action.endDay) } };
    }),
  });

describe('300 inputs and the guard', () => {
  it('the cost of an account alone in its input is the funds the guard needs', async () => {
    const harmless = flight({ kind: 'add_negative_keywords', objectId: 'c', texts: ['free'] });
    let known = 0;
    for (const input of await fc.sample(inputs, { numRuns: 300, seed: 1801 })) {
      const guarded: GuardInput = { ...input, changes: [harmless], approved: [] };
      const needed = guardChanges(guarded)[0]?.worstCase?.fundsNeededMinor ?? null;
      expect(costOf(input, 'a', 0)).toBe(needed);
      if (needed !== null) known += 1;
    }
    expect(known).toBeGreaterThan(200);
  });
});

describe('properties', () => {
  const check = (seed: number, holds: (input: CostInput, by: number) => void) =>
    fc.assert(fc.property(inputs, fc.integer({ min: 1, max: 30 }), holds), { seed, numRuns: 400 });

  it('the need is never above the cost without what was spent', async () => {
    await check(1802, (input) => {
      const [need, cost] = [needOf(input, 'a'), costWithoutSpent(input)];
      expect(need === null).toBe(cost === null);
      if (need !== null && cost !== null) expect(need).toBeLessThanOrEqual(cost);
    });
  });

  it('when all ends within the 7 days the need is that cost', async () => {
    await check(1803, (input) => {
      const last = plusDays(dayIn(Date.parse(input.now), only(input).timeZone), 6);
      const ended = withEnds(input, (day) => [day, last].sort()[0] as string);
      expect(needOf(ended, 'a')).toBe(costWithoutSpent(ended));
      expect(needOf(input, 'a')).toBe(needOf(ended, 'a'));
    });
  });

  it('a later end day never lowers either', async () => {
    await check(1804, (input, by) => {
      const later = withEnds(input, (day) => plusDays(day, by));
      const pairs = [
        [needOf(input, 'a'), needOf(later, 'a')],
        [costOf(input, 'a', 0), costOf(later, 'a', 0)],
      ];
      for (const [sooner, then] of pairs) {
        expect(then === null).toBe(sooner === null);
        if (sooner != null && then != null) expect(then).toBeGreaterThanOrEqual(sooner);
      }
    });
  });

  it('a campaign without an end day needs what one that ends far away needs', async () => {
    await check(1806, (input) => {
      const ending = (endDay: string | null): CostInput =>
        freeze({
          ...input,
          accounts: input.accounts.map((account) => ({
            ...account,
            items: account.items.map((item) => ({ ...item, endDay })),
          })),
        });
      expect(needOf(ending(null), 'a')).toBe(needOf(ending('2029-12-31'), 'a'));
    });
  });

  it('the input is the same afterwards', async () => {
    await check(1805, (input) => {
      const before = structuredClone(input);
      needOf(input, 'a');
      costOf(input, 'a', 0);
      expect(input).toEqual(before);
    });
  });
});
