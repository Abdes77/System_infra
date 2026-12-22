// The expected answers of `anomaly` (spec Q41.202, Q41.203 and Q41.207), checked against
// `../reference.ts`.
import { BAD_DAYS, every, manyRows, NO_NUMBERS, row, series, seriesRefusals } from './series.ts';
import type { Case } from './types.ts';

type State = 'normal' | 'high' | 'low' | 'insufficient_data';
type Answer = [state: State, score: number | null, median: number | null];

const gives = (name: string, args: unknown[], [state, score, median]: Answer): Case => ({
  name: `anomaly: ${name}`,
  args,
  result: { state, score, median },
});
const refuses = (name: string, args: unknown[], path: string): Case => ({
  name: `anomaly: ${name}`,
  args,
  throws: `anomaly: ${path}`,
});

const NOT_ENOUGH: Answer = ['insufficient_data', null, null];
/** Series R of the spec: median 2005, MAD 40. */
const R = [2010, 1980, 2050, 1900, 2100, 2000, 1950, 2040, 1990, 2020, 1970, 2060, 1930, 2080];
const P = { window: 28, minPoints: 14, threshold: 3.5 };
const DAY = '2026-11-15';

/** One row a day from 2026-11-01 on, `values` in the figure `member`. */
const november = (member: string, values: readonly number[]) =>
  manyRows('2026-11-01', values.length, (i) => ({ [member]: values[i] }));
/** Spend R from 2026-11-01 to 14 and `x` on 2026-11-15. */
const spendR = (x: number) => series(...november('spendMinor', [...R, x]));
const flat = (value: number, x: number) =>
  Array.from({ length: 15 }, (_, i) => (i < 14 ? value : x));

/** Spend R over 20 clicks and one more each day, but none on day 3 (spec, below its table). */
const COST_ROWS = [
  ...manyRows('2026-11-01', 14, (i) => ({ spendMinor: R[i], clicks: i === 3 ? 0 : 20 + i })),
  row('2026-11-15', { spendMinor: 1000, clicks: 21 }),
  row('2026-11-16', { spendMinor: 4000, clicks: 20 }),
];

/** The points and then `x` as the last day, with as many points asked for as there are. */
const few = (member: string, points: number[], x: number, threshold = 3.5): unknown[] => [
  series(...november(member, [...points, x])),
  member === 'spendMinor' ? 'spend' : member,
  `2026-11-0${points.length + 1}`,
  { window: points.length, minPoints: points.length, threshold },
];
/** Clicks of 20, 19, 21, 18 and 22 in 1,000: median 0.02, MAD 0.001. */
const RATE_ROWS = [20, 19, 21, 18, 22].map((clicks, i) =>
  row(`2026-11-0${i + 1}`, { impressions: 1000, clicks }),
);
const FIVE = { window: 28, minPoints: 5, threshold: 3.5 };
const ONE = { window: 1, minPoints: 1, threshold: 3.5 };

const BAD_P: [member: string, name: string, value: unknown][] = [
  ['window', '0', 0],
  ['window', '401', 401],
  ['window', '27.5', 27.5],
  ['minPoints', '0', 0],
  ['minPoints', '13.5', 13.5],
  ['threshold', 'the last number below 0.1', 0.09999999999999999],
  ['threshold', 'the next number above 1,000', 1000.0000000000001],
  ...Object.keys(P).flatMap((member) =>
    NO_NUMBERS.map(([name, value]): [string, string, unknown] => [member, name, value]),
  ),
];

/** The step from one double to the next is 2^-13 here. */
const MANY = 2 ** 39 + 2;
const STEP = 2 ** -13;
const TINY = 2 ** -20; // rounds to 0.000001; its half rounds to 0

export const CASES: Case[] = [
  gives('spec row 1', [spendR(2005), 'spend', DAY], ['normal', 0, 2005]),
  gives('spec row 2', [spendR(2200), 'spend', DAY], ['normal', 3.288188, 2005]),
  gives('spec row 3', [spendR(2234), 'spend', DAY], ['high', 3.861513, 2005]),
  gives('spec row 4', [spendR(2300), 'spend', DAY], ['high', 4.974438, 2005]),
  gives('spec row 5', [spendR(1700), 'spend', DAY], ['low', -5.143063, 2005]),
  gives('spec row 6', [spendR(0), 'spend', DAY], ['low', -33.809313, 2005]),
  gives(
    'spec row 7',
    [series(...november('spendMinor', [...R, 2300]).slice(1)), 'spend', DAY],
    NOT_ENOUGH,
  ),
  ...[
    [1000, 'normal', 0] as const,
    [1500, 'normal', 0] as const,
    [500, 'normal', 0] as const,
    [1501, 'high', 3.5] as const,
    [499, 'low', -3.5] as const,
  ].map(([x, state, score], i) =>
    gives(
      `spec row ${8 + i}`,
      [series(...november('spendMinor', flat(1000, x))), 'spend', DAY],
      [state, score, 1000],
    ),
  ),
  gives('spec row 13', [series(...november('leads', flat(0, 0))), 'leads', DAY], ['normal', 0, 0]),
  gives('spec row 14', [series(...november('leads', flat(0, 1))), 'leads', DAY], ['high', 3.5, 0]),
  gives(
    'spec row 15',
    [series(...COST_ROWS), 'costPerClick', '2026-11-16'],
    ['high', 9.857851, 73.035714],
  ),
  refuses('spec row 16', [series(row('2026-11-01')), 'cost', '2026-11-01'], 'metric'),
  refuses('spec row 17', [series(row('2026-11-01')), 'spend', '2026-11-1'], 'day'),
  refuses(
    'spec row 18',
    [series(row('2026-11-01')), 'spend', '2026-11-01', { window: 5, minPoints: 6, threshold: 1 }],
    'p.minPoints',
  ),

  // Two points one step of a double apart: the median lies half a step above the first, MAD is half a step,
  // and x is 2.5 steps above the median, so 0.6745 × 5.
  gives(
    'very many leads: points nearer to each other than their median can say',
    few('leads', [MANY, MANY + STEP], MANY + 3 * STEP),
    ['normal', 3.3725, MANY],
  ),
  gives('the same below the points', few('leads', [MANY, MANY + STEP], MANY - 2 * STEP), [
    'normal',
    -3.3725,
    MANY,
  ]),
  // The median is MANY + STEP, MAD one step, and x three steps above the median, so 0.6745 × 3. The small
  // point has a digit below the last one of the others, so nothing may be counted from it.
  gives(
    'very many leads beside a day with a small part of one',
    few('leads', [STEP / 2, MANY, MANY + STEP, MANY + 2 * STEP, MANY + 3 * STEP], MANY + 4 * STEP),
    ['normal', 2.0235, MANY + STEP],
  ),

  // the five metrics, and days without a value
  gives(
    'clicks',
    [series(...november('clicks', [...R, 2300])), 'clicks', DAY],
    ['high', 4.974438, 2005],
  ),
  // 0.6745 × 3 / 0.5
  gives('parts of a lead', few('leads', [1.5, 2, 2.5, 3, 3.5], 5.5), ['high', 4.047, 2.5]),
  // 0.6745 × 0.01 / 0.001
  gives(
    'the click rate',
    [
      series(...RATE_ROWS, row('2026-11-06', { impressions: 1000, clicks: 30 })),
      'clickRate',
      '2026-11-06',
      FIVE,
    ],
    ['high', 6.745, 0.02],
  ),
  gives(
    'a day with clicks but no impressions has no click rate',
    [
      series(
        ...RATE_ROWS.slice(1),
        row('2026-11-01', { impressions: 0, clicks: 20 }),
        row('2026-11-06', { impressions: 1000, clicks: 30 }),
      ),
      'clickRate',
      '2026-11-06',
      FIVE,
    ],
    NOT_ENOUGH,
  ),
  // 0.6745 × 1.48 / 0.001
  gives(
    'a click rate above 1 is not cut',
    [
      series(...RATE_ROWS, row('2026-11-06', { impressions: 2, clicks: 3 })),
      'clickRate',
      '2026-11-06',
      FIVE,
    ],
    ['high', 998.26, 0.02],
  ),
  gives(
    'the day itself has no impressions',
    [series(...RATE_ROWS, row('2026-11-06', { clicks: 30 })), 'clickRate', '2026-11-06', FIVE],
    NOT_ENOUGH,
  ),
  gives(
    'the day itself has no clicks',
    [
      series(...COST_ROWS.slice(0, 15), row('2026-11-16', { spendMinor: 4000 })),
      'costPerClick',
      '2026-11-16',
    ],
    NOT_ENOUGH,
  ),
  gives(
    'without its last point the cost per click has 13',
    [series(...COST_ROWS.filter((_, i) => i !== 14)), 'costPerClick', '2026-11-16'],
    NOT_ENOUGH,
  ),
  gives('no row on the day', [series(...november('spendMinor', R)), 'spend', DAY], NOT_ENOUGH),
  gives('no row at all', [series(), 'spend', DAY], NOT_ENOUGH),

  // which rows are points
  gives(
    'the first day of the window is a point',
    [
      series(...november('spendMinor', R), row('2026-11-29', { spendMinor: 2300 })),
      'spend',
      '2026-11-29',
    ],
    ['high', 4.974438, 2005],
  ),
  gives(
    'the day before the window is no point',
    [
      series(...november('spendMinor', R), row('2026-11-30', { spendMinor: 2300 })),
      'spend',
      '2026-11-30',
    ],
    NOT_ENOUGH,
  ),
  gives(
    'the day itself and later days are no points',
    [
      series(
        ...november('spendMinor', [...R, 2300]).slice(1),
        ...manyRows('2026-11-16', 14, () => ({ spendMinor: 9000 })),
      ),
      'spend',
      DAY,
    ],
    NOT_ENOUGH,
  ),
  gives(
    'later days change nothing',
    [
      series(
        ...november('spendMinor', [...R, 2300]),
        ...manyRows('2026-11-16', 20, () => ({ spendMinor: 9000 })),
      ),
      'spend',
      DAY,
    ],
    ['high', 4.974438, 2005],
  ),
  gives(
    'a window of 1 day holds the day before alone',
    [
      series(
        row('2026-11-13', { clicks: 1000 }),
        row('2026-11-14', { clicks: 10 }),
        row('2026-11-15', { clicks: 16 }),
      ),
      'clicks',
      DAY,
      ONE,
    ],
    ['high', 3.5, 10],
  ),
  gives(
    'a window of 1 day without a row on the day before',
    [series(row('2026-11-13', { clicks: 10 }), row(DAY, { clicks: 16 })), 'clicks', DAY, ONE],
    NOT_ENOUGH,
  ),
  gives(
    'a window of 400 days holds the 400th day before',
    [
      series(row('2025-10-11', { clicks: 10 }), row(DAY, { clicks: 16 })),
      'clicks',
      DAY,
      { ...ONE, window: 400 },
    ],
    ['high', 3.5, 10],
  ),
  gives(
    'a window of 400 days does not hold the 401st day before',
    [
      series(row('2025-10-10', { clicks: 10 }), row(DAY, { clicks: 16 })),
      'clicks',
      DAY,
      { ...ONE, window: 400 },
    ],
    NOT_ENOUGH,
  ),
  gives(
    'the day before 1 March of a leap year is 29 February',
    [
      series(row('2028-02-29', { clicks: 10 }), row('2028-03-01', { clicks: 4 })),
      'clicks',
      '2028-03-01',
      ONE,
    ],
    ['low', -3.5, 10],
  ),
  gives(
    'the day before 1 March of a common year is 28 February',
    [
      series(row('2026-02-28', { clicks: 10 }), row('2026-03-01', { clicks: 4 })),
      'clicks',
      '2026-03-01',
      ONE,
    ],
    ['low', -3.5, 10],
  ),
  // Median 2000, deviations 0, 10, 20, 20, 30, 40, 50, 50, … : 0.6745 × 300 / 50
  gives(
    '13 points when 13 are asked for',
    [
      series(...november('spendMinor', [...R, 2300]).slice(1)),
      'spend',
      DAY,
      { ...P, minPoints: 13 },
    ],
    ['high', 4.047, 2000],
  ),
  gives(
    '14 points when 15 are asked for',
    [spendR(2300), 'spend', DAY, { ...P, minPoints: 15 }],
    NOT_ENOUGH,
  ),
  gives(
    'a window of 13 days leaves the 14th point out',
    [spendR(2300), 'spend', DAY, { window: 13, minPoints: 13, threshold: 3.5 }],
    ['high', 4.047, 2000],
  ),

  // median and MAD
  gives('two points', few('clicks', [2, 1], 4), ['normal', 3.3725, 1.5]), // 0.6745 × 2.5 / 0.5
  gives('points in the order of numbers, not of texts', few('clicks', [100, 9, 10], 12), [
    'normal',
    1.349, // 0.6745 × 2 / 1; as texts 100 would lie between 10 and 9
    10,
  ]),
  gives('most points equal, x at half the median', few('clicks', [10, 50, 10, 0, 10], 15), [
    'normal',
    0,
    10,
  ]),
  gives('most points equal, x past half the median', few('clicks', [10, 50, 10, 0, 10], 16), [
    'high',
    3.5,
    10,
  ]),
  // MAD 2^-20 is 0.000001 rounded: the score is made from it as it is, 0.6745 × 4 and × 8.
  gives(
    'the smallest MAD that does not round to 0, normal',
    few('leads', [8 - TINY, 8, 8 + TINY], 8 + 4 * TINY),
    ['normal', 2.698, 8],
  ),
  gives(
    'the smallest MAD that does not round to 0, high',
    few('leads', [8 - TINY, 8, 8 + TINY], 8 + 8 * TINY),
    ['high', 5.396, 8],
  ),
  gives('a MAD that rounds to 0', few('leads', [8 - TINY / 2, 8, 8 + TINY / 2], 12), [
    'normal',
    0,
    8,
  ]),
  gives('a MAD that rounds to 0, high', few('leads', [8 - TINY / 2, 8, 8 + TINY / 2], 12.000001), [
    'high',
    3.5,
    8,
  ]),
  gives('a MAD that rounds to 0, low', few('leads', [8 - TINY / 2, 8, 8 + TINY / 2], 3.999999), [
    'low',
    -3.5,
    8,
  ]),
  gives(
    'a distance is rounded before it is held against half the median',
    few('leads', [8, 8, 8], 12 + TINY / 4),
    ['normal', 0, 8],
  ),
  // Half the median, 0.00000155, rounds to 0.000002, and that is the distance.
  gives(
    'half the median is rounded before the comparison',
    few('leads', [0.0000031, 0.0000031, 0.0000031], 0.0000051),
    ['normal', 0, 0.000003],
  ),

  // rounded values decide: 2200 scores 3.2881875, which is 3.288188 when it is returned
  gives(
    'a score equal to the threshold once rounded',
    [spendR(2200), 'spend', DAY, { ...P, threshold: 3.288188 }],
    ['high', 3.288188, 2005],
  ),
  gives(
    'a threshold one step above the score',
    [spendR(2200), 'spend', DAY, { ...P, threshold: 3.288189 }],
    ['normal', 3.288188, 2005],
  ),
  gives(
    'a threshold of 3.2881884 is 3.288188',
    [spendR(2200), 'spend', DAY, { ...P, threshold: 3.2881884 }],
    ['high', 3.288188, 2005],
  ),
  gives(
    'a threshold of 3.2881886 is 3.288189',
    [spendR(2200), 'spend', DAY, { ...P, threshold: 3.2881886 }],
    ['normal', 3.288188, 2005],
  ),
  gives(
    'a low score equal to the threshold once rounded',
    [spendR(1700), 'spend', DAY, { ...P, threshold: 5.143063 }],
    ['low', -5.143063, 2005],
  ),
  gives(
    'a threshold one step below a low score',
    [spendR(1700), 'spend', DAY, { ...P, threshold: 5.143064 }],
    ['normal', -5.143063, 2005],
  ),
  gives('a score that rounds to 0 from below is 0, not -0', few('leads', [7, 8, 9], 8 - 2 ** -30), [
    'normal',
    0,
    8,
  ]),

  // other thresholds, up to their limits
  gives('a threshold of 0.1, high', few('spendMinor', [1965, 2005, 2045], 2011, 0.1), [
    'high',
    0.101175, // 0.6745 × 6 / 40
    2005,
  ]),
  gives('a threshold of 0.1, normal', few('spendMinor', [1965, 2005, 2045], 2009, 0.1), [
    'normal',
    0.06745,
    2005,
  ]),
  gives('a threshold of 1,000, high', few('clicks', [3255, 10000, 16745], 10010000, 1000), [
    'high',
    1000, // 0.6745 × 10,000,000 / 6745
    10000,
  ]),
  gives('a threshold of 1,000, normal', few('clicks', [3255, 10000, 16745], 10009999, 1000), [
    'normal',
    999.9999,
    10000,
  ]),
  gives('with a MAD of 0 the score is the threshold', few('clicks', [10, 10, 10], 16, 1000), [
    'high',
    1000,
    10,
  ]),
  gives('and it is rounded', few('clicks', [10, 10, 10], 4, 2.0000004), ['low', -2, 10]),
  gives(
    'p of undefined is the default',
    [spendR(2300), 'spend', DAY, undefined],
    ['high', 4.974438, 2005],
  ),
  gives('the default written out', [spendR(2300), 'spend', DAY, P], ['high', 4.974438, 2005]),

  // order, extra members, -0
  gives(
    'the rows of spec row 15 in another order',
    [series(...COST_ROWS.toReversed()), 'costPerClick', '2026-11-16'],
    ['high', 9.857851, 73.035714],
  ),
  gives(
    'extra members are ignored',
    [
      {
        median: 5,
        id: 's',
        days: november('spendMinor', [...R, 2300]).map((r) => ({ n: -1, ...r, spend: null })),
        window: 1,
      },
      'spend',
      DAY,
    ],
    ['high', 4.974438, 2005],
  ),
  gives(
    '-0 in every figure',
    [series(...manyRows('2026-11-01', 15, () => every(-0))), 'leads', DAY],
    ['normal', 0, 0],
  ),

  // the last accepted values
  gives(
    '10^12 in every figure',
    [series(row('2026-11-14', every(1e12)), row(DAY, every(1e12))), 'leads', DAY, ONE],
    ['normal', 0, 1e12],
  ),
  gives(
    'nothing after a day of 10^12',
    [series(row('2026-11-14', every(1e12)), row(DAY)), 'spend', DAY, ONE],
    ['low', -3.5, 1e12],
  ),
  gives(
    '4,000 rows',
    [series(...manyRows('1970-01-01', 4000, () => ({ clicks: 7 }))), 'clicks', '1980-12-13'],
    ['normal', 0, 7],
  ),
  gives(
    'an id of 200 characters',
    [{ ...spendR(2300), id: 'x'.repeat(200) }, 'spend', DAY],
    ['high', 4.974438, 2005],
  ),
  gives(
    'the first day there is, in a window that begins before it',
    [
      series(row('1970-01-01', { clicks: 10 }), row('1970-01-02', { clicks: 16 })),
      'clicks',
      '1970-01-02',
      { ...ONE, window: 400 },
    ],
    ['high', 3.5, 10],
  ),
  gives(
    'the last day there is',
    [
      series(row('9999-12-30', { clicks: 10 }), row('9999-12-31', { clicks: 15 })),
      'clicks',
      '9999-12-31',
      ONE,
    ],
    ['normal', 0, 10],
  ),

  // refusals
  ...seriesRefusals('anomaly', ['spend', DAY]),
  ...[
    ['a figure without a metric', 'customers'],
    ['the name of a member', 'spendMinor'],
    ['another case', 'Spend'],
    ['a member of every object', 'toString'],
    ['an empty text', ''],
    ['a list with a metric', ['spend']],
    ['a number', 1],
    ['null', null],
    ['undefined', undefined],
  ].map(([name, metric]) =>
    refuses(`${String(name)} as metric`, [spendR(1), metric, DAY], 'metric'),
  ),
  ...BAD_DAYS.map(([name, day]) => refuses(`day is ${name}`, [spendR(1), 'spend', day], 'day')),
  refuses('p is null', [spendR(1), 'spend', DAY, null], 'p'),
  refuses('p is an array', [spendR(1), 'spend', DAY, [28, 14, 3.5]], 'p'),
  refuses('p is a number', [spendR(1), 'spend', DAY, 28], 'p'),
  refuses('p without a member', [spendR(1), 'spend', DAY, {}], 'p.window'),
  ...BAD_P.map(([member, name, value]) =>
    refuses(
      `p.${member} of ${name}`,
      [spendR(1), 'spend', DAY, { ...P, [member]: value }],
      `p.${member}`,
    ),
  ),
  refuses(
    'p.minPoints one above p.window',
    [spendR(1), 'spend', DAY, { ...P, window: 13 }],
    'p.minPoints',
  ),
  refuses(
    'p with members of its prototype only',
    [spendR(1), 'spend', DAY, Object.create(P)],
    'p.window',
  ),
  refuses('an unknown member of p', [spendR(1), 'spend', DAY, { ...P, points: 1 }], 'p.points'),
  refuses(
    'an unknown member of p that is undefined',
    [spendR(1), 'spend', DAY, { ...P, points: undefined }],
    'p.points',
  ),
  refuses(
    'the first unknown member of p by code units',
    [spendR(1), 'spend', DAY, { ...P, a: 1, Z: 1, b: 1 }],
    'p.Z',
  ),

  // two bad values: the first one is reported
  refuses(
    'a row that is no point before the metric',
    [series(row('2020-01-01', { valueMinor: -1 })), 'cost', DAY],
    'series.days[0].valueMinor',
  ),
  refuses('the metric before the day', [series(), 'cost', 'x'], 'metric'),
  refuses('the day before p', [series(), 'spend', 'x', null], 'day'),
  refuses(
    'p.window before p.minPoints',
    [series(), 'spend', DAY, { threshold: 0, minPoints: 0, window: 0 }],
    'p.window',
  ),
  refuses(
    'p.minPoints before p.threshold',
    [series(), 'spend', DAY, { threshold: 0, minPoints: 6, window: 5 }],
    'p.minPoints',
  ),
  refuses(
    'p.threshold before an unknown member',
    [series(), 'spend', DAY, { a: 1, window: 5, minPoints: 5 }],
    'p.threshold',
  ),
];
