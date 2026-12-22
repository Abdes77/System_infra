// The expected answers of `pacing` (spec Q41.202, Q41.203 and Q41.205), checked against
// `../reference.ts`.
import type { Case } from './types.ts';

type State = 'under' | 'on_course' | 'over';
type Row = [
  limitMinor: number,
  spentMinor: number,
  dayOfMonth: number,
  daysInMonth: number,
  currentDailyMinor: number,
];
type Answer = [
  expectedMinor: number,
  ratio: number,
  projectedMinor: number,
  dailyToFinishMinor: number,
  state: State,
];

const input = ([limitMinor, spentMinor, dayOfMonth, daysInMonth, currentDailyMinor]: Row) => ({
  limitMinor,
  spentMinor,
  dayOfMonth,
  daysInMonth,
  currentDailyMinor,
});
const gives = (name: string, row: Row, answer: Answer, ...p: unknown[]): Case => {
  const [expectedMinor, ratio, projectedMinor, dailyToFinishMinor, state] = answer;
  return {
    name: `pacing: ${name}`,
    args: [input(row), ...p],
    result: { expectedMinor, ratio, projectedMinor, dailyToFinishMinor, state },
  };
};
const refuses = (name: string, args: unknown[], path: string): Case => ({
  name: `pacing: ${name}`,
  args,
  throws: `pacing: ${path}`,
});

const GOOD = input([60000, 20000, 10, 30, 2000]);
const P = { under: 0.85, over: 1.1 };

/** What no figure can be, besides numbers outside the range. */
const NO_NUMBERS: [name: string, value: unknown][] = [
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['null', null],
  ['undefined', undefined],
  ['a text', '1'],
];
const BAD: [member: string, name: string, value: unknown][] = [
  ...['limitMinor', 'spentMinor', 'currentDailyMinor'].flatMap(
    (member): [string, string, unknown][] => [
      [member, '-1', -1],
      [member, '10^12 + 1', 1e12 + 1],
      [member, '0.5', 0.5],
    ],
  ),
  ['dayOfMonth', '0', 0],
  ['dayOfMonth', '32', 32],
  ['dayOfMonth', '1.5', 1.5],
  ['daysInMonth', '27', 27],
  ['daysInMonth', '32', 32],
  ['daysInMonth', '30.5', 30.5],
  ...Object.keys(GOOD).flatMap((member) =>
    NO_NUMBERS.map(([name, value]): [string, string, unknown] => [member, name, value]),
  ),
];
const BAD_P: [member: string, name: string, value: unknown][] = [
  ['under', 'the last number below 0', -5e-324],
  ['under', 'the next number above 1', 1.0000000000000002],
  ['over', 'the last number below 1', 0.9999999999999999],
  ['over', 'the next number above 100', 100.00000000000001],
  ...Object.keys(P).flatMap((member) =>
    NO_NUMBERS.map(([name, value]): [string, string, unknown] => [member, name, value]),
  ),
];

export const CASES: Case[] = [
  gives('spec row 1', [60000, 20000, 10, 30, 2000], [20000, 1, 60000, 2000, 'on_course']),
  gives('spec row 2', [60000, 14000, 10, 30, 2000], [20000, 0.7, 54000, 2300, 'under']),
  gives('spec row 3', [60000, 17000, 10, 30, 2000], [20000, 0.85, 57000, 2150, 'on_course']),
  gives('spec row 4', [60000, 22000, 10, 30, 2000], [20000, 1.1, 62000, 1900, 'on_course']),
  gives('spec row 5', [60000, 22001, 10, 30, 2000], [20000, 1.10005, 62001, 1899, 'over']),
  gives('spec row 6', [60000, 30000, 10, 31, 1999], [19354.83871, 1.55, 71979, 1428, 'over']),
  gives('spec row 7', [50000, 12345, 17, 31, 1613], [27419.354839, 0.450229, 34927, 2689, 'under']),
  gives('spec row 8', [60000, 59000, 31, 31, 2000], [60000, 0.983333, 59000, 0, 'on_course']),
  gives('spec row 9', [60000, 61000, 20, 30, 2000], [40000, 1.525, 81000, 0, 'over']),
  gives('spec row 10', [0, 0, 5, 30, 0], [0, 1, 0, 0, 'on_course']),
  gives('spec row 11', [0, 40, 5, 30, 10], [0, 41, 290, 0, 'over']),
  refuses('spec row 12', [input([1, 1, 31, 30, 1])], 'input.dayOfMonth'),
  refuses('spec row 13', [input([1, 1, 1, 30, 1]), { under: 0.8 }], 'p.over'),

  // the amounts
  gives(
    'one minor unit below the lower threshold',
    [60000, 16999, 10, 30, 0],
    [
      20000,
      0.84995,
      16999,
      2150, // 43001 / 20 = 2150.05
      'under',
    ],
  ),
  gives('nothing spent, nothing set', [60000, 0, 10, 30, 0], [20000, 0, 0, 3000, 'under']),
  gives(
    'the limit just spent',
    [60000, 60000, 29, 30, 5],
    [58000, 1.034483, 60005, 0, 'on_course'],
  ),
  gives(
    'one unit left for one day',
    [60000, 59999, 29, 30, 0],
    [58000, 1.034466, 59999, 1, 'on_course'],
  ),
  gives(
    'one unit left for two days',
    [60000, 59999, 28, 30, 0],
    [56000, 1.071411, 59999, 0, 'on_course'],
  ),
  gives(
    'the ratio comes from the expected amount before its rounding',
    [1, 1000000, 1, 31, 0],
    [
      0.032258,
      31000000, // over 0.032258 it would be 31000062.000124
      1000000,
      0,
      'over',
    ],
  ),
  gives('a ratio that rounds to 0', [1e12, 1, 28, 28, 0], [1e12, 0, 1, 0, 'under']),

  // the first and last days of the shortest and longest month
  gives('day 1 of 28', [28000, 1000, 1, 28, 1000], [1000, 1, 28000, 1000, 'on_course']),
  gives('day 28 of 28', [28000, 28000, 28, 28, 1000], [28000, 1, 28000, 0, 'on_course']),
  gives('day 1 of 31', [31000, 1000, 1, 31, 1000], [1000, 1, 31000, 1000, 'on_course']),
  gives(
    'the last day of 30 with money left',
    [60000, 30000, 30, 30, 9],
    [60000, 0.5, 30000, 0, 'under'],
  ),

  // the last accepted amounts
  gives(
    '10^12 in every amount',
    [1e12, 1e12, 1, 28, 1e12],
    [
      35714285714.28571, // steps of 0.0000076
      28,
      28000000000000,
      0,
      'over',
    ],
  ),
  gives(
    'a limit of 10^12, nothing spent',
    [1e12, 0, 1, 28, 0],
    [
      35714285714.28571,
      0,
      0,
      37037037037, // 10^12 / 27 = 37037037037.03…
      'under',
    ],
  ),
  gives('10^12 spent of a limit of 0', [0, 1e12, 5, 30, 0], [0, 1e12 + 1, 1e12, 0, 'over']),

  // a limit of 0 looks at no threshold
  gives('a limit of 0 and 1 spent under a wide threshold', [0, 1, 5, 30, 0], [0, 2, 1, 0, 'over'], {
    under: 0,
    over: 100,
  }),
  gives(
    'a limit of 0 and nothing spent, with a daily amount',
    [0, 0, 30, 31, 7],
    [0, 1, 7, 0, 'on_course'],
  ),

  // rounded values decide: the ratio is rounded before it is compared, and so is the threshold
  gives(
    'a ratio of 0.8499996',
    [30000000000, 8499996000, 10, 30, 0],
    [10000000000, 0.85, 8499996000, 1075000200, 'on_course'],
  ),
  gives(
    'a ratio of 0.8499994',
    [30000000000, 8499994000, 10, 30, 0],
    [10000000000, 0.849999, 8499994000, 1075000300, 'under'],
  ),
  gives(
    'a ratio of 1.1000004',
    [30000000000, 11000004000, 10, 30, 0],
    [10000000000, 1.1, 11000004000, 949999800, 'on_course'],
  ),
  gives(
    'a ratio of 1.1000006',
    [30000000000, 11000006000, 10, 30, 0],
    [10000000000, 1.100001, 11000006000, 949999700, 'over'],
  ),
  gives(
    'a lower threshold of 0.8500004 is 0.85',
    [60000, 17000, 10, 30, 2000],
    [20000, 0.85, 57000, 2150, 'on_course'],
    { under: 0.8500004, over: 1.1 },
  ),
  gives(
    'a lower threshold of 0.8500006 is 0.850001',
    [60000, 17000, 10, 30, 2000],
    [20000, 0.85, 57000, 2150, 'under'],
    { under: 0.8500006, over: 1.1 },
  ),
  gives(
    'an upper threshold of 1.0999996 is 1.1',
    [60000, 22000, 10, 30, 2000],
    [20000, 1.1, 62000, 1900, 'on_course'],
    { under: 0.85, over: 1.0999996 },
  ),
  gives(
    'an upper threshold of 1.0999994 is 1.099999',
    [60000, 22000, 10, 30, 2000],
    [20000, 1.1, 62000, 1900, 'over'],
    { under: 0.85, over: 1.0999994 },
  ),

  // other parameters: `under` and `over` each turn a state round, up to their limits
  gives(
    'p of undefined is the default',
    [60000, 14000, 10, 30, 2000],
    [20000, 0.7, 54000, 2300, 'under'],
    undefined,
  ),
  gives(
    'the default written out',
    [60000, 14000, 10, 30, 2000],
    [20000, 0.7, 54000, 2300, 'under'],
    P,
  ),
  gives(
    'a lower threshold of 0.7',
    [60000, 14000, 10, 30, 2000],
    [20000, 0.7, 54000, 2300, 'on_course'],
    { under: 0.7, over: 1.1 },
  ),
  gives(
    'an upper threshold of 1.5',
    [60000, 30000, 10, 30, 2000],
    [20000, 1.5, 70000, 1500, 'on_course'],
    { under: 0.85, over: 1.5 },
  ),
  gives(
    'a lower threshold of 0: nothing is under',
    [60000, 0, 10, 30, 2000],
    [20000, 0, 40000, 3000, 'on_course'],
    { under: 0, over: 1.1 },
  ),
  gives(
    'both thresholds 1, a ratio of 1',
    [60000, 20000, 10, 30, 2000],
    [20000, 1, 60000, 2000, 'on_course'],
    { under: 1, over: 1 },
  ),
  gives(
    'both thresholds 1, a ratio just below',
    [60000, 19999, 10, 30, 2000],
    [20000, 0.99995, 59999, 2000, 'under'],
    { under: 1, over: 1 },
  ),
  gives(
    'both thresholds 1, a ratio just above',
    [60000, 20001, 10, 30, 2000],
    [20000, 1.00005, 60001, 1999, 'over'],
    { under: 1, over: 1 },
  ),
  gives(
    'an upper threshold of 100, a ratio of 100',
    [30000, 1000000, 10, 30, 0],
    [10000, 100, 1000000, 0, 'on_course'],
    { under: 0.85, over: 100 },
  ),
  gives(
    'an upper threshold of 100, a ratio just above',
    [30000, 1000001, 10, 30, 0],
    [10000, 100.0001, 1000001, 0, 'over'],
    { under: 0.85, over: 100 },
  ),

  // -0 and extra members
  gives('-0 in every amount', [-0, -0, 5, 30, -0], [0, 1, 0, 0, 'on_course']),
  gives('-0 spent and set', [60000, -0, 10, 30, -0], [20000, 0, 0, 3000, 'under']),
  gives('a lower threshold of -0', [60000, 0, 10, 30, 0], [20000, 0, 0, 3000, 'on_course'], {
    under: -0,
    over: 1.1,
  }),
  {
    name: 'pacing: extra members of the input are ignored',
    args: [{ state: null, ...GOOD, under: 5, p: 'x' }],
    result: {
      expectedMinor: 20000,
      ratio: 1,
      projectedMinor: 60000,
      dailyToFinishMinor: 2000,
      state: 'on_course',
    },
  },

  // refusals of the input
  refuses('no argument', [], 'input'),
  refuses('an input of null', [null], 'input'),
  refuses('an input that is an array', [[60000, 20000, 10, 30, 2000]], 'input'),
  refuses('an input that is a number', [60000], 'input'),
  ...BAD.map(([member, name, value]) =>
    refuses(`${member} of ${name}`, [{ ...GOOD, [member]: value }], `input.${member}`),
  ),
  refuses('day 29 of 28', [input([1, 1, 29, 28, 1])], 'input.dayOfMonth'),

  // refusals of p
  refuses('p is null', [GOOD, null], 'p'),
  refuses('p is an array', [GOOD, [0.85, 1.1]], 'p'),
  refuses('p is a number', [GOOD, 1], 'p'),
  refuses('p without a member', [GOOD, {}], 'p.under'),
  ...BAD_P.map(([member, name, value]) =>
    refuses(`p.${member} of ${name}`, [GOOD, { ...P, [member]: value }], `p.${member}`),
  ),
  refuses('p with members of its prototype only', [GOOD, Object.create(P)], 'p.under'),
  refuses('an unknown member of p', [GOOD, { ...P, low: 1 }], 'p.low'),
  refuses('an unknown member of p that is undefined', [GOOD, { ...P, low: undefined }], 'p.low'),
  refuses('the first unknown member of p by code units', [GOOD, { ...P, a: 1, Z: 1, b: 1 }], 'p.Z'),

  // two bad values: the first one is reported
  refuses('limitMinor before spentMinor', [input([-1, -1, 10, 30, 1])], 'input.limitMinor'),
  refuses('spentMinor before dayOfMonth', [input([1, -1, 0, 30, 1])], 'input.spentMinor'),
  refuses('dayOfMonth of 32 before daysInMonth', [input([1, 1, 32, 27, 1])], 'input.dayOfMonth'),
  refuses(
    'daysInMonth before a day after its end',
    [input([1, 1, 31, 27, 1])],
    'input.daysInMonth',
  ),
  refuses('daysInMonth before currentDailyMinor', [input([1, 1, 1, 27, -1])], 'input.daysInMonth'),
  refuses(
    'a day after the end of the month before currentDailyMinor',
    [input([1, 1, 31, 30, -1])],
    'input.dayOfMonth',
  ),
  refuses('the input before p', [input([1, 1, 1, 30, -1]), null], 'input.currentDailyMinor'),
  refuses('p.under before p.over', [GOOD, { over: 0, under: -1 }], 'p.under'),
  refuses('p.over before an unknown member', [GOOD, { a: 1, under: 0.85 }], 'p.over'),
];
