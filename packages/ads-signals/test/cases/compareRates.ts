// The expected answers of `compareRates` (spec Q41.202, Q41.203 and Q41.208), checked against
// `../reference.ts`.
import type { Case } from './types.ts';

type Verdict = 'insufficient_data' | 'a_better' | 'b_better' | 'no_difference' | 'inconclusive';
type Row = [aTries: number, aHits: number, bTries: number, bHits: number, days: number];
type Answer = [z: number | null, difference: number | null, verdict: Verdict];

const P = { minTries: 200, minHits: 20, minDays: 7, maxDays: 28, z: 2.81, sameWithin: 0.1 };
const TOO_FEW: Answer = [null, null, 'insufficient_data'];

const trial = (tries: number, hits: number) => ({ tries, hits });
const gives = (name: string, args: unknown[], [z, difference, verdict]: Answer): Case => ({
  name: `compareRates: ${name}`,
  args,
  result: { verdict, z, difference },
});
const counts = (
  name: string,
  [aTries, aHits, bTries, bHits, days]: Row,
  answer: Answer,
  p?: Partial<typeof P>,
): Case =>
  gives(
    name,
    [trial(aTries, aHits), trial(bTries, bHits), days, ...(p ? [{ ...P, ...p }] : [])],
    answer,
  );
const refuses = (name: string, args: unknown[], path: string): Case => ({
  name: `compareRates: ${name}`,
  args,
  throws: `compareRates: ${path}`,
});

const SPEC_ROWS: [Row, Answer][] = [
  [
    [1000, 50, 1000, 80, 14],
    [2.721095, 0.461538, 'insufficient_data'],
  ],
  [
    [1000, 50, 1000, 70, 28],
    [1.883109, 0.333333, 'inconclusive'],
  ],
  [
    [1000, 50, 1000, 52, 28],
    [0.203281, 0.039216, 'no_difference'],
  ],
  [
    [1000, 9, 1000, 11, 28],
    [0.449467, 0.2, 'inconclusive'],
  ],
  [[1000, 9, 1000, 10, 28], TOO_FEW],
  [[199, 50, 1000, 70, 28], TOO_FEW],
  [[1000, 50, 1000, 80, 6], TOO_FEW],
  [
    [400, 20, 900, 81, 21],
    [2.486638, 0.514851, 'insufficient_data'],
  ],
  [
    [300, 300, 300, 300, 28],
    [0, 0, 'no_difference'],
  ],
  [
    [1000, 1200, 1000, 900, 14],
    [-10.259784, -0.105263, 'a_better'],
  ],
];
const TURNED: Partial<Record<Verdict, Verdict>> = { a_better: 'b_better', b_better: 'a_better' };
/** The number with its sign turned round; 0 stays 0, never -0. */
const turned = (x: number | null) => (x === null ? null : 0 - x);

/** The two trials the other way round: signs and winner turn, exactly. */
const swapped = (
  name: string,
  [aTries, aHits, bTries, bHits, days]: Row,
  [z, difference, verdict]: Answer,
): Case =>
  counts(
    `${name}, a and b swapped`,
    [bTries, bHits, aTries, aHits, days],
    [turned(z), turned(difference), TURNED[verdict] ?? verdict],
  );

/** What no figure can be, besides numbers outside the range. */
const NO_NUMBERS: [name: string, value: unknown][] = [
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['null', null],
  ['undefined', undefined],
  ['a text', '1'],
];
const BAD_TRIAL: [member: string, name: string, value: unknown][] = [
  ['tries', '-1', -1],
  ['tries', '10^12 + 1', 1e12 + 1],
  ['tries', '0.5', 0.5],
  ['hits', 'the last number below 0', -5e-324],
  ['hits', 'the next number above 10^12', 1000000000000.0001],
  ...['tries', 'hits'].flatMap((member) =>
    NO_NUMBERS.map(([name, value]): [string, string, unknown] => [member, name, value]),
  ),
];
const BAD_P: [member: string, name: string, value: unknown][] = [
  ['minTries', '0', 0],
  ['minTries', '10^12 + 1', 1e12 + 1],
  ['minTries', '1.5', 1.5],
  ['minHits', '-1', -1],
  ['minHits', '10^12 + 1', 1e12 + 1],
  ['minHits', '0.5', 0.5],
  ['minDays', '-1', -1],
  ['minDays', '3,651', 3651],
  ['minDays', '6.5', 6.5],
  ['maxDays', '3,651', 3651],
  ['maxDays', '27.5', 27.5],
  ['z', 'the last number below 0.1', 0.09999999999999999],
  ['z', 'the next number above 100', 100.00000000000001],
  ['sameWithin', 'the last number below 0', -5e-324],
  ['sameWithin', 'the next number above 1', 1.0000000000000002],
  ...Object.keys(P).flatMap((member) =>
    NO_NUMBERS.map(([name, value]): [string, string, unknown] => [member, name, value]),
  ),
];
const A = trial(1000, 50);
const B = trial(1000, 80);
/** A share of 2^-1064 and one of three times that, so small that p̂(1 − p̂)(1/na + 1/nb) is 0. */
const FAINT = 2 ** -1044;

export const CASES: Case[] = [
  ...SPEC_ROWS.map(([given, answer], i) => counts(`spec row ${i + 1}`, given, answer)),
  refuses('spec row 11', [trial(1, 0), trial(1.5, 0), 1], 'b.tries'),
  refuses('spec row 12', [trial(1, 0), trial(1, 0), -1], 'days'),
  ...SPEC_ROWS.map(([given, answer], i) => swapped(`spec row ${i + 1}`, given, answer)),

  // enough to judge: tries, hits together, days
  counts('just enough tries in a', [200, 50, 1000, 70, 7], [-7.745967, -1.8, 'a_better']),
  counts('just enough tries in b', [1000, 70, 200, 50, 7], [7.745967, 1.8, 'b_better']),
  counts('one try too few in a, long after maxDays', [199, 50, 1000, 70, 3000], TOO_FEW),
  counts('no tries at all', [0, 0, 0, 0, 28], TOO_FEW),
  counts(
    'hits together of 19.9999999 are 20',
    [1000, 9.9999999, 1000, 10, 28],
    [0, 0, 'no_difference'],
  ),
  counts('hits together of 19.999999 are too few', [1000, 9.999999, 1000, 10, 28], TOO_FEW),
  // Cut to their tries the hits are 200 and 200.
  counts('hits are cut before they are added', [200, 1000, 200, 1000, 28], TOO_FEW, {
    minHits: 401,
  }),
  counts(
    'hits together after the cut are just enough',
    [200, 1000, 200, 1000, 28],
    [0, 0, 'no_difference'],
    { minHits: 400 },
  ),
  counts('just enough days', [1000, 50, 1000, 90, 7], [3.505537, 0.571429, 'b_better']),
  counts('one day too few', [1000, 50, 1000, 90, 6], TOO_FEW),
  counts(
    'parts of a hit',
    [1000, 50.5, 1000, 80.25, 14],
    [2.691209, 0.455067, 'insufficient_data'],
  ),

  // z; 81 hits give 2.801795, 82 give 2.881971
  counts('just below z', [1000, 50, 1000, 81, 28], [2.801795, 0.473282, 'inconclusive']),
  counts('just above z', [1000, 50, 1000, 82, 28], [2.881971, 0.484848, 'b_better']),
  counts('just below z, a ahead', [1000, 81, 1000, 50, 28], [-2.801795, -0.473282, 'inconclusive']),
  counts('just above z, a ahead', [1000, 82, 1000, 50, 7], [-2.881971, -0.484848, 'a_better']),
  // Rounded values decide: z is 0.44946657…, below the threshold until it is rounded.
  counts(
    'a z equal to the threshold once rounded',
    [1000, 9, 1000, 11, 14],
    [0.449467, 0.2, 'b_better'],
    { z: 0.449467 },
  ),
  counts(
    'a z one step below the threshold',
    [1000, 9, 1000, 11, 14],
    [0.449467, 0.2, 'insufficient_data'],
    { z: 0.449468 },
  ),
  counts(
    'a z equal to the threshold once rounded, a ahead',
    [1000, 11, 1000, 9, 14],
    [-0.449467, -0.2, 'a_better'],
    { z: 0.449467 },
  ),
  counts(
    'a threshold of 0.4494674 is 0.449467',
    [1000, 9, 1000, 11, 14],
    [0.449467, 0.2, 'b_better'],
    { z: 0.4494674 },
  ),
  counts('a threshold of z of 0.1', [1000, 50, 1000, 52, 14], [0.203281, 0.039216, 'b_better'], {
    z: 0.1,
  }),
  counts(
    'a threshold of z of 100, passed',
    [1000000, 0, 1000000, 500000, 14],
    [816.496581, 2, 'b_better'],
    { z: 100 },
  ),
  counts(
    'a threshold of z of 100, not reached',
    [1000, 0, 1000, 20, 28],
    [4.494666, 2, 'inconclusive'],
    { z: 100 },
  ),

  // maxDays and sameWithin
  counts(
    'one day before maxDays',
    [1000, 50, 1000, 70, 27],
    [1.883109, 0.333333, 'insufficient_data'],
  ),
  counts(
    'one day before maxDays, almost no difference',
    [1000, 50, 1000, 52, 27],
    [0.203281, 0.039216, 'insufficient_data'],
  ),
  counts('maxDays of 14', [1000, 50, 1000, 80, 14], [2.721095, 0.461538, 'inconclusive'], {
    maxDays: 14,
  }),
  counts('maxDays of 15', [1000, 50, 1000, 80, 14], [2.721095, 0.461538, 'insufficient_data'], {
    maxDays: 15,
  }),
  // In doubles (0.105 - 0.095) / 0.1 is a little below 0.1; rounded it is 0.1.
  counts(
    'a difference of sameWithin is a difference',
    [1000, 95, 1000, 105, 28],
    [0.745356, 0.1, 'inconclusive'],
  ),
  counts(
    'a difference just below sameWithin',
    [1000, 96, 1000, 106, 28],
    [0.742069, 0.09901, 'no_difference'],
  ),
  counts(
    'a difference just below sameWithin, a ahead',
    [1000, 106, 1000, 96, 28],
    [-0.742069, -0.09901, 'no_difference'],
  ),
  counts('sameWithin of 0.200001', [1000, 9, 1000, 11, 28], [0.449467, 0.2, 'no_difference'], {
    sameWithin: 0.200001,
  }),
  counts(
    'sameWithin of 0.2000004 is 0.2',
    [1000, 9, 1000, 11, 28],
    [0.449467, 0.2, 'inconclusive'],
    {
      sameWithin: 0.2000004,
    },
  ),
  counts(
    'sameWithin of 0: equal shares are not below it',
    [300, 300, 300, 300, 28],
    [0, 0, 'inconclusive'],
    { sameWithin: 0 },
  ),
  counts('sameWithin of 1', [1000, 50, 1000, 80, 28], [2.721095, 0.461538, 'no_difference'], {
    sameWithin: 1,
  }),
  counts(
    'a difference above sameWithin of 1',
    [1000, 0, 1000, 3, 28],
    [1.733351, 2, 'inconclusive'],
    { minHits: 3, sameWithin: 1 },
  ),

  // the limits of the least tries, hits and days
  counts('minTries of 1', [2, 0, 1, 1, 7], [1.732051, 3, 'b_better'], {
    minTries: 1,
    minHits: 1,
    z: 1,
  }),
  counts('minTries of 1 and none', [0, 0, 1, 1, 7], TOO_FEW, { minTries: 1, minHits: 1, z: 1 }),
  counts(
    'minTries and minHits of 10^12',
    [1e12, 0, 1e12, 1e12, 7],
    [1414213.562373, 2, 'b_better'],
    { minTries: 1e12, minHits: 1e12 },
  ),
  counts('one try below minTries of 10^12', [1e12, 0, 1e12 - 1, 1e12, 7], TOO_FEW, {
    minTries: 1e12,
  }),
  counts('minHits of 0 and no hit', [1000, 0, 1000, 0, 28], [0, 0, 'no_difference'], {
    minHits: 0,
  }),
  counts('minDays of 0 on day 0', [1000, 50, 1000, 90, 0], [3.505537, 0.571429, 'b_better'], {
    minDays: 0,
  }),
  counts(
    'minDays and maxDays of 0',
    [1000, 50, 1000, 80, 0],
    [2.721095, 0.461538, 'inconclusive'],
    {
      minDays: 0,
      maxDays: 0,
    },
  ),
  counts(
    'minDays and maxDays of 3,650',
    [1000, 50, 1000, 80, 3650],
    [2.721095, 0.461538, 'inconclusive'],
    { minDays: 3650, maxDays: 3650 },
  ),
  counts('one day before minDays of 3,650', [1000, 50, 1000, 80, 3649], TOO_FEW, {
    minDays: 3650,
    maxDays: 3650,
  }),
  counts('10^6 days', [1000, 50, 1000, 70, 1e6], [1.883109, 0.333333, 'inconclusive']),
  counts('10^12 tries and hits', [1e12, 1e12, 1e12, 1e12, 28], [0, 0, 'no_difference']),

  // a vanishing share
  counts(
    'the smallest hit there is: the common share is 0',
    [1000, 0, 1000, 5e-324, 28],
    [0, 0, 'no_difference'],
    { minHits: 0 },
  ),
  counts(
    'a common share so small that the root is 0: z is 0, the difference is not',
    [2 ** 20, FAINT, 2 ** 20, 3 * FAINT, 28],
    [0, 1, 'inconclusive'],
    { minHits: 0 },
  ),
  counts(
    'the same, a and b swapped',
    [2 ** 20, 3 * FAINT, 2 ** 20, FAINT, 28],
    [0, -1, 'inconclusive'],
    { minHits: 0 },
  ),

  counts(
    'two vanishing shares a quarter apart',
    [2 ** 30, FAINT, 2 ** 30, 1.25 * FAINT, 28],
    [0, 0.222222, 'inconclusive'], // 0.25 / 1.125
    { minHits: 0 },
  ),
  counts(
    'a vanishing share against very many tries without a hit',
    [6, 1e-300, 999_999_999_999, 0, 28],
    [0, -166666666667.5, 'inconclusive'], // −(6 + 999,999,999,999) / 6
    { minTries: 1, minHits: 0 },
  ),

  // 5 and 8 misses in 10^12: z = −(8 − 5) / √(5 + 8) = −0.8320503
  counts(
    'two shares a few misses below 1',
    [1e12, 1e12 - 5, 1e12, 1e12 - 8, 28],
    [-0.83205, 0, 'no_difference'],
  ),
  counts(
    'the same, just below the threshold',
    [1e12, 1e12 - 5, 1e12, 1e12 - 8, 28],
    [-0.83205, 0, 'no_difference'],
    { z: 0.83206 },
  ),
  counts(
    'the same swapped, at the threshold',
    [1e12, 1e12 - 8, 1e12, 1e12 - 5, 28],
    [0.83205, 0, 'b_better'],
    { z: 0.83205 },
  ),

  // p, extra members, -0
  gives(
    'p of undefined is the default',
    [A, B, 14, undefined],
    [2.721095, 0.461538, 'insufficient_data'],
  ),
  gives('the default written out', [A, B, 14, P], [2.721095, 0.461538, 'insufficient_data']),
  gives(
    'extra members are ignored',
    [{ hits: 50, rate: null, tries: 1000 }, { z: -1, ...B, days: 'x' }, 28],
    [2.721095, 0.461538, 'inconclusive'],
  ),
  counts('-0 hits', [1000, -0, 1000, 20, 28], [4.494666, 2, 'b_better']),
  counts('-0 hits in both', [1000, -0, 1000, -0, 28], [0, 0, 'no_difference'], { minHits: -0 }),
  counts('-0 days', [1000, 50, 1000, 90, -0], [3.505537, 0.571429, 'b_better'], { minDays: -0 }),

  // refusals of a, b and days
  refuses('no argument', [], 'a'),
  ...(['a', 'b'] as const).flatMap((at) => {
    const args = (value: unknown) => (at === 'a' ? [value, B, 14] : [A, value, 14]);
    return [
      refuses(`${at} is null`, args(null), at),
      refuses(`${at} is undefined`, args(undefined), at),
      refuses(`${at} is an array`, args([1000, 50]), at),
      refuses(`${at} is a number`, args(1000), at),
      ...BAD_TRIAL.map(([member, name, value]) =>
        refuses(`${at}.${member} of ${name}`, args({ ...A, [member]: value }), `${at}.${member}`),
      ),
    ];
  }),
  refuses('days of 10^6 + 1', [A, B, 1e6 + 1], 'days'),
  refuses('days of 14.5', [A, B, 14.5], 'days'),
  ...NO_NUMBERS.map(([name, value]) => refuses(`days of ${name}`, [A, B, value], 'days')),

  // refusals of p
  refuses('p is null', [A, B, 14, null], 'p'),
  refuses('p is an array', [A, B, 14, [200, 20, 7, 28, 2.81, 0.1]], 'p'),
  refuses('p is a number', [A, B, 14, 200], 'p'),
  refuses('p without a member', [A, B, 14, {}], 'p.minTries'),
  ...BAD_P.map(([member, name, value]) =>
    refuses(`p.${member} of ${name}`, [A, B, 14, { ...P, [member]: value }], `p.${member}`),
  ),
  refuses(
    'p.maxDays one below p.minDays',
    [A, B, 14, { ...P, minDays: 7, maxDays: 6 }],
    'p.maxDays',
  ),
  refuses('p with members of its prototype only', [A, B, 14, Object.create(P)], 'p.minTries'),
  refuses('an unknown member of p', [A, B, 14, { ...P, days: 1 }], 'p.days'),
  refuses(
    'an unknown member of p that is undefined',
    [A, B, 14, { ...P, days: undefined }],
    'p.days',
  ),
  refuses(
    'the first unknown member of p by code units',
    [A, B, 14, { ...P, a: 1, Z: 1, b: 1 }],
    'p.Z',
  ),

  // two bad values: the first one is reported
  refuses('a.tries before a.hits', [trial(-1, -1), B, 14], 'a.tries'),
  refuses('a.hits before b', [trial(1, -1), null, 14], 'a.hits'),
  refuses('b.tries before b.hits', [A, trial(-1, -1), 14], 'b.tries'),
  refuses('b.hits before days', [A, trial(1, -1), -1], 'b.hits'),
  refuses('days before p', [A, B, -1, null], 'days'),
  ...Object.keys(P)
    .slice(1)
    .map((member, i) => {
      const first = Object.keys(P)[i] as string;
      return refuses(
        `p.${first} before p.${member}`,
        [A, B, 14, { ...P, [member]: -1, [first]: -1 }],
        `p.${first}`,
      );
    }),
  refuses(
    'p.sameWithin before an unknown member',
    [A, B, 14, { a: 1, minTries: 200, minHits: 20, minDays: 7, maxDays: 28, z: 2.81 }],
    'p.sameWithin',
  ),
];
