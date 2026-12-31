// 28 stories of what an invoice, a refund or a dispute writes into `platform.revenue_entries`, each
// answer worked out on paper from the rules M1 to M9 (autobuild/archive/TAB2/steps/TAB2-money.md). The working
// stands above each story and can be followed with a pocket calculator:
//   N       the money without tax: round(net × paid / total), a half away from zero (M3)
//   w, W    the weight of a line, and the sum of the weights (M4)
//   shares  N × w / W before rounding; each is taken down (towards minus infinity), and what is then
//           missing from N goes, one unit each, to the largest remainders, the earlier line first (M5)
// The ids of the lines are not in the order of the lines, on purpose.
// The code is judged by these stories; they are never changed to fit the code.
import type Stripe from 'stripe';
import {
  type InvoiceInput,
  invoiceOf,
  linesOf,
  type MoneyStory,
  type Period,
  rowsOf,
} from './shapes.ts';

// MS01. No tax: total = net = paid = 4537. N = 4537. One line, so it gets all of it.
const P01: Period = { from: '2025-06-03T08:15:00.000Z', to: '2025-07-03T08:15:00.000Z' };
const I01: InvoiceInput = {
  id: 'in_ms01',
  subscription: 'sub_ms01',
  currency: 'eur',
  lines: [{ id: 'il_ms01_a', what: 'Standard, a month', amount: 4537, period: P01 }],
  total: 4537,
  net: 4537,
  paid: 4537,
  paidAt: '2025-06-03T09:20:41.000Z',
};
const MS01: MoneyStory = {
  id: 'MS01',
  title: 'one line, no tax',
  invoice: invoiceOf(I01),
  lines: linesOf(I01),
  returns: [],
  sum: 4537,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms01',
      invoice: 'in_ms01',
      subscription: 'sub_ms01',
      currency: 'EUR',
      paidAt: '2025-06-03T09:20:41.000Z',
    },
    [['il_ms01_a', 4537, P01]],
  ),
};

// MS02. Exclusive tax comes on top and is not in the weights: w = 3499, 1250, 799; W = 5548.
// Tax: 19 % of 3499 = 664.81 → 665, of 1250 = 237.5 → 238; 7 % of 799 = 55.93 → 56.
// total = 5548 + 903 + 56 = 6507, all paid. N = 5548 × 6507 / 6507 = 5548 = W: each line keeps its w.
// (Taking exclusive tax off the weights too would give the first line 3426.)
const P02: Period = { from: '2025-06-21T17:02:10.000Z', to: '2025-07-21T17:02:10.000Z' };
const I02: InvoiceInput = {
  id: 'in_ms02',
  subscription: 'sub_ms02',
  currency: 'eur',
  lines: [
    {
      id: 'il_ms02_c',
      what: 'Standard, a month',
      amount: 3499,
      period: P02,
      taxes: [{ rate: 'txr_de19', amount: 665 }],
    },
    {
      id: 'il_ms02_a',
      what: 'Reports, a month',
      amount: 1250,
      period: P02,
      taxes: [{ rate: 'txr_de19', amount: 238 }],
    },
    {
      id: 'il_ms02_b',
      what: 'Handbook, a month',
      amount: 799,
      period: P02,
      taxes: [{ rate: 'txr_de7', amount: 56 }],
    },
  ],
  total: 6507,
  net: 5548,
  taxes: [903, 56],
  paid: 6507,
  paidAt: '2025-06-21T18:05:33.000Z',
};
const MS02: MoneyStory = {
  id: 'MS02',
  title: 'three lines with exclusive tax at two rates',
  invoice: invoiceOf(I02),
  lines: linesOf(I02),
  returns: [],
  sum: 5548,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms02',
      invoice: 'in_ms02',
      subscription: 'sub_ms02',
      currency: 'EUR',
      paidAt: '2025-06-21T18:05:33.000Z',
    },
    [
      ['il_ms02_c', 3499, P02],
      ['il_ms02_a', 1250, P02],
      ['il_ms02_b', 799, P02],
    ],
  ),
};

// MS03. Inclusive tax is inside the amount and comes off the weight.
// 5900 holds 5900 × 19 / 119 = 942.02 → 942: w = 4958. 2375 holds 2375 × 7 / 107 = 155.37 → 155: w = 2220.
// total = 5900 + 2375 = 8275. `total_excluding_tax` is null, so net = total − every tax, also one that is
// inside the price: 8275 − 942 − 155 = 7178 = W; all paid, so N = 7178 = W.
// (With the amounts as weights the first line would get 5118.)
const P03: Period = { from: '2025-07-08T06:40:00.000Z', to: '2025-08-08T06:40:00.000Z' };
const I03: InvoiceInput = {
  id: 'in_ms03',
  subscription: 'sub_ms03',
  currency: 'eur',
  lines: [
    {
      id: 'il_ms03_b',
      what: 'Standard, a month, tax in the price',
      amount: 5900,
      period: P03,
      taxes: [{ rate: 'txr_de19_in', amount: 942, inclusive: true }],
    },
    {
      id: 'il_ms03_a',
      what: 'Handbook, a month, tax in the price',
      amount: 2375,
      period: P03,
      taxes: [{ rate: 'txr_de7_in', amount: 155, inclusive: true }],
    },
  ],
  total: 8275,
  net: null,
  taxes: [942, 155],
  paid: 8275,
  paidAt: '2025-07-08T07:44:19.000Z',
};
const MS03: MoneyStory = {
  id: 'MS03',
  title: 'two lines with inclusive tax at two rates, and total_excluding_tax is null',
  invoice: invoiceOf(I03),
  lines: linesOf(I03),
  returns: [],
  sum: 7178,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms03',
      invoice: 'in_ms03',
      subscription: 'sub_ms03',
      currency: 'EUR',
      paidAt: '2025-07-08T07:44:19.000Z',
    },
    [
      ['il_ms03_b', 4958, P03],
      ['il_ms03_a', 2220, P03],
    ],
  ),
};

// MS04. 15 % off the first line: 7900 × 0.15 = 1185, leaves 6715. 100 % off the third: 1500, leaves 0.
// Then 1000 off the whole invoice, shared over 6715 + 2650 = 9365: 1000 × 6715 / 9365 = 717.03 → 717,
// the second line 283. So w = 7900 − 1185 − 717 = 5998; 2650 − 283 = 2367; 1500 − 1500 = 0; W = 8365.
// No tax, all paid: N = 8365 = W. The third line's share is 0: it has no row.
const P04: Period = { from: '2025-07-30T12:00:05.000Z', to: '2025-08-30T12:00:05.000Z' };
const I04: InvoiceInput = {
  id: 'in_ms04',
  subscription: 'sub_ms04',
  currency: 'usd',
  lines: [
    {
      id: 'il_ms04_b',
      what: 'Standard, a month',
      amount: 7900,
      period: P04,
      discounts: [
        { id: 'di_ms04_line', amount: 1185 },
        { id: 'di_ms04_whole', amount: 717 },
      ],
    },
    {
      id: 'il_ms04_a',
      what: 'Reports, a month',
      amount: 2650,
      period: P04,
      discounts: [{ id: 'di_ms04_whole', amount: 283 }],
    },
    {
      id: 'il_ms04_c',
      what: 'Extra storage, first month free',
      amount: 1500,
      period: P04,
      discounts: [{ id: 'di_ms04_free', amount: 1500 }],
    },
  ],
  total: 8365,
  net: 8365,
  paid: 8365,
  paidAt: '2025-07-30T13:01:00.000Z',
};
const MS04: MoneyStory = {
  id: 'MS04',
  title: 'a discount on one line, one on the whole invoice, and a line that is free',
  invoice: invoiceOf(I04),
  lines: linesOf(I04),
  returns: [],
  sum: 8365,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms04',
      invoice: 'in_ms04',
      subscription: 'sub_ms04',
      currency: 'USD',
      paidAt: '2025-07-30T13:01:00.000Z',
    },
    [
      ['il_ms04_b', 5998, P04],
      ['il_ms04_a', 2367, P04],
    ],
  ),
};

// MS05. w = 35988 for the year, 1290 for the month; W = 37278. Tax 21 %: 7557.48 → 7557 and
// 270.9 → 271, together 7828. total = 37278 + 7828 = 45106, all paid: N = 37278 = W.
// Each row carries the period of its own line: a year and a month.
const Y05: Period = { from: '2025-09-15T07:12:30.000Z', to: '2026-09-15T07:12:30.000Z' };
const P05: Period = { from: '2025-09-15T07:12:30.000Z', to: '2025-10-15T07:12:30.000Z' };
const I05: InvoiceInput = {
  id: 'in_ms05',
  subscription: 'sub_ms05',
  currency: 'eur',
  lines: [
    {
      id: 'il_ms05_a',
      what: 'Standard, a year',
      amount: 35988,
      period: Y05,
      taxes: [{ rate: 'txr_nl21', amount: 7557 }],
    },
    {
      id: 'il_ms05_b',
      what: 'Reports, a month',
      amount: 1290,
      period: P05,
      taxes: [{ rate: 'txr_nl21', amount: 271 }],
    },
  ],
  total: 45106,
  net: 37278,
  taxes: [7828],
  paid: 45106,
  paidAt: '2025-09-15T08:13:02.000Z',
};
const MS05: MoneyStory = {
  id: 'MS05',
  title: 'a price of a year beside one of a month',
  invoice: invoiceOf(I05),
  lines: linesOf(I05),
  returns: [],
  sum: 37278,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms05',
      invoice: 'in_ms05',
      subscription: 'sub_ms05',
      currency: 'EUR',
      paidAt: '2025-09-15T08:13:02.000Z',
    },
    [
      ['il_ms05_a', 35988, Y05],
      ['il_ms05_b', 1290, P05],
    ],
  ),
};

// MS06. From 3 to 5 seats of 1500 with 17 of 31 days left: 4500 × 17 / 31 = 2467.74 comes back
// (−2468), 7500 × 17 / 31 = 4112.90 is new (4113). W = −2468 + 4113 = 1645 = total = net = paid = N.
// The credit is a row of its own, below 0.
const P06: Period = { from: '2025-10-20T10:30:00.000Z', to: '2025-11-06T10:30:00.000Z' };
const I06: InvoiceInput = {
  id: 'in_ms06',
  subscription: 'sub_ms06',
  currency: 'eur',
  lines: [
    { id: 'il_ms06_b', what: 'Unused time on 3 × Standard', amount: -2468, period: P06 },
    { id: 'il_ms06_a', what: 'Remaining time on 5 × Standard', amount: 4113, period: P06 },
  ],
  total: 1645,
  net: 1645,
  paid: 1645,
  paidAt: '2025-10-20T11:31:12.000Z',
};
const MS06: MoneyStory = {
  id: 'MS06',
  title: 'seats added in the middle of a month',
  invoice: invoiceOf(I06),
  lines: linesOf(I06),
  returns: [],
  sum: 1645,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms06',
      invoice: 'in_ms06',
      subscription: 'sub_ms06',
      currency: 'EUR',
      paidAt: '2025-10-20T11:31:12.000Z',
    },
    [
      ['il_ms06_b', -2468, P06],
      ['il_ms06_a', 4113, P06],
    ],
  ),
};

// MS07. From 5 to 2 seats of 1490 with 16 of 30 days left: −7450 × 16 / 30 = −3973.33 → −3973 and
// 2980 × 16 / 30 = 1589.33 → 1589; the next month costs 2980. W = −3973 + 1589 + 2980 = 596.
// Tax 19 %, below 0 on the credit: −754.87 → −755, 301.91 → 302, 566.2 → 566; together 113.
// total = 596 + 113 = 709, all paid: N = 596 = W. The rows belong to two periods.
const R07: Period = { from: '2025-11-20T09:05:00.000Z', to: '2025-12-06T09:05:00.000Z' };
const P07: Period = { from: '2025-12-06T09:05:00.000Z', to: '2026-01-06T09:05:00.000Z' };
const I07: InvoiceInput = {
  id: 'in_ms07',
  subscription: 'sub_ms07',
  currency: 'eur',
  lines: [
    {
      id: 'il_ms07_c',
      what: 'Unused time on 5 × Standard',
      amount: -3973,
      period: R07,
      taxes: [{ rate: 'txr_de19', amount: -755 }],
    },
    {
      id: 'il_ms07_b',
      what: 'Remaining time on 2 × Standard',
      amount: 1589,
      period: R07,
      taxes: [{ rate: 'txr_de19', amount: 302 }],
    },
    {
      id: 'il_ms07_a',
      what: '2 × Standard, a month',
      amount: 2980,
      period: P07,
      taxes: [{ rate: 'txr_de19', amount: 566 }],
    },
  ],
  total: 709,
  net: 596,
  taxes: [113],
  paid: 709,
  paidAt: '2025-12-06T10:06:47.000Z',
};
const MS07: MoneyStory = {
  id: 'MS07',
  title: 'seats removed: the credit lowers the next invoice',
  invoice: invoiceOf(I07),
  lines: linesOf(I07),
  returns: [],
  sum: 596,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms07',
      invoice: 'in_ms07',
      subscription: 'sub_ms07',
      currency: 'EUR',
      paidAt: '2025-12-06T10:06:47.000Z',
    },
    [
      ['il_ms07_c', -3973, R07],
      ['il_ms07_b', 1589, R07],
      ['il_ms07_a', 2980, P07],
    ],
  ),
};

// MS08. w = 3170, 1825; W = net = 4995. Tax 20 %: 634 + 365 = 999; total = 5994. The balance pays 2655,
// the card 3339. N = 4995 × 3339 / 5994 = 2782.5, a half exactly: away from zero gives 2783
// (to even would give 2782).
// Shares: 2783 × 3170 / 4995 = 1766.188 and 2783 × 1825 / 4995 = 1016.812; down 1766 + 1016 = 2782;
// 1 left, to the second line (.812): 1766 and 1017.
const P08: Period = { from: '2026-01-12T14:20:00.000Z', to: '2026-02-12T14:20:00.000Z' };
const I08: InvoiceInput = {
  id: 'in_ms08',
  subscription: 'sub_ms08',
  currency: 'gbp',
  lines: [
    {
      id: 'il_ms08_b',
      what: 'Standard, a month',
      amount: 3170,
      period: P08,
      taxes: [{ rate: 'txr_gb20', amount: 634 }],
    },
    {
      id: 'il_ms08_a',
      what: 'Reports, a month',
      amount: 1825,
      period: P08,
      taxes: [{ rate: 'txr_gb20', amount: 365 }],
    },
  ],
  total: 5994,
  net: 4995,
  taxes: [999],
  paid: 3339,
  paidAt: '2026-01-12T15:21:08.000Z',
};
const MS08: MoneyStory = {
  id: 'MS08',
  title: "the customer's balance pays a part, and the money without tax ends on a half",
  invoice: invoiceOf(I08),
  lines: linesOf(I08),
  returns: [],
  sum: 2783,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms08',
      invoice: 'in_ms08',
      subscription: 'sub_ms08',
      currency: 'GBP',
      paidAt: '2026-01-12T15:21:08.000Z',
    },
    [
      ['il_ms08_b', 1766, P08],
      ['il_ms08_a', 1017, P08],
    ],
  ),
};

// MS09. total = 3515 + 668 (19 % = 667.85) = 4183, all from the balance: paid = 0, so no row (M2).
const P09: Period = { from: '2026-01-25T05:00:00.000Z', to: '2026-02-25T05:00:00.000Z' };
const I09: InvoiceInput = {
  id: 'in_ms09',
  subscription: 'sub_ms09',
  currency: 'eur',
  lines: [
    {
      id: 'il_ms09_a',
      what: 'Standard, a month',
      amount: 3515,
      period: P09,
      taxes: [{ rate: 'txr_de19', amount: 668 }],
    },
  ],
  total: 4183,
  net: 3515,
  taxes: [668],
  paid: 0,
  paidAt: '2026-01-25T06:00:00.000Z',
};
const MS09: MoneyStory = {
  id: 'MS09',
  title: "the customer's balance pays all of it",
  invoice: invoiceOf(I09),
  lines: linesOf(I09),
  returns: [],
  sum: 0,
  rows: [],
};

// MS10. The invoice a trial begins with: total = 0 and paid = 0, so no row, and nothing is divided by 0.
const P10: Period = { from: '2025-08-01T11:45:00.000Z', to: '2025-08-15T11:45:00.000Z' };
const I10: InvoiceInput = {
  id: 'in_ms10',
  subscription: 'sub_ms10',
  currency: 'eur',
  lines: [{ id: 'il_ms10_a', what: 'Trial of 14 days', amount: 0, period: P10 }],
  total: 0,
  net: 0,
  paid: 0,
  paidAt: '2025-08-01T12:45:00.000Z',
};
const MS10: MoneyStory = {
  id: 'MS10',
  title: "a trial's invoice of 0",
  invoice: invoiceOf(I10),
  lines: linesOf(I10),
  returns: [],
  sum: 0,
  rows: [],
};

// MS11. total = −5215 + 2086 = −3129: a credit, kept in the customer's balance. Nothing was paid: no row.
// (It counts later, by what the next invoice asks less: MS08.)
const P11: Period = { from: '2025-08-19T16:10:00.000Z', to: '2025-09-04T16:10:00.000Z' };
const I11: InvoiceInput = {
  id: 'in_ms11',
  subscription: 'sub_ms11',
  currency: 'eur',
  lines: [
    { id: 'il_ms11_a', what: 'Unused time on 5 × Standard', amount: -5215, period: P11 },
    { id: 'il_ms11_b', what: 'Remaining time on 2 × Standard', amount: 2086, period: P11 },
  ],
  total: -3129,
  net: -3129,
  paid: 0,
  paidAt: '2025-08-19T17:10:00.000Z',
};
const MS11: MoneyStory = {
  id: 'MS11',
  title: 'a total below 0',
  invoice: invoiceOf(I11),
  lines: linesOf(I11),
  returns: [],
  sum: 0,
  rows: [],
};

// MS12. total = 5300 + 1007 (19 %) = 6307, marked as paid by a bank transfer Stripe never saw:
// paid = amount_paid − amount_paid_off_stripe = 6307 − 6307 = 0, so no row.
const P12: Period = { from: '2025-09-02T08:00:00.000Z', to: '2025-10-02T08:00:00.000Z' };
const I12: InvoiceInput = {
  id: 'in_ms12',
  subscription: 'sub_ms12',
  currency: 'eur',
  lines: [
    {
      id: 'il_ms12_a',
      what: 'Standard, a month',
      amount: 5300,
      period: P12,
      taxes: [{ rate: 'txr_de19', amount: 1007 }],
    },
  ],
  total: 6307,
  net: 5300,
  taxes: [1007],
  paid: 6307,
  paidOffStripe: 6307,
  paidAt: '2025-09-09T09:30:00.000Z',
};
const MS12: MoneyStory = {
  id: 'MS12',
  title: 'paid outside Stripe',
  invoice: invoiceOf(I12),
  lines: linesOf(I12),
  returns: [],
  sum: 0,
  rows: [],
};

// MS13. An advertising budget: `parent` is null, so it is no subscription revenue (M1): no row.
const P13: Period = { from: '2025-10-07T13:00:00.000Z', to: '2025-10-07T13:00:00.000Z' };
const I13: InvoiceInput = {
  id: 'in_ms13',
  subscription: null,
  currency: 'usd',
  lines: [{ id: 'il_ms13_a', what: 'Advertising budget', amount: 25813, period: P13 }],
  total: 25813,
  net: 25813,
  paid: 25813,
  paidAt: '2025-10-07T14:00:00.000Z',
};
const MS13: MoneyStory = {
  id: 'MS13',
  title: 'an invoice without a subscription',
  invoice: invoiceOf(I13),
  lines: linesOf(I13),
  returns: [],
  sum: 0,
  rows: [],
};

// MS14. `total_excluding_tax` is null. Tax: 6.25 % of 5490 = 343.13 → 343, 2 % = 109.8 → 110.
// total = 5490 + 453 = 5943; net = 5943 − 343 − 110 = 5490. 1500 of the 5943 came outside Stripe:
// paid = 4443. N = 5490 × 4443 / 5943 = 4104.336 → 4104. One line: it gets all of it.
const P14: Period = { from: '2025-11-04T19:25:00.000Z', to: '2025-12-04T19:25:00.000Z' };
const I14: InvoiceInput = {
  id: 'in_ms14',
  subscription: 'sub_ms14',
  currency: 'usd',
  lines: [
    {
      id: 'il_ms14_a',
      what: 'Standard, a month',
      amount: 5490,
      period: P14,
      taxes: [
        { rate: 'txr_us_state', amount: 343 },
        { rate: 'txr_us_city', amount: 110 },
      ],
    },
  ],
  total: 5943,
  net: null,
  taxes: [343, 110],
  paid: 5943,
  paidOffStripe: 1500,
  paidAt: '2025-11-04T20:27:51.000Z',
};
const MS14: MoneyStory = {
  id: 'MS14',
  title: 'total_excluding_tax is null, two taxes, and a part paid outside Stripe',
  invoice: invoiceOf(I14),
  lines: linesOf(I14),
  returns: [],
  sum: 4104,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms14',
      invoice: 'in_ms14',
      subscription: 'sub_ms14',
      currency: 'USD',
      paidAt: '2025-11-04T20:27:51.000Z',
    },
    [['il_ms14_a', 4104, P14]],
  ),
};

// MS15. Twelve lines; the invoice carries ten of them. All twelve:
// 1190 + 845 + 2310 + 475 + 1560 + 999 + 3205 + 640 + 1785 + 1127 = 14136, + 2450 + 733 = 17319 = W.
// No tax, all paid: N = 17319 = W, each line keeps its amount.
// (With the first ten alone as weights the first line would get 1458.)
const P15: Period = { from: '2025-11-18T03:30:00.000Z', to: '2025-12-18T03:30:00.000Z' };
const I15: InvoiceInput = {
  id: 'in_ms15',
  subscription: 'sub_ms15',
  currency: 'usd',
  lines: [
    { id: 'il_ms15_l', what: 'Standard, a month', amount: 1190, period: P15 },
    { id: 'il_ms15_k', what: 'Reports, a month', amount: 845, period: P15 },
    { id: 'il_ms15_j', what: 'Extra storage, a month', amount: 2310, period: P15 },
    { id: 'il_ms15_i', what: 'Own domain, a month', amount: 475, period: P15 },
    { id: 'il_ms15_h', what: 'Portal, a month', amount: 1560, period: P15 },
    { id: 'il_ms15_g', what: 'API, a month', amount: 999, period: P15 },
    { id: 'il_ms15_f', what: 'Assistant, a month', amount: 3205, period: P15 },
    { id: 'il_ms15_e', what: 'Print, a month', amount: 640, period: P15 },
    { id: 'il_ms15_d', what: 'Planning, a month', amount: 1785, period: P15 },
    { id: 'il_ms15_c', what: 'Inbox, a month', amount: 1127, period: P15 },
    { id: 'il_ms15_b', what: 'Entities, a month', amount: 2450, period: P15 },
    { id: 'il_ms15_a', what: 'Currencies, a month', amount: 733, period: P15 },
  ],
  total: 17319,
  net: 17319,
  paid: 17319,
  paidAt: '2025-11-18T04:31:26.000Z',
};
const MS15: MoneyStory = {
  id: 'MS15',
  title: 'twelve lines, two of them beyond what the invoice carries',
  invoice: invoiceOf(I15),
  lines: linesOf(I15),
  returns: [],
  sum: 17319,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms15',
      invoice: 'in_ms15',
      subscription: 'sub_ms15',
      currency: 'USD',
      paidAt: '2025-11-18T04:31:26.000Z',
    },
    [
      ['il_ms15_l', 1190, P15],
      ['il_ms15_k', 845, P15],
      ['il_ms15_j', 2310, P15],
      ['il_ms15_i', 475, P15],
      ['il_ms15_h', 1560, P15],
      ['il_ms15_g', 999, P15],
      ['il_ms15_f', 3205, P15],
      ['il_ms15_e', 640, P15],
      ['il_ms15_d', 1785, P15],
      ['il_ms15_c', 1127, P15],
      ['il_ms15_b', 2450, P15],
      ['il_ms15_a', 733, P15],
    ],
  ),
};

// MS16. Kuwaiti dinars: three decimals, 6790 is KWD 6.790. W = 3093 + 2431 + 1266 = 6790 = total = net;
// the balance pays 1940, the card 4850. N = 4850, which is 5/7 of W, so a share is w × 5 / 7:
// 15465 / 7 = 2209 rest 2; 12155 / 7 = 1736 rest 3; 6330 / 7 = 904 rest 2. Down: 4849; 1 left.
// The largest rest is the second line's, though 3/7 is below a half: 2209, 1737, 904.
// (Each rounded by itself would add up to 4849 only.)
const P16: Period = { from: '2025-12-29T22:15:00.000Z', to: '2026-01-29T22:15:00.000Z' };
const I16: InvoiceInput = {
  id: 'in_ms16',
  subscription: 'sub_ms16',
  currency: 'kwd',
  lines: [
    { id: 'il_ms16_b', what: 'Standard, a month', amount: 3093, period: P16 },
    { id: 'il_ms16_c', what: 'Reports, a month', amount: 2431, period: P16 },
    { id: 'il_ms16_a', what: 'Portal, a month', amount: 1266, period: P16 },
  ],
  total: 6790,
  net: 6790,
  paid: 4850,
  paidAt: '2025-12-29T23:20:14.000Z',
};
const MS16: MoneyStory = {
  id: 'MS16',
  title: 'three decimals (KWD), three lines whose shares leave 1 unit over',
  invoice: invoiceOf(I16),
  lines: linesOf(I16),
  returns: [],
  sum: 4850,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms16',
      invoice: 'in_ms16',
      subscription: 'sub_ms16',
      currency: 'KWD',
      paidAt: '2025-12-29T23:20:14.000Z',
    },
    [
      ['il_ms16_b', 2209, P16],
      ['il_ms16_c', 1737, P16],
      ['il_ms16_a', 904, P16],
    ],
  ),
};

// MS17. W = 1446 + 2113 + 2887 = 6446 = total = net; the balance pays 1758, the card 4688. N = 4688, which
// is 8/11 of W: 11568 / 11 = 1051 rest 7; 16904 / 11 = 1536 rest 8; 23096 / 11 = 2099 rest 7.
// Down: 4686; 2 left. The first unit goes to the second line (rest 8); lines one and three are equal
// (rest 7), and the earlier one gets the second unit: 1052, 1537, 2099.
// (Neither the larger line nor the smaller id wins; each rounded by itself would add up to 4689.)
const P17: Period = { from: '2026-02-03T09:50:00.000Z', to: '2026-03-03T09:50:00.000Z' };
const I17: InvoiceInput = {
  id: 'in_ms17',
  subscription: 'sub_ms17',
  currency: 'eur',
  lines: [
    { id: 'il_ms17_c', what: 'Reports, a month', amount: 1446, period: P17 },
    { id: 'il_ms17_b', what: 'Portal, a month', amount: 2113, period: P17 },
    { id: 'il_ms17_a', what: 'Standard, a month', amount: 2887, period: P17 },
  ],
  total: 6446,
  net: 6446,
  paid: 4688,
  paidAt: '2026-02-03T10:55:39.000Z',
};
const MS17: MoneyStory = {
  id: 'MS17',
  title: 'three lines whose shares leave 2 units over, with a tie for the second',
  invoice: invoiceOf(I17),
  lines: linesOf(I17),
  returns: [],
  sum: 4688,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms17',
      invoice: 'in_ms17',
      subscription: 'sub_ms17',
      currency: 'EUR',
      paidAt: '2026-02-03T10:55:39.000Z',
    },
    [
      ['il_ms17_c', 1052, P17],
      ['il_ms17_b', 1537, P17],
      ['il_ms17_a', 2099, P17],
    ],
  ),
};

// MS18. W = −2471 + 2886 + 4112 = 4527 = total = net; the balance pays 2012, the card 2515. N = 2515, which
// is 5/9 of W: −12355 / 9 = −1372.78, down (towards minus infinity) −1373 rest 2; 14430 / 9 = 1603 rest 3;
// 20560 / 9 = 2284 rest 4. Down: 2514; 1 left, to the third line: −1373, 1603, 2285.
// (Cutting −1372.78 off to −1372 would leave nothing to give out.)
// Refund of 2012, no tax in it: 4/9 of W: −9884 / 9 = −1098.22, down −1099 rest 7; 11544 / 9 = 1282 rest 6;
// 16448 / 9 = 1827 rest 5. Down: 2010; 2 left, to the first (7) and the second (6): −1098, 1283, 1827.
// Written with the other sign: +1098, −1283, −1827; together −2012.
// (Shared over the invoice's rows instead of the weights, against M9: 2012 / 2515 = 4/5 of −1373, 1603 and
// 2285 is −1098.4, 1282.4 and 1828, which gives −1098, 1282, 1828.)
const R18: Period = { from: '2026-02-19T15:35:00.000Z', to: '2026-03-07T15:35:00.000Z' };
const P18: Period = { from: '2026-03-07T15:35:00.000Z', to: '2026-04-07T15:35:00.000Z' };
const I18: InvoiceInput = {
  id: 'in_ms18',
  subscription: 'sub_ms18',
  currency: 'eur',
  lines: [
    { id: 'il_ms18_a', what: 'Unused time on 3 × Standard', amount: -2471, period: R18 },
    { id: 'il_ms18_c', what: 'Remaining time on 3 × Plus', amount: 2886, period: R18 },
    { id: 'il_ms18_b', what: '3 × Plus, a month', amount: 4112, period: P18 },
  ],
  total: 4527,
  net: 4527,
  paid: 2515,
  paidAt: '2026-03-07T16:36:55.000Z',
};
const MS18: MoneyStory = {
  id: 'MS18',
  title: 'a line below 0 takes part in the sharing-out, and its row of a refund is above 0',
  invoice: invoiceOf(I18),
  lines: linesOf(I18),
  returns: [{ source: 'refund', id: 're_ms18', amount: 2012, sum: -2012 }],
  sum: 2515,
  rows: [
    ...rowsOf(
      {
        source: 'invoice',
        sourceId: 'in_ms18',
        invoice: 'in_ms18',
        subscription: 'sub_ms18',
        currency: 'EUR',
        paidAt: '2026-03-07T16:36:55.000Z',
      },
      [
        ['il_ms18_a', -1373, R18],
        ['il_ms18_c', 1603, R18],
        ['il_ms18_b', 2285, P18],
      ],
    ),
    ...rowsOf(
      {
        source: 'refund',
        sourceId: 're_ms18',
        invoice: 'in_ms18',
        subscription: 'sub_ms18',
        currency: 'EUR',
        paidAt: '2026-03-07T16:36:55.000Z',
      },
      [
        ['il_ms18_a', 1098, R18],
        ['il_ms18_c', -1283, R18],
        ['il_ms18_b', -1827, P18],
      ],
    ),
  ],
};

// MS19. Yen have no decimals: 5461 is ¥5461. `total_excluding_tax` and `total_taxes` are both null: net =
// total = 3981 + 1480 = 5461 = paid = N = W. `paid_at` is null too, so `paidAt` is `created`: one hour
// before the moment given to the builder.
const P19: Period = { from: '2026-03-16T01:10:00.000Z', to: '2026-04-16T01:10:00.000Z' };
const I19: InvoiceInput = {
  id: 'in_ms19',
  subscription: 'sub_ms19',
  currency: 'jpy',
  lines: [
    { id: 'il_ms19_b', what: '3 × Standard, a month', amount: 3981, period: P19 },
    { id: 'il_ms19_a', what: 'Reports, a month', amount: 1480, period: P19 },
  ],
  total: 5461,
  net: null,
  paid: 5461,
  paidAt: '2026-03-16T02:10:00.000Z',
};
const S19: Stripe.Invoice = invoiceOf(I19);
const MS19: MoneyStory = {
  id: 'MS19',
  title: 'no decimals (JPY), no tax fields at all, and no paid_at',
  invoice: { ...S19, status_transitions: { ...S19.status_transitions, paid_at: null } },
  lines: linesOf(I19),
  returns: [],
  sum: 5461,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms19',
      invoice: 'in_ms19',
      subscription: 'sub_ms19',
      currency: 'JPY',
      paidAt: '2026-03-16T01:10:00.000Z',
    },
    [
      ['il_ms19_b', 3981, P19],
      ['il_ms19_a', 1480, P19],
    ],
  ),
};

// MS20. total = 6490 + 1233 (19 % = 1233.1) = 7723; 3000 of it is paid, but the invoice is still `open`:
// only a `paid` invoice counts (M1), so no row yet.
const P20: Period = { from: '2026-03-27T18:00:00.000Z', to: '2026-04-27T18:00:00.000Z' };
const I20: InvoiceInput = {
  id: 'in_ms20',
  subscription: 'sub_ms20',
  currency: 'eur',
  lines: [
    {
      id: 'il_ms20_a',
      what: 'Standard, a month',
      amount: 6490,
      period: P20,
      taxes: [{ rate: 'txr_de19', amount: 1233 }],
    },
  ],
  total: 7723,
  net: 6490,
  taxes: [1233],
  paid: 3000,
  paidAt: '2026-03-27T19:00:00.000Z',
  status: 'open',
};
const MS20: MoneyStory = {
  id: 'MS20',
  title: 'an open invoice of which a part is paid',
  invoice: invoiceOf(I20),
  lines: linesOf(I20),
  returns: [],
  sum: 0,
  rows: [],
};

// MS21. A swap to a plan of the same price: −1235 + 1235, so W = 0. The 837 are the postage of a card
// reader, which no line holds: total = net = paid = 837 = N. With W = 0 all of it goes to the first line
// (M4), also when that line is below 0 itself: one row of 837.
// Refund of 412: round(412 × 837 / 837) = 412, also all to the first line: −412.
const P21: Period = { from: '2026-04-09T07:55:00.000Z', to: '2026-04-22T07:55:00.000Z' };
const I21: InvoiceInput = {
  id: 'in_ms21',
  subscription: 'sub_ms21',
  currency: 'eur',
  lines: [
    { id: 'il_ms21_b', what: 'Unused time on Standard', amount: -1235, period: P21 },
    { id: 'il_ms21_a', what: 'Remaining time on Standard 2026', amount: 1235, period: P21 },
  ],
  total: 837,
  net: 837,
  paid: 837,
  paidAt: '2026-04-09T08:58:20.000Z',
};
const MS21: MoneyStory = {
  id: 'MS21',
  title: 'the weights add up to 0: the first line gets all of it',
  invoice: {
    ...invoiceOf(I21),
    amount_shipping: 837,
    shipping_cost: { amount_subtotal: 837, amount_tax: 0, amount_total: 837, shipping_rate: null },
  },
  lines: linesOf(I21),
  returns: [{ source: 'refund', id: 're_ms21', amount: 412, sum: -412 }],
  offNet: 'the postage of 837 is in the total and in no line',
  sum: 837,
  rows: [
    ...rowsOf(
      {
        source: 'invoice',
        sourceId: 'in_ms21',
        invoice: 'in_ms21',
        subscription: 'sub_ms21',
        currency: 'EUR',
        paidAt: '2026-04-09T08:58:20.000Z',
      },
      [['il_ms21_b', 837, P21]],
    ),
    ...rowsOf(
      {
        source: 'refund',
        sourceId: 're_ms21',
        invoice: 'in_ms21',
        subscription: 'sub_ms21',
        currency: 'EUR',
        paidAt: '2026-04-09T08:58:20.000Z',
      },
      [['il_ms21_b', -412, P21]],
    ),
  ],
};

// MS22. w = 2940, 1275, 633; W = net = 4848. Tax 8.1 %: 238.14 → 238, 103.28 → 103, 51.27 → 51; 392.
// total = 5240; the balance pays 1111, the card 4129. N = 4848 × 4129 / 5240 = 3820.113 → 3820.
// Shares: 3820 × 2940 / 4848 = 2316.584; × 1275 = 1004.641; × 633 = 498.775. Down: 3818; 2 left, to the
// third (.775) and the second (.641): 2316, 1005, 499.
// Full refund: R = 4129, all the card paid. The same N and the same shares, below 0: exactly 0 is left.
const P22: Period = { from: '2026-04-14T20:05:00.000Z', to: '2026-05-14T20:05:00.000Z' };
const I22: InvoiceInput = {
  id: 'in_ms22',
  subscription: 'sub_ms22',
  currency: 'chf',
  lines: [
    {
      id: 'il_ms22_a',
      what: 'Standard, a month',
      amount: 2940,
      period: P22,
      taxes: [{ rate: 'txr_ch81', amount: 238 }],
    },
    {
      id: 'il_ms22_c',
      what: 'Reports, a month',
      amount: 1275,
      period: P22,
      taxes: [{ rate: 'txr_ch81', amount: 103 }],
    },
    {
      id: 'il_ms22_b',
      what: 'Own domain, a month',
      amount: 633,
      period: P22,
      taxes: [{ rate: 'txr_ch81', amount: 51 }],
    },
  ],
  total: 5240,
  net: 4848,
  taxes: [392],
  paid: 4129,
  paidAt: '2026-04-14T21:09:43.000Z',
};
const MS22: MoneyStory = {
  id: 'MS22',
  title: 'a full refund of an invoice the balance paid in part leaves exactly 0',
  invoice: invoiceOf(I22),
  lines: linesOf(I22),
  returns: [{ source: 'refund', id: 're_ms22', amount: 4129, sum: -3820 }],
  sum: 3820,
  rows: [
    ...rowsOf(
      {
        source: 'invoice',
        sourceId: 'in_ms22',
        invoice: 'in_ms22',
        subscription: 'sub_ms22',
        currency: 'CHF',
        paidAt: '2026-04-14T21:09:43.000Z',
      },
      [
        ['il_ms22_a', 2316, P22],
        ['il_ms22_c', 1005, P22],
        ['il_ms22_b', 499, P22],
      ],
    ),
    ...rowsOf(
      {
        source: 'refund',
        sourceId: 're_ms22',
        invoice: 'in_ms22',
        subscription: 'sub_ms22',
        currency: 'CHF',
        paidAt: '2026-04-14T21:09:43.000Z',
      },
      [
        ['il_ms22_a', -2316, P22],
        ['il_ms22_c', -1005, P22],
        ['il_ms22_b', -499, P22],
      ],
    ),
  ],
};

// MS23. Tax in the price: 4790 × 21 / 121 = 831.32 → 831, w = 3959; 1640 × 9 / 109 = 135.41 → 135,
// w = 1505. total = 6430, net = 5464 = W; all paid: N = 5464, the rows are the weights.
// Part refund R = 2145, tax in it: 2145 × 5464 / 6430 = 1822.750 → 1823.
// Shares: 1823 × 3959 / 5464 = 1320.874; 1823 × 1505 / 5464 = 502.126. Down: 1822; 1 left, to the first
// line: 1321 and 502, written below 0.
const P23: Period = { from: '2026-04-28T11:15:00.000Z', to: '2026-05-28T11:15:00.000Z' };
const I23: InvoiceInput = {
  id: 'in_ms23',
  subscription: 'sub_ms23',
  currency: 'eur',
  lines: [
    {
      id: 'il_ms23_b',
      what: 'Standard, a month, tax in the price',
      amount: 4790,
      period: P23,
      taxes: [{ rate: 'txr_nl21_in', amount: 831, inclusive: true }],
    },
    {
      id: 'il_ms23_a',
      what: 'Handbook, a month, tax in the price',
      amount: 1640,
      period: P23,
      taxes: [{ rate: 'txr_nl9_in', amount: 135, inclusive: true }],
    },
  ],
  total: 6430,
  net: 5464,
  taxes: [831, 135],
  paid: 6430,
  paidAt: '2026-04-28T12:16:37.000Z',
};
const MS23: MoneyStory = {
  id: 'MS23',
  title: 'a part refund with tax in it',
  invoice: invoiceOf(I23),
  lines: linesOf(I23),
  returns: [{ source: 'refund', id: 're_ms23', amount: 2145, sum: -1823 }],
  sum: 5464,
  rows: [
    ...rowsOf(
      {
        source: 'invoice',
        sourceId: 'in_ms23',
        invoice: 'in_ms23',
        subscription: 'sub_ms23',
        currency: 'EUR',
        paidAt: '2026-04-28T12:16:37.000Z',
      },
      [
        ['il_ms23_b', 3959, P23],
        ['il_ms23_a', 1505, P23],
      ],
    ),
    ...rowsOf(
      {
        source: 'refund',
        sourceId: 're_ms23',
        invoice: 'in_ms23',
        subscription: 'sub_ms23',
        currency: 'EUR',
        paidAt: '2026-04-28T12:16:37.000Z',
      },
      [
        ['il_ms23_b', -1321, P23],
        ['il_ms23_a', -502, P23],
      ],
    ),
  ],
};

// MS24. w = 3215, 2140, 1070; W = net = 6425. Tax 20 %: 643 + 428 + 214 = 1285; total = 7710, all paid:
// N = 6425, the rows are the weights.
// First refund 2871: 2871 × 6425 / 7710 = 2392.5, a half: 2393, written −2393 (not −2392).
//   Shares: 2393 × 3215 / 6425 = 1197.431; × 2140 = 797.046; × 1070 = 398.523. Down: 2392; 1 left, to the
//   third line: 1197, 797, 399.
// Second refund 4839 (the rest): 4839 × 6425 / 7710 = 4032.5 → 4033.
//   Shares: 4033 × 3215 / 6425 = 2018.069; × 2140 = 1343.287; × 1070 = 671.644. Down: 4032; 1 left, to the
//   third line: 2018, 1343, 672.
// Together they take back 6426, one more than was paid, and 1071 from the third line: accepted (M7).
const P24: Period = { from: '2026-05-06T06:25:00.000Z', to: '2026-06-06T06:25:00.000Z' };
const I24: InvoiceInput = {
  id: 'in_ms24',
  subscription: 'sub_ms24',
  currency: 'gbp',
  lines: [
    {
      id: 'il_ms24_b',
      what: 'Standard, a month',
      amount: 3215,
      period: P24,
      taxes: [{ rate: 'txr_gb20', amount: 643 }],
    },
    {
      id: 'il_ms24_a',
      what: 'Portal, a month',
      amount: 2140,
      period: P24,
      taxes: [{ rate: 'txr_gb20', amount: 428 }],
    },
    {
      id: 'il_ms24_c',
      what: 'Reports, a month',
      amount: 1070,
      period: P24,
      taxes: [{ rate: 'txr_gb20', amount: 214 }],
    },
  ],
  total: 7710,
  net: 6425,
  taxes: [1285],
  paid: 7710,
  paidAt: '2026-05-06T07:28:16.000Z',
};
const MS24: MoneyStory = {
  id: 'MS24',
  title: 'two part refunds, each on a half, whose shares leave a unit over',
  invoice: invoiceOf(I24),
  lines: linesOf(I24),
  returns: [
    { source: 'refund', id: 're_ms24_1', amount: 2871, sum: -2393 },
    { source: 'refund', id: 're_ms24_2', amount: 4839, sum: -4033 },
  ],
  sum: 6425,
  rows: [
    ...rowsOf(
      {
        source: 'invoice',
        sourceId: 'in_ms24',
        invoice: 'in_ms24',
        subscription: 'sub_ms24',
        currency: 'GBP',
        paidAt: '2026-05-06T07:28:16.000Z',
      },
      [
        ['il_ms24_b', 3215, P24],
        ['il_ms24_a', 2140, P24],
        ['il_ms24_c', 1070, P24],
      ],
    ),
    ...rowsOf(
      {
        source: 'refund',
        sourceId: 're_ms24_1',
        invoice: 'in_ms24',
        subscription: 'sub_ms24',
        currency: 'GBP',
        paidAt: '2026-05-06T07:28:16.000Z',
      },
      [
        ['il_ms24_b', -1197, P24],
        ['il_ms24_a', -797, P24],
        ['il_ms24_c', -399, P24],
      ],
    ),
    ...rowsOf(
      {
        source: 'refund',
        sourceId: 're_ms24_2',
        invoice: 'in_ms24',
        subscription: 'sub_ms24',
        currency: 'GBP',
        paidAt: '2026-05-06T07:28:16.000Z',
      },
      [
        ['il_ms24_b', -2018, P24],
        ['il_ms24_a', -1343, P24],
        ['il_ms24_c', -672, P24],
      ],
    ),
  ],
};

// MS25. w = 4230, 1165; W = net = 5395. Tax 19 %: 803.7 → 804, 221.35 → 221; total = 6420, all paid:
// N = 5395, the rows are the weights.
// Refund 1905: 1905 × 5395 / 6420 = 1600.853 → 1601. Shares: 1601 × 4230 / 5395 = 1255.279; × 1165 =
//   345.721. Down: 1600; 1 left, to the second line: 1255, 346.
// Dispute of the rest, 6420 − 1905 = 4515, lost: 4515 × 5395 / 6420 = 3794.147 → 3794. Shares: 3794 × 4230 /
//   5395 = 2974.721; × 1165 = 819.279. Down: 3793; 1 left, to the first line: 2975, 819.
// Here the parts do meet: 1255 + 2975 = 4230 and 346 + 819 = 1165, so 0 is left.
const P25: Period = { from: '2026-05-11T13:45:00.000Z', to: '2026-06-11T13:45:00.000Z' };
const I25: InvoiceInput = {
  id: 'in_ms25',
  subscription: 'sub_ms25',
  currency: 'eur',
  lines: [
    {
      id: 'il_ms25_a',
      what: 'Standard, a month',
      amount: 4230,
      period: P25,
      taxes: [{ rate: 'txr_de19', amount: 804 }],
    },
    {
      id: 'il_ms25_b',
      what: 'Reports, a month',
      amount: 1165,
      period: P25,
      taxes: [{ rate: 'txr_de19', amount: 221 }],
    },
  ],
  total: 6420,
  net: 5395,
  taxes: [1025],
  paid: 6420,
  paidAt: '2026-05-11T14:47:58.000Z',
};
const MS25: MoneyStory = {
  id: 'MS25',
  title: 'a part refund, then a dispute of the rest that is lost',
  invoice: invoiceOf(I25),
  lines: linesOf(I25),
  returns: [
    { source: 'refund', id: 're_ms25', amount: 1905, sum: -1601 },
    { source: 'dispute', id: 'du_ms25', amount: 4515, sum: -3794 },
  ],
  sum: 5395,
  rows: [
    ...rowsOf(
      {
        source: 'invoice',
        sourceId: 'in_ms25',
        invoice: 'in_ms25',
        subscription: 'sub_ms25',
        currency: 'EUR',
        paidAt: '2026-05-11T14:47:58.000Z',
      },
      [
        ['il_ms25_a', 4230, P25],
        ['il_ms25_b', 1165, P25],
      ],
    ),
    ...rowsOf(
      {
        source: 'refund',
        sourceId: 're_ms25',
        invoice: 'in_ms25',
        subscription: 'sub_ms25',
        currency: 'EUR',
        paidAt: '2026-05-11T14:47:58.000Z',
      },
      [
        ['il_ms25_a', -1255, P25],
        ['il_ms25_b', -346, P25],
      ],
    ),
    ...rowsOf(
      {
        source: 'dispute',
        sourceId: 'du_ms25',
        invoice: 'in_ms25',
        subscription: 'sub_ms25',
        currency: 'EUR',
        paidAt: '2026-05-11T14:47:58.000Z',
      },
      [
        ['il_ms25_a', -2975, P25],
        ['il_ms25_b', -819, P25],
      ],
    ),
  ],
};

// MS26. w = 24900, 7450; W = net = 32350. Tax 25 %: 6225 + 1862.5 → 1863 = 8088; total = 40438. The balance
// pays 5000, the card 35438. N = 32350 × 35438 / 40438 = 28350.049 → 28350.
// Shares: 28350 × 24900 / 32350 = 21821.175; × 7450 = 6528.825. Down: 28349; 1 left, to the second line:
// 21821, 6529. The dispute takes the whole charge, 35438: the same numbers below 0. It is won, the funds
// come back: a third set, the same numbers above 0, under the same dispute id. 28350 stay.
const P26: Period = { from: '2026-05-20T04:35:00.000Z', to: '2026-06-20T04:35:00.000Z' };
const I26: InvoiceInput = {
  id: 'in_ms26',
  subscription: 'sub_ms26',
  currency: 'sek',
  lines: [
    {
      id: 'il_ms26_a',
      what: 'Standard, a month',
      amount: 24900,
      period: P26,
      taxes: [{ rate: 'txr_se25', amount: 6225 }],
    },
    {
      id: 'il_ms26_b',
      what: 'Reports, a month',
      amount: 7450,
      period: P26,
      taxes: [{ rate: 'txr_se25', amount: 1863 }],
    },
  ],
  total: 40438,
  net: 32350,
  taxes: [8088],
  paid: 35438,
  paidAt: '2026-05-20T05:36:11.000Z',
};
const MS26: MoneyStory = {
  id: 'MS26',
  title: 'a dispute of the whole charge that is won back',
  invoice: invoiceOf(I26),
  lines: linesOf(I26),
  returns: [
    { source: 'dispute', id: 'du_ms26', amount: 35438, sum: -28350 },
    { source: 'dispute_won', id: 'du_ms26', amount: 35438, sum: 28350 },
  ],
  sum: 28350,
  rows: [
    ...rowsOf(
      {
        source: 'invoice',
        sourceId: 'in_ms26',
        invoice: 'in_ms26',
        subscription: 'sub_ms26',
        currency: 'SEK',
        paidAt: '2026-05-20T05:36:11.000Z',
      },
      [
        ['il_ms26_a', 21821, P26],
        ['il_ms26_b', 6529, P26],
      ],
    ),
    ...rowsOf(
      {
        source: 'dispute',
        sourceId: 'du_ms26',
        invoice: 'in_ms26',
        subscription: 'sub_ms26',
        currency: 'SEK',
        paidAt: '2026-05-20T05:36:11.000Z',
      },
      [
        ['il_ms26_a', -21821, P26],
        ['il_ms26_b', -6529, P26],
      ],
    ),
    ...rowsOf(
      {
        source: 'dispute_won',
        sourceId: 'du_ms26',
        invoice: 'in_ms26',
        subscription: 'sub_ms26',
        currency: 'SEK',
        paidAt: '2026-05-20T05:36:11.000Z',
      },
      [
        ['il_ms26_a', 21821, P26],
        ['il_ms26_b', 6529, P26],
      ],
    ),
  ],
};

// MS27. w = 1490, 2235, 1490; W = 5215 = total = net = paid = N: the rows are the weights.
// Refund of 1335, no tax: 1490 / 5215 = 2/7 and 2235 / 5215 = 3/7. Shares: 2670 / 7 = 381 rest 3;
// 4005 / 7 = 572 rest 1; 2670 / 7 = 381 rest 3. Down: 1334; 1 left. Lines one and three are equal, the
// earlier one gets it: 382, 572, 381, written below 0. (The sign comes after the sharing-out: sharing out
// −1335 instead would give −381, −572, −382.)
// The refund failed: a second set, the same numbers above 0, under the same refund id. 5215 stay.
const P27: Period = { from: '2026-06-01T21:00:00.000Z', to: '2026-07-01T21:00:00.000Z' };
const I27: InvoiceInput = {
  id: 'in_ms27',
  subscription: 'sub_ms27',
  currency: 'eur',
  lines: [
    { id: 'il_ms27_c', what: 'Reports, a month', amount: 1490, period: P27 },
    { id: 'il_ms27_a', what: 'Standard, a month', amount: 2235, period: P27 },
    { id: 'il_ms27_b', what: 'Portal, a month', amount: 1490, period: P27 },
  ],
  total: 5215,
  net: 5215,
  paid: 5215,
  paidAt: '2026-06-01T22:03:29.000Z',
};
const MS27: MoneyStory = {
  id: 'MS27',
  title: 'a part refund that failed, with a tie between two lines',
  invoice: invoiceOf(I27),
  lines: linesOf(I27),
  returns: [
    { source: 'refund', id: 're_ms27', amount: 1335, sum: -1335 },
    { source: 'refund_failed', id: 're_ms27', amount: 1335, sum: 1335 },
  ],
  sum: 5215,
  rows: [
    ...rowsOf(
      {
        source: 'invoice',
        sourceId: 'in_ms27',
        invoice: 'in_ms27',
        subscription: 'sub_ms27',
        currency: 'EUR',
        paidAt: '2026-06-01T22:03:29.000Z',
      },
      [
        ['il_ms27_c', 1490, P27],
        ['il_ms27_a', 2235, P27],
        ['il_ms27_b', 1490, P27],
      ],
    ),
    ...rowsOf(
      {
        source: 'refund',
        sourceId: 're_ms27',
        invoice: 'in_ms27',
        subscription: 'sub_ms27',
        currency: 'EUR',
        paidAt: '2026-06-01T22:03:29.000Z',
      },
      [
        ['il_ms27_c', -382, P27],
        ['il_ms27_a', -572, P27],
        ['il_ms27_b', -381, P27],
      ],
    ),
    ...rowsOf(
      {
        source: 'refund_failed',
        sourceId: 're_ms27',
        invoice: 'in_ms27',
        subscription: 'sub_ms27',
        currency: 'EUR',
        paidAt: '2026-06-01T22:03:29.000Z',
      },
      [
        ['il_ms27_c', 382, P27],
        ['il_ms27_a', 572, P27],
        ['il_ms27_b', 381, P27],
      ],
    ),
  ],
};

// MS28. total = 6245 + 1187 (19 % = 1186.55) = 7432, all paid: N = 6245, one line.
// None of the things that happened to the charge takes money back (yet): a refund still `pending`, one that
// waits for the customer, one that was canceled, and a bank's question about the payment, for which no funds
// were withdrawn. So the rows are those of the invoice alone.
const P28: Period = { from: '2026-06-15T10:10:00.000Z', to: '2026-07-15T10:10:00.000Z' };
const I28: InvoiceInput = {
  id: 'in_ms28',
  subscription: 'sub_ms28',
  currency: 'eur',
  lines: [
    {
      id: 'il_ms28_a',
      what: 'Standard, a month',
      amount: 6245,
      period: P28,
      taxes: [{ rate: 'txr_de19', amount: 1187 }],
    },
  ],
  total: 7432,
  net: 6245,
  taxes: [1187],
  paid: 7432,
  paidAt: '2026-06-15T11:14:02.000Z',
};
const MS28: MoneyStory = {
  id: 'MS28',
  title: 'a refund still pending, and others that never took money back',
  invoice: invoiceOf(I28),
  lines: linesOf(I28),
  returns: [],
  noRow: [
    { object: 'refund', id: 're_ms28_1', amount: 1733, status: 'pending' },
    { object: 'refund', id: 're_ms28_2', amount: 911, status: 'requires_action' },
    { object: 'refund', id: 're_ms28_3', amount: 2467, status: 'canceled' },
    { object: 'dispute', id: 'du_ms28', amount: 2321, status: 'warning_needs_response' },
  ],
  sum: 6245,
  rows: rowsOf(
    {
      source: 'invoice',
      sourceId: 'in_ms28',
      invoice: 'in_ms28',
      subscription: 'sub_ms28',
      currency: 'EUR',
      paidAt: '2026-06-15T11:14:02.000Z',
    },
    [['il_ms28_a', 6245, P28]],
  ),
};

export const MONEY_STORIES: readonly MoneyStory[] = [
  MS01,
  MS02,
  MS03,
  MS04,
  MS05,
  MS06,
  MS07,
  MS08,
  MS09,
  MS10,
  MS11,
  MS12,
  MS13,
  MS14,
  MS15,
  MS16,
  MS17,
  MS18,
  MS19,
  MS20,
  MS21,
  MS22,
  MS23,
  MS24,
  MS25,
  MS26,
  MS27,
  MS28,
];
