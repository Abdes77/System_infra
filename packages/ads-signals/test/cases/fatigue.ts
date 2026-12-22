// The expected answers of `fatigue` (spec Q41.202, Q41.203 and Q41.208), checked against
// `../reference.ts`. A z in a comment was worked out from the counts with exact fractions.
import { BAD_DAYS, every, manyRows, NO_NUMBERS, row, series, seriesRefusals } from './series.ts';
import type { Case } from './types.ts';

type Answer = [tired: boolean, recentRate: number | null, beforeRate: number | null];
type Counts = [
  recentImpressions: number,
  recentClicks: number,
  beforeImpressions: number,
  beforeClicks: number,
];

const TODAY = '2026-06-29';
const P = { recent: 7, before: 21, drop: 0.3, minImpressions: 2000, z: 2.33 };

const shown = (day: string, impressions: number, clicks: number) =>
  row(day, { impressions, clicks });
/** One row in each window, on the days where they meet, and one on `TODAY` that must not count. */
const windows = ([recent, recentClicks, before, beforeClicks]: Counts) =>
  series(
    shown(TODAY, 9e9, 0),
    shown('2026-06-22', recent, recentClicks),
    shown('2026-06-21', before, beforeClicks),
  );
const gives = (name: string, args: unknown[], [tired, recentRate, beforeRate]: Answer): Case => ({
  name: `fatigue: ${name}`,
  args,
  result: { tired, recentRate, beforeRate },
});
const counts = (name: string, given: Counts, answer: Answer, p?: Partial<typeof P>): Case =>
  gives(name, [windows(given), TODAY, ...(p ? [{ ...P, ...p }] : [])], answer);
const refuses = (name: string, args: unknown[], path: string): Case => ({
  name: `fatigue: ${name}`,
  args,
  throws: `fatigue: ${path}`,
});

/** On both ends of both windows, with rows beside them that would change either rate at once. */
const EDGES = [
  shown('2026-06-30', 100000, 100000),
  shown('2026-06-29', 100000, 100000), // today
  shown('2026-06-28', 3000, 40), // the last recent day
  shown('2026-06-22', 2000, 10), // the first recent day
  shown('2026-06-21', 12000, 300), // the last day before
  shown('2026-06-01', 8000, 100), // the first day before
  shown('2026-05-31', 100000, 100000),
];

const BAD_P: [member: string, name: string, value: unknown][] = [
  ...['recent', 'before'].flatMap((member): [string, string, unknown][] => [
    [member, '0', 0],
    [member, '401', 401],
    [member, '1.5', 1.5],
  ]),
  ['drop', 'the last number below 0', -5e-324],
  ['drop', 'the next number above 1', 1.0000000000000002],
  ['minImpressions', '0', 0],
  ['minImpressions', '10^12 + 1', 1e12 + 1],
  ['minImpressions', '0.5', 0.5],
  ['z', 'the last number below 0.1', 0.09999999999999999],
  ['z', 'the next number above 100', 100.00000000000001],
  ...Object.keys(P).flatMap((member) =>
    NO_NUMBERS.map(([name, value]): [string, string, unknown] => [member, name, value]),
  ),
];
const GOOD = windows([5000, 50, 20000, 400]);

export const CASES: Case[] = [
  counts('spec row 1', [5000, 50, 20000, 400], [true, 0.01, 0.02]),
  counts('spec row 2', [5000, 70, 20000, 400], [true, 0.014, 0.02]),
  counts('spec row 3', [5000, 71, 20000, 400], [false, 0.0142, 0.02]),
  counts('spec row 4', [2000, 28, 6000, 120], [false, 0.014, 0.02]),
  counts('spec row 5', [1999, 10, 20000, 400], [false, 0.005003, 0.02]),
  counts('spec row 6', [13683, 138, 39909, 575], [true, 0.010086, 0.014408]),
  counts('spec row 7', [5000, 0, 20000, 0], [false, 0, 0]),
  counts('spec row 8', [0, 0, 20000, 400], [false, null, 0.02]),
  refuses('spec row 9', [series(row('2026-11-01')), '1969-12-31'], 'today'),
  refuses('spec row 10', [series(row('2026-11-01')), '2026-11-01', { ...P, extra: 1 }], 'p.extra'),

  // which rows count
  gives(
    'the first and the last day of both windows count, the days beside them do not',
    [series(...EDGES), TODAY],
    [true, 0.01, 0.02],
  ),
  gives(
    'recent of 1 day and before of 1 day',
    [
      series(
        shown('2026-06-28', 5000, 50),
        shown('2026-06-27', 20000, 400),
        shown('2026-06-26', 100000, 100000),
      ),
      TODAY,
      { ...P, recent: 1, before: 1 },
    ],
    [true, 0.01, 0.02],
  ),
  gives(
    'recent of 400 days and before of 400 days',
    [
      series(
        shown('2026-06-28', 3000, 40),
        shown('2025-05-25', 2000, 10), // 400 days before today
        shown('2025-05-24', 12000, 300),
        shown('2024-04-20', 8000, 100), // 800 days before today
        shown('2024-04-19', 100000, 100000),
      ),
      TODAY,
      { ...P, recent: 400, before: 400 },
    ],
    [true, 0.01, 0.02],
  ),
  gives(
    'a longer recent window takes days from the one before',
    [series(...EDGES.slice(0, -1)), TODAY, { ...P, recent: 8 }],
    [false, 0.020588, 0.0125], // 350 / 17000 and 100 / 8000
  ),
  gives(
    'a shorter window before leaves its first day out',
    [series(...EDGES), TODAY, { ...P, before: 20 }],
    [true, 0.01, 0.025],
  ),
  gives(
    'windows over the end of February in a leap year',
    [
      series(
        shown('2028-03-01', 3000, 40),
        shown('2028-02-29', 2000, 10),
        shown('2028-02-28', 20000, 400),
        shown('2028-02-27', 100000, 100000),
      ),
      '2028-03-02',
      { ...P, recent: 2, before: 1 },
    ],
    [true, 0.01, 0.02],
  ),
  gives('no row at all', [series(), TODAY], [false, null, null]),
  gives('only today', [series(shown(TODAY, 5000, 50)), TODAY], [false, null, null]),
  gives('nothing before', [series(shown('2026-06-22', 5000, 50)), TODAY], [false, 0.01, null]),

  // clicks above impressions
  gives(
    'clicks are cut in the sum, not day by day',
    [
      series(
        shown('2026-06-27', 100, 150),
        shown('2026-06-28', 4900, 50),
        shown('2026-06-20', 20000, 1200),
      ),
      TODAY,
    ],
    [true, 0.04, 0.06], // day by day the recent rate would be 0.03
  ),
  counts('clicks above impressions in both windows', [5000, 6000, 20000, 20001], [false, 1, 1]),
  // Cut to 20,000 the clicks give z -105.41.
  counts('clicks above impressions before', [5000, 2500, 20000, 90000], [true, 0.5, 1]),
  counts('clicks without impressions', [0, 5, 20000, 400], [false, null, 0.02]),
  counts(
    'no drop asked for and every impression clicked: z is 0',
    [5000, 5000, 20000, 20000],
    [false, 1, 1],
    {
      drop: 0,
      z: 0.1,
    },
  ),
  counts('no drop asked for and no click: z is 0', [5000, 0, 20000, 0], [false, 0, 0], {
    drop: 0,
    z: 0.1,
  }),

  // the least impressions, in each window
  counts('just enough recent impressions', [2000, 10, 20000, 400], [true, 0.005, 0.02]), // z -4.73
  counts('just enough impressions before', [20000, 100, 2000, 40], [true, 0.005, 0.02]), // z -8.04
  counts('one impression too few before', [20000, 100, 1999, 40], [false, 0.005, 0.02001]),
  counts(
    'a least of 1,999 impressions',
    [1999, 10, 20000, 400],
    [true, 0.005003, 0.02], // z -4.73
    { minImpressions: 1999 },
  ),
  counts('a least of 1 impression', [1, 0, 1, 1], [true, 0, 1], { minImpressions: 1, z: 1 }), // z -1.41
  counts('a least of 1 impression and none', [0, 0, 1, 1], [false, null, 1], {
    minImpressions: 1,
    z: 1,
  }),
  counts('a least of 10^12 impressions', [1e12, 0, 1e12, 1e12], [true, 0, 1], {
    minImpressions: 1e12,
  }),
  counts('one below a least of 10^12 impressions', [1e12 - 1, 0, 1e12, 1e12], [false, 0, 1], {
    minImpressions: 1e12,
  }),

  // the drop; 300 in 20,000 against 400 in 20,000 has z -3.81
  counts(
    'a fall of a quarter is less than the drop',
    [20000, 300, 20000, 400],
    [false, 0.015, 0.02],
  ),
  counts('a drop of 0.25', [20000, 300, 20000, 400], [true, 0.015, 0.02], { drop: 0.25 }),
  counts('a drop of 0.26', [20000, 300, 20000, 400], [false, 0.015, 0.02], { drop: 0.26 }),
  counts('a drop of 0', [20000, 300, 20000, 400], [true, 0.015, 0.02], { drop: 0 }),
  counts('a drop of 0 and a rate that rises', [20000, 400, 20000, 300], [false, 0.02, 0.015], {
    drop: 0,
    z: 0.1,
  }),
  counts('a drop of 1 and no click', [5000, 0, 20000, 400], [true, 0, 0.02], { drop: 1 }), // z -10.08
  counts('a drop of 1 and one click', [5000, 1, 20000, 400], [false, 0.0002, 0.02], { drop: 1 }),

  // z; -1.724511 for spec row 4, -4.757053 for spec row 1
  counts('a z of 1.72', [2000, 28, 6000, 120], [true, 0.014, 0.02], { z: 1.72 }),
  counts('a z of 1.73', [2000, 28, 6000, 120], [false, 0.014, 0.02], { z: 1.73 }),
  counts('a z of 0.1', [2000, 28, 6000, 120], [true, 0.014, 0.02], { z: 0.1 }),
  counts('a z of 4.757', [5000, 50, 20000, 400], [true, 0.01, 0.02], { z: 4.757 }),
  counts('a z of 4.7571', [5000, 50, 20000, 400], [false, 0.01, 0.02], { z: 4.7571 }),
  // z is -3.80804 from the shares as they are, but -3.8078 from the returned rates.
  counts(
    'z comes from the unrounded shares',
    [13683, 138, 39909, 575],
    [true, 0.010086, 0.014408],
    {
      z: 3.808,
    },
  ),
  counts('a z of 100, not reached', [5000, 50, 20000, 400], [false, 0.01, 0.02], { z: 100 }),
  // z -816.50
  counts('a z of 100, passed', [1000000, 0, 1000000, 500000], [true, 0, 0.5], { z: 100 }),
  // Rounded values decide: z is -1.72451058…, returned nowhere, and -1.724511 once rounded.
  counts('a z equal to the threshold once rounded', [2000, 28, 6000, 120], [true, 0.014, 0.02], {
    z: 1.724511,
  }),
  counts('a z one step below the threshold', [2000, 28, 6000, 120], [false, 0.014, 0.02], {
    z: 1.724512,
  }),

  gives('p of undefined is the default', [GOOD, TODAY, undefined], [true, 0.01, 0.02]),
  gives('the default written out', [GOOD, TODAY, P], [true, 0.01, 0.02]),

  // order, extra members, -0
  gives('the rows in another order', [series(...EDGES.toReversed()), TODAY], [true, 0.01, 0.02]),
  gives(
    'extra members are ignored',
    [
      { tired: 1, id: 's', days: EDGES.map((r) => ({ n: 0, ...r, rate: null })), today: 'x' },
      TODAY,
    ],
    [true, 0.01, 0.02],
  ),
  gives(
    '-0 in every figure',
    [series(row('2026-06-28', every(-0)), row('2026-06-01', every(-0))), TODAY],
    [false, null, null],
  ),
  counts('-0 clicks', [5000, -0, 20000, 400], [true, 0, 0.02]),
  counts('a drop of -0', [20000, 300, 20000, 400], [true, 0.015, 0.02], { drop: -0 }),

  // the last accepted values
  gives(
    '10^12 in every figure',
    [series(...manyRows('2026-06-01', 28, () => every(1e12))), TODAY],
    [false, 1, 1],
  ),
  gives(
    '4,000 rows',
    [
      series(...manyRows('1970-01-01', 4000, () => ({ impressions: 1000, clicks: 20 }))),
      '1980-12-14',
    ],
    [false, 0.02, 0.02],
  ),
  gives('an id of 200 characters', [{ ...GOOD, id: 'x'.repeat(200) }, TODAY], [true, 0.01, 0.02]),
  gives(
    'today is the first day there is',
    [series(shown('1970-01-01', 5000, 50)), '1970-01-01'],
    [false, null, null],
  ),
  gives(
    'the second day there is, in windows that begin before the first',
    [series(shown('1970-01-01', 5000, 50)), '1970-01-02'],
    [false, 0.01, null],
  ),
  gives(
    'today is the last day there is',
    [
      series(
        shown('9999-12-31', 9e9, 0),
        shown('9999-12-30', 5000, 50),
        shown('9999-12-23', 20000, 400),
      ),
      '9999-12-31',
    ],
    [true, 0.01, 0.02],
  ),

  // 5 and 8 clicks missing in 10^12: z = −(8 − 5) / √(5 + 8) = −0.8320503
  counts(
    'two rates a few clicks below 1, z just short of the threshold',
    [1e12, 1e12 - 8, 1e12, 1e12 - 5],
    [false, 1, 1],
    { drop: 0, z: 0.83206 },
  ),
  counts(
    'two rates a few clicks below 1, z just past the threshold',
    [1e12, 1e12 - 8, 1e12, 1e12 - 5],
    [true, 1, 1],
    { drop: 0, z: 0.83204 },
  ),

  // refusals
  ...seriesRefusals('fatigue', [TODAY]),
  ...BAD_DAYS.map(([name, today]) => refuses(`today is ${name}`, [GOOD, today], 'today')),
  refuses('p is null', [GOOD, TODAY, null], 'p'),
  refuses('p is an array', [GOOD, TODAY, [7, 21, 0.3, 2000, 2.33]], 'p'),
  refuses('p is a number', [GOOD, TODAY, 7], 'p'),
  refuses('p without a member', [GOOD, TODAY, {}], 'p.recent'),
  ...BAD_P.map(([member, name, value]) =>
    refuses(`p.${member} of ${name}`, [GOOD, TODAY, { ...P, [member]: value }], `p.${member}`),
  ),
  refuses('p with members of its prototype only', [GOOD, TODAY, Object.create(P)], 'p.recent'),
  refuses(
    'an unknown member of p that is undefined',
    [GOOD, TODAY, { ...P, days: undefined }],
    'p.days',
  ),
  refuses(
    'the first unknown member of p by code units',
    [GOOD, TODAY, { ...P, a: 1, Z: 1, b: 1 }],
    'p.Z',
  ),

  // two bad values: the first one is reported
  refuses(
    'a row outside both windows before today',
    [series(row('2020-01-01', { valueMinor: -1 })), 'x'],
    'series.days[0].valueMinor',
  ),
  refuses('today before p', [GOOD, 'x', null], 'today'),
  ...Object.keys(P)
    .slice(1)
    .map((member, i) => {
      const first = Object.keys(P)[i] as string;
      return refuses(
        `p.${first} before p.${member}`,
        [GOOD, TODAY, { ...P, [member]: -1, [first]: -1 }],
        `p.${first}`,
      );
    }),
  refuses(
    'p.z before an unknown member',
    [GOOD, TODAY, { a: 1, recent: 7, before: 21, drop: 0.3, minImpressions: 2000 }],
    'p.z',
  ),
];
