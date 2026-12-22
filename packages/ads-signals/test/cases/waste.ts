// The expected answers of `waste` (spec Q41.202, Q41.203 and Q41.206), checked against
// `../reference.ts`. λ is `spendMinor / (targetCostMinor × tolerance)`, n is `leads` without its part.
import type { Case } from './types.ts';

type Row = [spendMinor: number, leads: number, targetCostMinor: number];
type Answer = [expected: number, probability: number, wasteful: boolean];

const input = ([spendMinor, leads, targetCostMinor]: Row) => ({
  spendMinor,
  leads,
  targetCostMinor,
});
const gives = (name: string, row: Row, answer: Answer, ...p: unknown[]): Case => {
  const [expected, probability, wasteful] = answer;
  return {
    name: `waste: ${name}`,
    args: [input(row), ...p],
    result: { wasteful, probability, expected },
  };
};
const refuses = (name: string, args: unknown[], path: string): Case => ({
  name: `waste: ${name}`,
  args,
  throws: `waste: ${path}`,
});

const GOOD = input([22500, 0, 5000]);
const P = { alpha: 0.05, tolerance: 1.5, minSpendMinor: 2000 };

/** What no figure can be, besides numbers outside the range. */
const NO_NUMBERS: [name: string, value: unknown][] = [
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['null', null],
  ['undefined', undefined],
  ['a text', '1'],
];
const BAD: [member: string, name: string, value: unknown][] = [
  ['spendMinor', '-1', -1],
  ['spendMinor', '10^12 + 1', 1e12 + 1],
  ['spendMinor', '0.5', 0.5],
  ['leads', 'the last number below 0', -5e-324],
  ['leads', 'the next number above 10^12', 1000000000000.0001],
  ['targetCostMinor', '0', 0],
  ['targetCostMinor', '-1', -1],
  ['targetCostMinor', '10^12 + 1', 1e12 + 1],
  ['targetCostMinor', '1.5', 1.5],
  ...Object.keys(GOOD).flatMap((member) =>
    NO_NUMBERS.map(([name, value]): [string, string, unknown] => [member, name, value]),
  ),
];
const BAD_P: [member: string, name: string, value: unknown][] = [
  ['alpha', '0', 0],
  ['alpha', '-0', -0],
  ['alpha', '1', 1],
  ['tolerance', 'the last number below 0.5', 0.49999999999999994],
  ['tolerance', 'the next number above 100', 100.00000000000001],
  ['minSpendMinor', '-1', -1],
  ['minSpendMinor', '10^12 + 1', 1e12 + 1],
  ['minSpendMinor', '0.5', 0.5],
  ...Object.keys(P).flatMap((member) =>
    NO_NUMBERS.map(([name, value]): [string, string, unknown] => [member, name, value]),
  ),
];

export const CASES: Case[] = [
  gives('spec row 1', [22500, 0, 5000], [3, 0.049787, true]),
  gives('spec row 2', [22468, 0, 5000], [2.995733, 0.05, false]),
  gives('spec row 3', [22400, 0, 5000], [2.986667, 0.050455, false]),
  gives('spec row 4', [37500, 1, 5000], [5, 0.040428, true]),
  gives('spec row 5', [35000, 1, 5000], [4.666667, 0.053287, false]),
  gives('spec row 6', [60000, 3, 5000], [8, 0.04238, true]),
  gives('spec row 7', [60000, 3.9, 5000], [8, 0.04238, true]),
  gives('spec row 8', [60000, 4, 5000], [8, 0.099632, false]),
  gives('spec row 9', [750000, 80, 5000], [100, 0.022649, true]),
  gives('spec row 10', [750000, 84, 5000], [100, 0.057545, false]),
  gives('spec row 11', [1999, 0, 100], [13.326667, 0.000002, false]),
  gives('spec row 12', [2000, 0, 100], [13.333333, 0.000002, true]),
  gives('spec row 13', [0, 0, 5000], [0, 1, false]),
  gives('spec row 14', [100000000, 60000, 1000], [66666.666667, 0, true]),
  refuses('spec row 15', [input([1, 0, 0])], 'input.targetCostMinor'),
  refuses(
    'spec row 16',
    [input([1, 0, 1]), { alpha: 1, tolerance: 1, minSpendMinor: 0 }],
    'p.alpha',
  ),

  // the count against the most likely one: below it, at it, above it
  gives('one lead fewer than expected', [37500, 4, 5000], [5, 0.440493, false]),
  gives('as many leads as expected', [37500, 5, 5000], [5, 0.615961, false]),
  gives('the whole part of what is expected', [36000, 4, 5000], [4.8, 0.476259, false]),
  gives('the next whole number after it', [36000, 5, 5000], [4.8, 0.651006, false]),
  gives(
    'the last count below alpha at 1,000 expected',
    [1500000, 947, 1000],
    [1000, 0.047486, true],
  ),
  gives(
    'the first count above alpha at 1,000 expected',
    [1500000, 948, 1000],
    [1000, 0.050759, false],
  ),
  gives('far more leads than expected', [75000, 1000, 5000], [10, 1, false]),

  // parts of a lead do not count
  gives('almost one lead is none', [22500, 0.9999999999999999, 5000], [3, 0.049787, true]),
  gives('one lead', [22500, 1, 5000], [3, 0.199148, false]),
  gives('the smallest number of leads is none', [22500, 5e-324, 5000], [3, 0.049787, true]),

  // little expected
  gives('0.1 expected, no lead', [15, 0, 100], [0.1, 0.904837, false]),
  gives('0.1 expected, one lead', [15, 1, 100], [0.1, 0.995321, false]),
  gives('just below 0.1 expected, no lead', [14999, 0, 100000], [0.099993, 0.904843, false]),
  gives('just below 0.1 expected, one lead', [14999, 1, 100000], [0.099993, 0.995322, false]),
  gives('nothing spent, one lead', [0, 1, 5000], [0, 1, false]),

  // much expected: at 10^5 the reference still has its table, above it the report has the calculation
  gives('100,000 expected and come', [150000000000, 100000, 1000000], [100000, 0.500841, false]),
  gives('100,000 expected, 99,476 come', [150000000000, 99476, 1000000], [100000, 0.048823, true]),
  gives(
    '100,000.1 expected, 100,000 come',
    [150000150000, 100000, 1000000],
    [100000.1, 0.500715, false],
  ),
  gives('1,000,000 expected, 998,354 come', [1500000000, 998354, 1000], [1000000, 0.049904, true]),
  gives('1,000,000 expected, 998,355 come', [1500000000, 998355, 1000], [1000000, 0.050007, false]),

  // the last accepted values
  gives('10^12 spent at a target of 10^12, one lead', [1e12, 1, 1e12], [0.666667, 0.855695, false]),
  gives('10^12 leads', [75000, 1e12, 5000], [10, 1, false]),
  gives('a target of 1', [2000, 1300, 1], [1333.333333, 0.184507, false]),
  gives('a target of 10^12, 1 spent', [1, 0, 1e12], [0, 1, false]),
  gives(
    'the most that can be expected: 10^12 at a target of 1 and half of it tolerated',
    [1e12, 0, 1],
    [2e12, 0, true],
    { alpha: 0.05, tolerance: 0.5, minSpendMinor: 1000000000000 },
  ),

  // rounded values decide: alpha is rounded too
  gives('an alpha of 0.0500004 is 0.05', [22468, 0, 5000], [2.995733, 0.05, false], {
    ...P,
    alpha: 0.0500004,
  }),
  gives('an alpha of 0.0500006 is 0.050001', [22468, 0, 5000], [2.995733, 0.05, true], {
    ...P,
    alpha: 0.0500006,
  }),

  // other parameters
  gives('p of undefined is the default', [22500, 0, 5000], [3, 0.049787, true], undefined),
  gives('the default written out', [22500, 0, 5000], [3, 0.049787, true], P),
  gives('an alpha of 0.1', [60000, 4, 5000], [8, 0.099632, true], { ...P, alpha: 0.1 }),
  gives('an alpha of 0.01', [22500, 0, 5000], [3, 0.049787, false], { ...P, alpha: 0.01 }),
  gives('the smallest alpha rounds to 0', [100000000, 60000, 1000], [66666.666667, 0, false], {
    ...P,
    alpha: 5e-324,
  }),
  gives('the largest alpha rounds to 1', [15, 1, 100], [0.1, 0.995321, true], {
    alpha: 0.9999999999999999,
    tolerance: 1.5,
    minSpendMinor: 0,
  }),
  gives('a probability of 1 is below no alpha', [75000, 1000, 5000], [10, 1, false], {
    ...P,
    alpha: 0.9999999999999999,
  }),
  gives('a tolerance of 1', [22400, 0, 5000], [4.48, 0.011333, true], { ...P, tolerance: 1 }),
  gives('a tolerance of 3', [22500, 0, 5000], [1.5, 0.22313, false], { ...P, tolerance: 3 }),
  gives('a tolerance of 0.5', [2000, 0, 1000], [4, 0.018316, true], { ...P, tolerance: 0.5 }),
  gives('a tolerance of 100', [50000, 0, 100], [5, 0.006738, true], { ...P, tolerance: 100 }),
  gives('just the least spending', [22500, 0, 5000], [3, 0.049787, true], {
    ...P,
    minSpendMinor: 22500,
  }),
  gives('one below the least spending', [22500, 0, 5000], [3, 0.049787, false], {
    ...P,
    minSpendMinor: 22501,
  }),
  gives('a least spending of 0', [10, 0, 1], [6.666667, 0.001273, true], {
    ...P,
    minSpendMinor: 0,
  }),
  gives('a least spending of 10^12', [999999999999, 0, 1e11], [6.666667, 0.001273, false], {
    ...P,
    minSpendMinor: 1e12,
  }),

  // -0 and extra members
  gives('-0 spent, -0 leads', [-0, -0, 5000], [0, 1, false]),
  gives('-0 leads', [22500, -0, 5000], [3, 0.049787, true]),
  gives('a least spending of -0', [-0, 0, 5000], [0, 1, false], { ...P, minSpendMinor: -0 }),
  {
    name: 'waste: extra members of the input are ignored',
    args: [{ expected: null, ...GOOD, alpha: 5, p: 'x' }],
    result: { wasteful: true, probability: 0.049787, expected: 3 },
  },

  // refusals of the input
  refuses('no argument', [], 'input'),
  refuses('an input of null', [null], 'input'),
  refuses('an input that is an array', [[22500, 0, 5000]], 'input'),
  refuses('an input that is a text', ['22500'], 'input'),
  ...BAD.map(([member, name, value]) =>
    refuses(`${member} of ${name}`, [{ ...GOOD, [member]: value }], `input.${member}`),
  ),

  // refusals of p
  refuses('p is null', [GOOD, null], 'p'),
  refuses('p is an array', [GOOD, [0.05, 1.5, 2000]], 'p'),
  refuses('p is a number', [GOOD, 0.05], 'p'),
  refuses('p without a member', [GOOD, {}], 'p.alpha'),
  ...BAD_P.map(([member, name, value]) =>
    refuses(`p.${member} of ${name}`, [GOOD, { ...P, [member]: value }], `p.${member}`),
  ),
  refuses('p with members of its prototype only', [GOOD, Object.create(P)], 'p.alpha'),
  refuses('an unknown member of p', [GOOD, { ...P, under: 1 }], 'p.under'),
  refuses('an unknown member of p that is undefined', [GOOD, { ...P, x: undefined }], 'p.x'),
  refuses('the first unknown member of p by code units', [GOOD, { ...P, a: 1, Z: 1, b: 1 }], 'p.Z'),

  // two bad values: the first one is reported
  refuses('spendMinor before leads', [input([-1, -1, 5000])], 'input.spendMinor'),
  refuses('leads before targetCostMinor', [input([1, -1, 0])], 'input.leads'),
  refuses('the input before p', [input([1, 0, 0]), null], 'input.targetCostMinor'),
  refuses(
    'p.alpha before p.tolerance',
    [GOOD, { minSpendMinor: 0, tolerance: 0, alpha: 0 }],
    'p.alpha',
  ),
  refuses(
    'p.tolerance before p.minSpendMinor',
    [GOOD, { ...P, minSpendMinor: -1, tolerance: 0 }],
    'p.tolerance',
  ),
  refuses(
    'p.minSpendMinor before an unknown member',
    [GOOD, { a: 1, alpha: 0.05, tolerance: 1.5 }],
    'p.minSpendMinor',
  ),
];
