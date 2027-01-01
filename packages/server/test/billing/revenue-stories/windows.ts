// 14 stories of what counts for one unit of a test: rows as they are stored, the unit, the goal's hours
// and currency, the stored ECB rates, and the value worked out on paper from the rules M10 to M13
// (autobuild/archive/TAB2/steps/TAB2-money.md). WS13 and WS14 came with the money review of TAB2S10b, which changed
// M11: a row is in Stripe's smallest unit of its currency, a value in the platform's minor unit.
//   H       floor(afterHours / 24); the goal's days are D0 … D0 + H − 1, D0 the UTC day of `seenAt`
//   part    amount × (days in both) / (days of the period); the period's last day is not in it
//   rates   units per EUR of the latest stored day not after the day of `paidAt`
// Fractions are kept to the end and rounded once. The code is judged by these stories; they are never
// changed to fit the code.
import { type OwnedRow, type Period, rowsOf, type WindowStory } from './shapes.ts';

const ANNA = '0190f300-0000-7000-8000-0000000000a1';
const BO = '0190f300-0000-7000-8000-0000000000b2';
const NORTH = '0190f300-0000-7000-8000-000000001001';
const SOUTH = '0190f300-0000-7000-8000-000000001002';

type Owner = Pick<OwnedRow, 'tenantId' | 'userId' | 'signedUpAt'>;
/** The rows of one paid invoice, all of one owner. */
function paid(
  owner: Owner,
  name: string,
  currency: string,
  paidAt: string,
  parts: readonly (readonly [line: string, amountMinor: number, period: Period])[],
): OwnedRow[] {
  const invoice = `in_${name}`;
  const shared = { sourceId: invoice, invoice, subscription: `sub_${name}`, currency, paidAt };
  return rowsOf({ source: 'invoice', ...shared }, parts).map((row) => ({ ...row, ...owner }));
}

// WS01. Goal days 15 June to 13 August (H = 60). The period, 17 June to 17 July, has 30 days, all inside:
// ¥9902 counts whole. The latest stored day not after 17 June is 10 June, 7 days older: it still counts.
// Yen have no decimals, euros two: 9902 / 165.23 = 59.9286 EUR = 5992.86 → 5993.
// (The later rate of 18 June would give 5933.)
const WS01: WindowStory = {
  id: 'WS01',
  title: 'a month wholly inside, in yen, at a rate 7 days old',
  unit: { unit: `user:${ANNA}`, seenAt: '2025-06-15T09:30:00.000Z' },
  afterHours: 1440,
  currency: 'EUR',
  rows: paid(
    { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-06-15T09:48:00.000Z' },
    'ws01',
    'JPY',
    '2025-06-17T03:05:00.000Z',
    [['il_ws01', 9902, { from: '2025-06-17T02:04:00.000Z', to: '2025-07-17T02:04:00.000Z' }]],
  ),
  rates: {
    '2025-06-10': { JPY: '165.23', USD: '1.1429' },
    '2025-06-18': { JPY: '166.9', USD: '1.1508' },
  },
  value: 5993,
};

// WS02. Goal days 15 September to 13 November (16 + 31 + 13 = 60). The year, 15 September 2025 to
// 15 September 2026, has 365 days and begins on D0: 60 of them count.
// 35988 × 60 / 365 = 5915.836 → 5916. The goal has the currency of the row: no rate is needed.
const WS02: WindowStory = {
  id: 'WS02',
  title: 'a year, of which 60 of 365 days count',
  unit: { unit: `user:${ANNA}`, seenAt: '2025-09-15T06:55:00.000Z' },
  afterHours: 1440,
  currency: 'EUR',
  rows: paid(
    { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-09-15T07:01:00.000Z' },
    'ws02',
    'EUR',
    '2025-09-15T08:13:02.000Z',
    [['il_ws02', 35988, { from: '2025-09-15T07:12:30.000Z', to: '2026-09-15T07:12:30.000Z' }]],
  ),
  rates: {},
  value: 5916,
};

// WS03. The unit is a company, so its rows count although it signed up long before `seenAt`.
// Goal days 12 November to 11 December (H = 30).
//   28 October to 28 November, 31 days: 12 to 27 November are 16: 6681 × 16 / 31 = 3448.258.
//   28 November to 28 December, 30 days (it ends later in the day than it began, which is no day more):
//   28 November to 11 December are 14: 7235 × 14 / 30 = 3376.333.
//   20 November, from the morning to the evening: a period has at least one day, 1 of 1: 118.
//   28 August to 28 September was over long before the goal's first day: 0 days, never less than 0.
// 3448.258 + 3376.333 + 118 = 6942.591 → 6943. (Each rounded by itself would add up to 6942.)
const WS03: WindowStory = {
  id: 'WS03',
  title:
    'a company: a period over before seenAt, one that began before it, the next, one within a day',
  unit: { unit: NORTH, seenAt: '2025-11-12T16:45:00.000Z' },
  afterHours: 720,
  currency: 'EUR',
  rows: [
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-06-28T08:00:00.000Z' },
      'ws03_1',
      'EUR',
      '2025-10-28T09:10:00.000Z',
      [['il_ws03_1', 6681, { from: '2025-10-28T08:09:00.000Z', to: '2025-11-28T08:09:00.000Z' }]],
    ),
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-06-28T08:00:00.000Z' },
      'ws03_2',
      'EUR',
      '2025-11-28T09:10:00.000Z',
      [['il_ws03_2', 7235, { from: '2025-11-28T08:09:00.000Z', to: '2025-12-28T19:40:00.000Z' }]],
    ),
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-06-28T08:00:00.000Z' },
      'ws03_3',
      'EUR',
      '2025-11-20T19:00:00.000Z',
      [['il_ws03_3', 118, { from: '2025-11-20T09:00:00.000Z', to: '2025-11-20T18:00:00.000Z' }]],
    ),
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-06-28T08:00:00.000Z' },
      'ws03_4',
      'EUR',
      '2025-08-28T09:10:00.000Z',
      [['il_ws03_4', 6140, { from: '2025-08-28T08:09:00.000Z', to: '2025-09-28T08:09:00.000Z' }]],
    ),
  ],
  rates: {},
  value: 6943,
};

// WS04. The unit is the company NORTH; goal days 20 November to 3 December (H = 14). It gave seats back; the
// invoice it had paid for them first has no row. 20 November to 6 December are 16 days, 14 of them count:
// (−3973 + 1589) × 14 / 16 = −2384 × 0.875 = −2086; the next month begins on 6 December, after the goal's
// end: 0. The sum is below 0, so the value is 0 (M12). The 8900 of SOUTH, a company of the same person, do
// not belong to this unit.
const R04: Period = { from: '2025-11-20T09:05:00.000Z', to: '2025-12-06T09:05:00.000Z' };
const WS04: WindowStory = {
  id: 'WS04',
  title: 'a company whose rows add up to less than 0, and another company of its founder',
  unit: { unit: NORTH, seenAt: '2025-11-20T08:20:00.000Z' },
  afterHours: 336,
  currency: 'EUR',
  rows: [
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-06-06T09:00:00.000Z' },
      'ws04_1',
      'EUR',
      '2025-12-06T10:06:47.000Z',
      [
        ['il_ws04_1a', -3973, R04],
        ['il_ws04_1b', 1589, R04],
        ['il_ws04_1c', 2980, { from: '2025-12-06T09:05:00.000Z', to: '2026-01-06T09:05:00.000Z' }],
      ],
    ),
    ...paid(
      { tenantId: SOUTH, userId: ANNA, signedUpAt: '2025-11-21T12:00:00.000Z' },
      'ws04_2',
      'EUR',
      '2025-11-21T13:30:00.000Z',
      [['il_ws04_2', 8900, { from: '2025-11-21T12:29:00.000Z', to: '2025-12-21T12:29:00.000Z' }]],
    ),
  ],
  rates: {},
  value: 0,
};

// WS05. A price of two years: 2 March 2026 to 2 March 2028 are 365 + 366 = 731 days, 29 February 2028
// among them. Goal days 2 March to 30 April (30 + 30 = 60), all inside.
// 71500 × 60 / 731 = 5868.673 → 5869. (With 730 days it would be 5877.)
const WS05: WindowStory = {
  id: 'WS05',
  title: 'a period of two years with a leap day inside',
  unit: { unit: `user:${ANNA}`, seenAt: '2026-03-02T10:00:00.000Z' },
  afterHours: 1440,
  currency: 'EUR',
  rows: paid(
    { tenantId: NORTH, userId: ANNA, signedUpAt: '2026-03-02T10:12:00.000Z' },
    'ws05',
    'EUR',
    '2026-03-02T11:32:00.000Z',
    [['il_ws05', 71500, { from: '2026-03-02T10:31:00.000Z', to: '2028-03-02T10:31:00.000Z' }]],
  ),
  rates: {},
  value: 5869,
};

// WS06. 1776 hours are 74 days, 60 and a trial of 14: 1 August to 13 October (31 + 30 + 13).
// The trial's invoice of 0 has no row.
//   15 August to 15 September: 31 of 31 days: 3490.
//   15 September to 15 October, 30 days: to 13 October 16 + 13 = 29: 4995 × 29 / 30 = 4828.5.
//   14 October to 14 November begins on the day after the goal's last: 0 days.
//   14 November to 14 December begins a month after it: 0 days too, never less than 0.
// 3490 + 4828.5 = 8318.5, a half exactly: away from zero gives 8319 (to even would give 8318).
const WS06: WindowStory = {
  id: 'WS06',
  title:
    '74 days: a trial, a whole month, a month cut by a day, two after the end; the sum is a half',
  unit: { unit: `user:${ANNA}`, seenAt: '2025-08-01T10:02:00.000Z' },
  afterHours: 1776,
  currency: 'EUR',
  rows: [
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-08-01T10:40:00.000Z' },
      'ws06_1',
      'EUR',
      '2025-08-15T12:47:00.000Z',
      [['il_ws06_1', 3490, { from: '2025-08-15T11:45:00.000Z', to: '2025-09-15T11:45:00.000Z' }]],
    ),
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-08-01T10:40:00.000Z' },
      'ws06_2',
      'EUR',
      '2025-09-15T12:47:00.000Z',
      [['il_ws06_2', 4995, { from: '2025-09-15T11:45:00.000Z', to: '2025-10-15T11:45:00.000Z' }]],
    ),
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-08-01T10:40:00.000Z' },
      'ws06_3',
      'EUR',
      '2025-10-14T01:16:00.000Z',
      [['il_ws06_3', 2110, { from: '2025-10-14T00:15:00.000Z', to: '2025-11-14T00:15:00.000Z' }]],
    ),
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-08-01T10:40:00.000Z' },
      'ws06_4',
      'EUR',
      '2025-11-14T01:16:00.000Z',
      [['il_ws06_4', 4995, { from: '2025-11-14T00:15:00.000Z', to: '2025-12-14T00:15:00.000Z' }]],
    ),
  ],
  rates: {},
  value: 8319,
};

// WS07. 350 hours are 14 days and a part that does not count: 3 to 16 December, though `seenAt` is close to
// midnight. SOUTH signed up in July, before the person was seen: its 8900 US cents do not count, so that there
// is no rate for them does not matter. NORTH signed up at the very moment of `seenAt`, which counts, and was
// deleted since (no tenant): 5 December to 5 January are 31 days, though the hours between the two ends are
// 30 days and a bit; 5 to 16 December are 12: 5285 × 12 / 31 = 2045.806 → 2046.
// The 6120 are of a company of another person.
const WS07: WindowStory = {
  id: 'WS07',
  title: 'two companies of one person, one older than the unit, one deleted since',
  unit: { unit: `user:${ANNA}`, seenAt: '2025-12-03T23:40:00.000Z' },
  afterHours: 350,
  currency: 'EUR',
  rows: [
    ...paid(
      { tenantId: SOUTH, userId: ANNA, signedUpAt: '2025-07-10T07:30:00.000Z' },
      'ws07_1',
      'USD',
      '2025-12-10T08:32:00.000Z',
      [['il_ws07_1', 8900, { from: '2025-12-10T07:31:00.000Z', to: '2026-01-10T07:31:00.000Z' }]],
    ),
    ...paid(
      { tenantId: null, userId: ANNA, signedUpAt: '2025-12-03T23:40:00.000Z' },
      'ws07_2',
      'EUR',
      '2025-12-05T23:42:00.000Z',
      [['il_ws07_2', 5285, { from: '2025-12-05T23:11:00.000Z', to: '2026-01-05T00:30:00.000Z' }]],
    ),
    ...paid(
      { tenantId: SOUTH, userId: BO, signedUpAt: '2025-12-04T09:00:00.000Z' },
      'ws07_3',
      'EUR',
      '2025-12-04T10:20:00.000Z',
      [['il_ws07_3', 6120, { from: '2025-12-04T09:19:00.000Z', to: '2026-01-04T09:19:00.000Z' }]],
    ),
  ],
  rates: {},
  value: 2046,
};

// WS08. Goal days 3 March to 1 April (H = 30), goal in SEK; each row at the rates of its own day.
//   USD, 5 March to 5 April, 31 days: 5 March to 1 April are 27 + 1 = 28: 12345 × 28 / 31 = 11150.32258 USD
//   cents. The card failed at first: it was paid on 9 March, and the rates of that day are taken, not those
//   of the period's first day. Both are per EUR, so × 10.7212 / 1.1561: 103403.545.
//   EUR, 23 March to 23 April, 31 days: 23 March to 1 April are 9 + 1 = 10: 4986 × 10 / 31 = 1608.38710;
//   × 10.8125 = 17390.685.
// 103403.545 + 17390.685 = 120794.231 → 120794. (Each rounded by itself would add up to 120795; the rates
// of 5 March would give 119970.)
const WS08: WindowStory = {
  id: 'WS08',
  title: 'two currencies at the rates of two days, one through the euro (USD to SEK)',
  unit: { unit: `user:${ANNA}`, seenAt: '2026-03-03T12:00:00.000Z' },
  afterHours: 720,
  currency: 'SEK',
  rows: [
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2026-03-03T12:25:00.000Z' },
      'ws08_1',
      'USD',
      '2026-03-09T18:41:00.000Z',
      [['il_ws08_1', 12345, { from: '2026-03-05T17:40:00.000Z', to: '2026-04-05T17:40:00.000Z' }]],
    ),
    ...paid(
      { tenantId: SOUTH, userId: ANNA, signedUpAt: '2026-03-20T09:10:00.000Z' },
      'ws08_2',
      'EUR',
      '2026-03-23T10:51:00.000Z',
      [['il_ws08_2', 4986, { from: '2026-03-23T09:50:00.000Z', to: '2026-04-23T09:50:00.000Z' }]],
    ),
  ],
  rates: {
    '2026-03-05': { SEK: '10.6735', USD: '1.1602' },
    '2026-03-09': { SEK: '10.7212', USD: '1.1561' },
    '2026-03-23': { SEK: '10.8125', USD: '1.1544' },
  },
  value: 120794,
};

// WS09. Nobody paid: no row at all is 0, not null, and asks for no rate (M12).
const WS09: WindowStory = {
  id: 'WS09',
  title: 'no row at all',
  unit: { unit: `user:${BO}`, seenAt: '2026-01-08T14:00:00.000Z' },
  afterHours: 1440,
  currency: 'SEK',
  rows: [],
  rates: {},
  value: 0,
};

// WS10. Goal days 29 December to 26 February (H = 60). The latest stored day, 29 December, has no rate
// for Icelandic krónur. An older one, 23 December, has, but only the latest day is asked (M11): the value is
// null, although the row in EUR could be counted.
const WS10: WindowStory = {
  id: 'WS10',
  title: 'a currency the latest stored day has no rate for, though an older day has',
  unit: { unit: `user:${ANNA}`, seenAt: '2025-12-29T20:00:00.000Z' },
  afterHours: 1440,
  currency: 'EUR',
  rows: [
    ...paid(
      { tenantId: NORTH, userId: ANNA, signedUpAt: '2025-12-29T21:00:00.000Z' },
      'ws10_1',
      'ISK',
      '2025-12-29T23:20:14.000Z',
      [['il_ws10_1', 6790, { from: '2025-12-29T22:15:00.000Z', to: '2026-01-29T22:15:00.000Z' }]],
    ),
    ...paid(
      { tenantId: SOUTH, userId: ANNA, signedUpAt: '2026-01-07T08:00:00.000Z' },
      'ws10_2',
      'EUR',
      '2026-01-07T09:45:00.000Z',
      [['il_ws10_2', 3190, { from: '2026-01-07T08:44:00.000Z', to: '2026-02-07T08:44:00.000Z' }]],
    ),
  ],
  rates: {
    '2025-12-23': { GBP: '0.8731', ISK: '147.9', USD: '1.178' },
    '2025-12-29': { GBP: '0.8724', USD: '1.1766' },
  },
  value: null,
};

// WS11. Goal days 9 June to 7 August (H = 60). Paid on 10 June; the latest stored day not after it is 2 June,
// 8 days older, more than 7: null. The rate of 11 June is after the payment and is not taken.
const WS11: WindowStory = {
  id: 'WS11',
  title: 'a rate 8 days old',
  unit: { unit: `user:${ANNA}`, seenAt: '2026-06-09T07:00:00.000Z' },
  afterHours: 1440,
  currency: 'EUR',
  rows: paid(
    { tenantId: NORTH, userId: ANNA, signedUpAt: '2026-06-09T07:20:00.000Z' },
    'ws11',
    'USD',
    '2026-06-10T06:58:00.000Z',
    [['il_ws11', 5490, { from: '2026-06-10T05:57:00.000Z', to: '2026-07-10T05:57:00.000Z' }]],
  ),
  rates: { '2026-06-02': { USD: '1.1633' }, '2026-06-11': { USD: '1.1689' } },
  value: null,
};

// WS12. Goal days 10 to 23 April (H = 14); 14 April to 14 May has 30 days, 14 to 23 April are 10.
// The refund's row carries the period and the `paidAt` of the invoice, so both rows are turned at the rate of
// 14 April: 5437 × 10 / 30 / 1.1725 − 5437 × 10 / 30 / 1.1725 = 0 exactly.
const P12: Period = { from: '2026-04-14T16:20:00.000Z', to: '2026-05-14T16:20:00.000Z' };
const O12: Owner = { tenantId: NORTH, userId: ANNA, signedUpAt: '2026-04-10T10:30:00.000Z' };
const WS12: WindowStory = {
  id: 'WS12',
  title: 'a full refund leaves 0',
  unit: { unit: `user:${ANNA}`, seenAt: '2026-04-10T10:00:00.000Z' },
  afterHours: 336,
  currency: 'EUR',
  rows: [
    ...paid(O12, 'ws12', 'USD', '2026-04-14T17:21:00.000Z', [['il_ws12', 5437, P12]]),
    ...rowsOf(
      {
        source: 'refund',
        sourceId: 're_ws12',
        invoice: 'in_ws12',
        subscription: 'sub_ws12',
        currency: 'USD',
        paidAt: '2026-04-14T17:21:00.000Z',
      },
      [['il_ws12', -5437, P12]],
    ).map((row) => ({ ...row, ...O12 })),
  ],
  rates: { '2026-04-14': { USD: '1.1725' }, '2026-04-20': { USD: '1.183' } },
  value: 0,
};

// WS13 (money review of TAB2S10b; M11 as changed there). Stripe counts forints and Icelandic krónur in
// hundredths, the platform in whole ones: 1250000 is 12 500.00 Ft and 490000 is 4 900.00 kr.
// Goal days 2 February to 3 March 2026 (H = 30: 27 days of February and 3 of March).
//   forints  3 February to 3 March, 28 days, all inside: 12 500 Ft / 384.25 = 32.530904 EUR = 3253.0904 cents
//   krónur   10 February to 10 March, 28 days, 22 of them up to 3 March: 4 900 × 22 / 28 = 3 850 kr;
//            3 850 / 146.2 = 26.333789 EUR = 2633.3789 cents
// Together 5886.4693 → 5886. (With no decimals for both, as the platform counts them, it would be 588647.)
const P13A: Period = { from: '2026-02-03T09:00:00.000Z', to: '2026-03-03T09:00:00.000Z' };
const P13B: Period = { from: '2026-02-10T09:00:00.000Z', to: '2026-03-10T09:00:00.000Z' };
const O13: Owner = { tenantId: NORTH, userId: ANNA, signedUpAt: '2026-02-02T08:30:00.000Z' };
const WS13: WindowStory = {
  id: 'WS13',
  title: 'forints and krónur, which Stripe counts in hundredths, in a goal in euros',
  unit: { unit: `user:${ANNA}`, seenAt: '2026-02-02T08:00:00.000Z' },
  afterHours: 720,
  currency: 'EUR',
  rows: [
    ...paid(O13, 'ws13a', 'HUF', '2026-02-03T09:10:00.000Z', [['il_ws13a', 1250000, P13A]]),
    ...paid(O13, 'ws13b', 'ISK', '2026-02-10T09:10:00.000Z', [['il_ws13b', 490000, P13B]]),
  ],
  rates: { '2026-02-03': { HUF: '384.25' }, '2026-02-10': { ISK: '146.2' } },
  value: 5886,
};

// WS14 (money review of TAB2S10b; M11 as changed there). A goal in forints is counted in whole forints,
// as the platform counts them; what was paid in forints is still Stripe's: 1250050 is 12 500.50 Ft.
// Goal days 2 to 15 February 2026 (H = 14).
//   forints  3 February to 3 March, 28 days, 13 of them up to 15 February:
//            12 500.50 × 13 / 28 = 162 506.5 / 28 = 5803.8036 Ft; no rate is needed
//   euros    5 February to 5 March, 28 days, 11 of them: 49.00 × 11 / 28 = 19.25 EUR;
//            19.25 × 385.4 = 7418.95 Ft
// Together 13222.7536 → 13223. (Without turning the forints it would be 580380.36 + 7418.95 → 587799.)
const P14A: Period = { from: '2026-02-03T09:00:00.000Z', to: '2026-03-03T09:00:00.000Z' };
const P14B: Period = { from: '2026-02-05T11:00:00.000Z', to: '2026-03-05T11:00:00.000Z' };
const O14: Owner = { tenantId: SOUTH, userId: BO, signedUpAt: '2026-02-01T12:00:00.000Z' };
const WS14: WindowStory = {
  id: 'WS14',
  title: 'a goal in forints: what was paid in forints and in euros',
  unit: { unit: SOUTH, seenAt: '2026-02-02T08:00:00.000Z' },
  afterHours: 336,
  currency: 'HUF',
  rows: [
    ...paid(O14, 'ws14a', 'HUF', '2026-02-03T09:10:00.000Z', [['il_ws14a', 1250050, P14A]]),
    ...paid(O14, 'ws14b', 'EUR', '2026-02-05T11:20:00.000Z', [['il_ws14b', 4900, P14B]]),
  ],
  rates: { '2026-02-05': { HUF: '385.4' } },
  value: 13223,
};

export const WINDOW_STORIES: readonly WindowStory[] = [
  WS01,
  WS02,
  WS03,
  WS04,
  WS05,
  WS06,
  WS07,
  WS08,
  WS09,
  WS10,
  WS11,
  WS12,
  WS13,
  WS14,
];
