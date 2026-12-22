// The expected answers of `splitBudget` (spec Q41.202, Q41.203 and Q41.209), checked against
// `../reference.ts`.
import type { Case } from './types.ts';

type Members = Record<string, unknown>;
type Figures = [clicks: number, leads: number, customers: number, spendMinor: number];

const item = (
  id: string,
  dailyMinor: number,
  minMinor: number,
  maxMinor: number,
  [clicks, leads, customers, spendMinor]: Figures,
  others: Members = {},
) => ({
  id,
  dailyMinor,
  minMinor,
  maxMinor,
  locked: false,
  clicks,
  leads,
  customers,
  spendMinor,
  ...others,
});
const NONE: Figures = [0, 0, 0, 0];
/** Items a and b of the spec. Alone their scores are as 30 + 50 × 38 / 800 = 32.375 to 10.375. */
const a = (others: Members = {}) => item('a', 1000, 100, 5000, [400, 20, 2, 30000], others);
const b = (others: Members = {}) => item('b', 1000, 100, 5000, [400, 8, 0, 30000], others);
/** An item without figures. */
const plain = (id: string, dailyMinor: number, minMinor = 0, maxMinor = 5000) =>
  item(id, dailyMinor, minMinor, maxMinor, NONE);

const P = { maxShift: 0.2, customerWeight: 5, weight: 50, floor: 0.05 };
const FULL = { ...P, maxShift: 1 };

const gives = (
  name: string,
  args: unknown[],
  amounts: [id: string, dailyMinor: number][],
): Case => ({
  name: `splitBudget: ${name}`,
  args,
  result: amounts.map(([id, dailyMinor]) => ({ id, dailyMinor })),
});
const refuses = (name: string, args: unknown[], path: string): Case => ({
  name: `splitBudget: ${name}`,
  args,
  throws: `splitBudget: ${path}`,
});

/** `count` items with ids of equal length, in order. */
const many = (count: number, make: (id: string, i: number) => unknown) =>
  Array.from({ length: count }, (_, i) => make(String(i).padStart(4, '0'), i));

/** What no figure can be, besides numbers outside the range. */
const NO_NUMBERS: [name: string, value: unknown][] = [
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['null', null],
  ['undefined', undefined],
  ['a text', '1'],
];
const WHOLES = ['dailyMinor', 'minMinor', 'maxMinor', 'clicks', 'spendMinor'];
const PARTS = ['leads', 'customers'];
const BAD: [member: string, name: string, value: unknown][] = [
  ...WHOLES.flatMap((member): [string, string, unknown][] => [
    [member, '-1', -1],
    [member, '10^12 + 1', 1e12 + 1],
    [member, '0.5', 0.5],
  ]),
  ...PARTS.flatMap((member): [string, string, unknown][] => [
    [member, 'the last number below 0', -5e-324],
    [member, 'the next number above 10^12', 1000000000000.0001],
  ]),
  ...[...WHOLES, ...PARTS].flatMap((member) =>
    NO_NUMBERS.map(([name, value]): [string, string, unknown] => [member, name, value]),
  ),
  ['locked', 'null', null],
  ['locked', 'undefined', undefined],
  ['locked', '0', 0],
  ['locked', 'a text', 'false'],
  ['id', 'an empty text', ''],
  ['id', '201 characters', 'x'.repeat(201)],
  ['id', 'a number', 1],
  ['id', 'undefined', undefined],
];
const BAD_P: [member: string, name: string, value: unknown][] = [
  ['maxShift', 'the last number below 0', -5e-324],
  ['maxShift', 'the next number above 1', 1.0000000000000002],
  ['customerWeight', 'the last number below 0', -5e-324],
  ['customerWeight', 'the next number above 1,000', 1000.0000000000001],
  ['weight', 'the last number below 0', -5e-324],
  ['weight', 'the next number above 10^12', 1000000000000.0001],
  ['floor', 'the last number below 0', -5e-324],
  ['floor', 'the next number above 1', 1.0000000000000002],
  ...Object.keys(P).flatMap((member) =>
    NO_NUMBERS.map(([name, value]): [string, string, unknown] => [member, name, value]),
  ),
];
/** The members of an item in the order of the check. */
const ORDER = [
  'id',
  'dailyMinor',
  'minMinor',
  'maxMinor',
  'locked',
  'clicks',
  'leads',
  'customers',
  'spendMinor',
];

const SPEC_10 = [
  item('a', 1000, 0, 5000, [500, 40, 5, 20000]),
  item('b', 1000, 0, 5000, [300, 0, 0, 20000]),
  item('c', 1000, 0, 5000, [200, 10, 1, 20000]),
];
const SPEC_6 = [a({ locked: true }), b(), item('c', 1000, 100, 5000, [100, 9, 1, 30000])];

export const CASES: Case[] = [
  gives(
    'spec row 1',
    [[a(), b()], 2000],
    [
      ['a', 1200],
      ['b', 800],
    ],
  ),
  gives(
    'spec row 2',
    [[a(), b()], 2000, FULL],
    [
      ['a', 1515],
      ['b', 485],
    ],
  ),
  gives(
    'spec row 3',
    [[a(), b()], 1000],
    [
      ['a', 757],
      ['b', 243],
    ],
  ),
  gives(
    'spec row 4',
    [[a(), b()], 9000],
    [
      ['a', 1200],
      ['b', 1200],
    ],
  ),
  gives(
    'spec row 5',
    [[a(), b(), plain('n', 0, 300)], 2300],
    [
      ['a', 1200],
      ['b', 800],
      ['n', 300],
    ],
  ),
  gives(
    'spec row 6',
    [SPEC_6, 3000],
    [
      ['a', 1000],
      ['b', 913],
      ['c', 1087],
    ],
  ),
  gives(
    'spec row 7',
    [[a({ minMinor: 600 }), b({ minMinor: 600 })], 1000],
    [
      ['a', 1000],
      ['b', 0],
    ],
  ),
  gives(
    'spec row 8',
    [
      [a({ minMinor: 500 }), b({ minMinor: 500 }), item('c', 1000, 500, 5000, [400, 1, 0, 30000])],
      1200,
    ],
    [
      ['a', 700],
      ['b', 500],
      ['c', 0],
    ],
  ),
  gives(
    'spec row 9',
    [
      [
        a({ minMinor: 0, maxMinor: 1050 }),
        b({ minMinor: 0 }),
        item('c', 1000, 0, 5000, [400, 0, 0, 30000]),
      ],
      3000,
    ],
    [
      ['a', 1050],
      ['b', 1150],
      ['c', 800],
    ],
  ),
  gives(
    'spec row 10',
    [SPEC_10, 3000, FULL],
    [
      ['a', 2000],
      ['b', 212],
      ['c', 788],
    ],
  ),
  gives(
    'spec row 11',
    [
      [
        item('a', 1000, 100, 5000, [400, 0, 0, 30000]),
        item('b', 500, 100, 5000, [400, 0, 0, 30000]),
      ],
      1500,
    ],
    [
      ['a', 1000],
      ['b', 500],
    ],
  ),
  gives(
    'spec row 12',
    [[plain('c', 100), plain('a', 100), plain('b', 100)], 280],
    [
      ['a', 94],
      ['b', 93],
      ['c', 93],
    ],
  ),
  gives(
    'spec row 13',
    [[plain('a', 0, 1), plain('b', 0, 1), plain('c', 0, 1)], 100],
    [
      ['a', 1],
      ['b', 1],
      ['c', 1],
    ],
  ),
  refuses('spec row 14', [[a({ locked: true }), b()], 999], 'totalMinor'),
  gives('spec row 15', [[], 5], []),
  gives(
    'spec row 16',
    [[a(), b()], 1600],
    [
      ['a', 800],
      ['b', 800],
    ],
  ),
  gives(
    'spec row 17',
    [[a(), b()], 1599],
    [
      ['a', 1200],
      ['b', 399],
    ],
  ),
  refuses('spec row 18', [[a(), a()], 1], 'items[1].id'),
  refuses('spec row 19', [[a({ minMinor: 6, maxMinor: 5 })], 1], 'items[0].minMinor'),

  // locked items
  gives('no item and no money', [[], 0], []),
  gives(
    'the locked items take all: a least amount has no room',
    [[a({ locked: true }), b()], 1000],
    [
      ['a', 1000],
      ['b', 0],
    ],
  ),
  gives(
    'one unit left beside the locked item',
    [[a({ locked: true }), b({ minMinor: 0 })], 1001],
    [
      ['a', 1000],
      ['b', 1],
    ],
  ),
  gives(
    'only locked items',
    [[b({ locked: true }), a({ locked: true })], 2000],
    [
      ['a', 1000],
      ['b', 1000],
    ],
  ),
  refuses(
    'the locked items together one unit above the total',
    [[a({ locked: true }), b({ locked: true })], 1999],
    'totalMinor',
  ),
  gives(
    'a locked item outside its own bounds keeps its amount',
    [
      [
        item('a', 50, 100, 200, NONE, { locked: true }),
        item('b', 300, 100, 200, NONE, { locked: true }),
      ],
      5000,
    ],
    [
      ['a', 50],
      ['b', 300],
    ],
  ),
  gives(
    'a locked item with a daily amount of -0',
    [[plain('b', 100), item('a', -0, 0, 5000, NONE, { locked: true })], 100],
    [
      ['a', 0],
      ['b', 100],
    ],
  ),

  // As spec row 6. With the figures of a the common rate would leave no difference between b and c
  // but their clicks.
  gives(
    'the figures of a locked item are not looked at',
    [[...SPEC_6.slice(1), a({ locked: true, clicks: 1, leads: 1e6 })], 3000],
    [
      ['a', 1000],
      ['b', 913],
      ['c', 1087],
    ],
  ),

  // each parameter
  gives(
    'maxShift of 0 keeps every amount',
    [[a(), b({ dailyMinor: 700 })], 5000, { ...P, maxShift: 0 }],
    [
      ['a', 1000],
      ['b', 700],
    ],
  ),
  gives(
    'maxShift of 0.5',
    [[a(), b()], 2000, { ...P, maxShift: 0.5 }],
    [
      ['a', 1500],
      ['b', 500],
    ],
  ),
  // Scores as 20 + 50 × 28 / 800 = 21.75 to 8 + 1.75 = 9.75.
  gives(
    'customers of no weight',
    [[a(), b()], 2000, { ...FULL, customerWeight: 0 }],
    [
      ['a', 1381], // 1380.95…
      ['b', 619],
    ],
  ),
  // 2020 + 50 × 2028 / 800 = 2146.75 to 8 + 126.75 = 134.75
  gives(
    'customers of a weight of 1,000',
    [[a(), b()], 2000, { ...FULL, customerWeight: 1000 }],
    [
      ['a', 1882], // 1881.87…
      ['b', 118],
    ],
  ),
  // 30 to 8
  gives(
    'no weight for the common rate',
    [[a(), b()], 2000, { ...FULL, weight: 0 }],
    [
      ['a', 1579], // 1578.94…
      ['b', 421],
    ],
  ),
  // The common rate alone counts: a gets 1000.0000002… and b 999.9999997…, whole once rounded.
  gives(
    'a weight of 10^12',
    [[a(), b()], 2000, { ...FULL, weight: 1e12 }],
    [
      ['a', 1000],
      ['b', 1000],
    ],
  ),
  // The common rate is 80 / 1000: scores as 69 × 500 / 550 = 62.72… to 4 × 300 / 350 = 3.42… to
  // 19 × 200 / 250 = 15.2. a stops at 2000, b and c divide 1000: 184.04… and 815.95…
  gives(
    'a floor of 0',
    [SPEC_10, 3000, { ...FULL, floor: 0 }],
    [
      ['a', 2000],
      ['b', 184],
      ['c', 816],
    ],
  ),
  gives(
    'a floor of 1 makes the shares equal',
    [SPEC_10, 3000, { ...FULL, floor: 1 }],
    [
      ['a', 1000],
      ['b', 1000],
      ['c', 1000],
    ],
  ),
  gives(
    'a floor of 0.3',
    [SPEC_10, 3000, { ...FULL, floor: 0.3 }],
    [
      ['a', 1200],
      ['b', 900],
      ['c', 900],
    ],
  ),
  // 50 to 31 to 19: c is held at 0.3 first; then b has 0.7 × 31 / 81 = 0.267… and is held there too.
  gives(
    'a floor of 0.3 holds a second item once it holds the first',
    [
      [
        item('a', 1000, 0, 5000, [100, 50, 0, 1000]),
        item('b', 1000, 0, 5000, [100, 31, 0, 1000]),
        item('c', 1000, 0, 5000, [100, 19, 0, 1000]),
      ],
      1000,
      { ...FULL, weight: 0, floor: 0.3 },
    ],
    [
      ['a', 400],
      ['b', 300],
      ['c', 300],
    ],
  ),
  gives(
    'the floor is 1 / 25 for 25 items, so all are equal',
    [
      many(25, (id, i) => item(id, 100, 0, 5000, i === 7 ? [900, 90, 9, 500] : [100, 1, 0, 9000])),
      2500,
      FULL,
    ],
    many(25, (id) => [id, 100]) as [string, number][],
  ),
  gives(
    'p of undefined is the default',
    [[a(), b()], 1599, undefined],
    [
      ['a', 1200],
      ['b', 399],
    ],
  ),
  gives(
    'the default written out',
    [[a(), b()], 1599, P],
    [
      ['a', 1200],
      ['b', 399],
    ],
  ),

  // parts of a lead near 0
  gives(
    'the smallest parts of a lead are more than none: the floor for the other item',
    [
      [
        item('a', 500, 0, 5000, [400, 1e-320, 0, 30000]),
        item('b', 1000, 0, 5000, [400, 0, 0, 30000]),
      ],
      1000,
      { ...FULL, weight: 0 },
    ],
    [
      ['a', 950],
      ['b', 50],
    ],
  ),
  gives(
    'a share near 0 goes before a share of 0 once the largest is full',
    [
      [
        item('a', 1000, 0, 300, [400, 100, 0, 30000]),
        item('b', 1000, 0, 5000, [400, 1e-320, 0, 30000]),
        item('c', 1000, 0, 5000, [400, 0, 0, 30000]),
      ],
      1000,
      { ...FULL, weight: 0, floor: 0 },
    ],
    [
      ['a', 300],
      ['b', 700],
      ['c', 0],
    ],
  ),

  // figures that are 0
  gives(
    'spend without clicks and without weight has the score 0, so the floor',
    [[a(), b({ clicks: 0, leads: 0 })], 2000, { ...FULL, weight: 0 }],
    [
      ['a', 1900],
      ['b', 100],
    ],
  ),
  gives(
    'leads without clicks have the score 0 too',
    [[a(), b({ clicks: 0 })], 2000, FULL],
    [
      ['a', 1900],
      ['b', 100],
    ],
  ),
  // The rate of b, 8 / 5e-324, is infinite as a double; its score is 0 all the same.
  gives(
    'leads without clicks have the score 0 with the smallest weight there is',
    [[a(), b({ clicks: 0 })], 2000, { ...FULL, weight: 5e-324 }],
    [
      ['a', 1900],
      ['b', 100],
    ],
  ),
  gives(
    'no clicks anywhere: shares by the daily amount',
    [[item('a', 900, 0, 5000, [0, 3, 1, 30000]), item('b', 300, 0, 5000, [0, 0, 0, 100])], 1000],
    [
      ['a', 750],
      ['b', 250],
    ],
  ),
  // The mean of the two scores is a third of all.
  gives(
    'an item without spend gets the mean score, whatever its other figures',
    [[a(), b(), item('n', 1000, 100, 5000, [400, 900, 90, 0])], 3000, FULL],
    [
      ['a', 1515],
      ['b', 485],
      ['n', 1000],
    ],
  ),
  gives(
    'nothing to learn from: no floor, and nothing daily gets its least amount',
    [[plain('a', 0, 10), plain('b', 100)], 100],
    [
      ['a', 10],
      ['b', 90],
    ],
  ),
  gives(
    'no figures and nothing daily, without a least amount',
    [[plain('a', 0), plain('b', 0)], 100],
    [
      ['a', 0],
      ['b', 0],
    ],
  ),
  gives(
    'shares of 0 divide what the others cannot take',
    [
      [
        item('a', 1000, 0, 1000, [400, 20, 2, 30000]),
        item('b', 1000, 100, 5000, [400, 0, 0, 30000]),
        item('c', 1000, 0, 5000, [400, 0, 0, 30000]),
      ],
      1301,
      { ...FULL, weight: 0, floor: 0 },
    ],
    [
      ['a', 1000],
      ['b', 151],
      ['c', 150],
    ],
  ),

  // bounds
  gives(
    'a daily amount above the maximum comes down at once',
    [[a({ maxMinor: 500 }), b()], 5000],
    [
      ['a', 500],
      ['b', 1200],
    ],
  ),
  gives(
    'a daily amount below the minimum goes up at once',
    [[a(), b({ dailyMinor: 100, minMinor: 300 })], 5000],
    [
      ['a', 1200],
      ['b', 300],
    ],
  ),
  gives(
    'a minimum and maximum of 0',
    [[a(), b({ minMinor: 0, maxMinor: 0 })], 5000],
    [
      ['a', 1200],
      ['b', 0],
    ],
  ),
  gives('the upper bound is rounded down: 1201.2', [[plain('a', 1001)], 5000], [['a', 1201]]),
  // By its share b would get 485.
  gives(
    'the lower bound is rounded up: 800.8',
    [[a(), b({ dailyMinor: 1001 })], 2000],
    [
      ['a', 1199],
      ['b', 801],
    ],
  ),
  gives(
    'just the two lower bounds, 800.8 rounded up and 100',
    [[plain('a', 1001), plain('b', 0, 100)], 901],
    [
      ['a', 801],
      ['b', 100],
    ],
  ),
  // One unit less than the two lower bounds: they give way to the minimum of 0 and 100.
  gives(
    'one unit less than the lower bounds',
    [[plain('a', 1001), plain('b', 0, 100)], 900],
    [
      ['a', 800],
      ['b', 100],
    ],
  ),
  // In doubles 100 × 1.15 is 114.99999999999999.
  gives('an upper bound of 115', [[plain('a', 100)], 5000, { ...P, maxShift: 0.15 }], [['a', 115]]),
  // In doubles 1000 × (1 - 0.7) is 300.00000000000006.
  gives(
    'two lower bounds of 300 fit into 600',
    [[a(), b()], 600, { ...P, maxShift: 0.7 }],
    [
      ['a', 300],
      ['b', 300],
    ],
  ),

  // not enough money
  gives(
    'no money at all',
    [[a(), b()], 0],
    [
      ['a', 0],
      ['b', 0],
    ],
  ),
  gives(
    'no money and no least amount',
    [[a({ minMinor: 0 }), b({ minMinor: 0 })], 0],
    [
      ['a', 0],
      ['b', 0],
    ],
  ),
  gives(
    'just the two least amounts',
    [[a(), b()], 200],
    [
      ['a', 100],
      ['b', 100],
    ],
  ),
  gives(
    'one unit less than the two least amounts',
    [[a(), b()], 199],
    [
      ['a', 199],
      ['b', 0],
    ],
  ),
  gives(
    'one unit less than any least amount',
    [[a(), b()], 99],
    [
      ['a', 0],
      ['b', 0],
    ],
  ),
  gives(
    'equal shares: the larger id goes first',
    [[a({ minMinor: 600 }), a({ id: 'c', minMinor: 600 }), a({ id: 'b', minMinor: 600 })], 1300],
    [
      ['a', 650],
      ['b', 650],
      ['c', 0],
    ],
  ),
  gives(
    'the smaller share goes first, though its id is the smaller one',
    [[b({ id: 'a', minMinor: 600 }), a({ id: 'b', minMinor: 600 })], 1000],
    [
      ['a', 0],
      ['b', 1000],
    ],
  ),
  gives(
    'new items have equal shares: the smallest id keeps its least amount',
    [[plain('c', 0, 60), plain('a', 0, 60), plain('b', 0, 60)], 100],
    [
      ['a', 60],
      ['b', 0],
      ['c', 0],
    ],
  ),
  // The rest could not even take the pool: 600 is the maximum.
  gives(
    'after an item is left out the others stay inside their maximum',
    [[plain('a', 500, 600, 600), plain('b', 500, 600, 600)], 1000],
    [
      ['a', 600],
      ['b', 0],
    ],
  ),
  // Shares 0.728846…, 0.221153… and the floor 0.05: b goes, c keeps its part.
  gives(
    'an item with a least amount of 0 is not left out, though its share is the smallest',
    [
      [a({ minMinor: 600 }), b({ minMinor: 600 }), item('c', 1000, 0, 5000, [400, 0, 0, 30000])],
      700,
    ],
    [
      ['a', 655],
      ['b', 0],
      ['c', 45],
    ],
  ),

  // whole units
  gives(
    'one unit over goes to the smaller id',
    [[plain('b', 1000), plain('a', 1000)], 2001],
    [
      ['a', 1001],
      ['b', 1000],
    ],
  ),
  // 6.06…, 6.06… and 7.87…
  gives(
    'one unit over goes to the largest rest',
    [[plain('a', 10), plain('b', 10), plain('c', 13)], 20, FULL],
    [
      ['a', 6],
      ['b', 6],
      ['c', 8],
    ],
  ),
  // 5.71…, 5.71… and 8.57…
  gives(
    'two units over go to the two largest rests',
    [[plain('a', 10), plain('b', 10), plain('c', 15)], 20, FULL],
    [
      ['a', 6],
      ['b', 6],
      ['c', 8],
    ],
  ),
  gives(
    'one unit for three items',
    [[plain('a', 1), plain('b', 1), plain('c', 1)], 1, FULL],
    [
      ['a', 1],
      ['b', 0],
      ['c', 0],
    ],
  ),

  // order, extra members, parts of a lead
  gives(
    'the items of spec row 10 in another order',
    [SPEC_10.toReversed(), 3000, FULL],
    [
      ['a', 2000],
      ['b', 212],
      ['c', 788],
    ],
  ),
  // 333.33…, 33.33… and 633.33…: as doubles the rest of b is the largest, rounded they are equal.
  gives(
    'rests are equal once rounded, and the smaller id gets the unit',
    [[plain('a', 1000), plain('b', 100), plain('c', 1900)], 1000, FULL],
    [
      ['a', 334],
      ['b', 33],
      ['c', 633],
    ],
  ),
  gives(
    'ids are sorted by code units, and so are equal rests',
    [['b', 'ä', 'a', 'B', '9', '10'].map((id) => plain(id, 100)), 602],
    [
      ['10', 101],
      ['9', 101],
      ['B', 100],
      ['a', 100],
      ['b', 100],
      ['ä', 100],
    ],
  ),
  gives(
    'extra members are ignored',
    [
      [
        { share: 1, ...b(), name: null },
        { ...a(), lo: 5 },
      ],
      2000,
    ],
    [
      ['a', 1200],
      ['b', 800],
    ],
  ),
  gives(
    '-0 in every figure and in the total',
    [[item('a', -0, -0, -0, [-0, -0, -0, -0])], -0],
    [['a', 0]],
  ),
  gives(
    'every parameter -0',
    [[a(), b()], 2000, { maxShift: -0, customerWeight: -0, weight: -0, floor: -0 }],
    [
      ['a', 1000],
      ['b', 1000],
    ],
  ),
  // 7.5 + 50 × 10 / 800 = 8.125 to 2.5 + 0.625 = 3.125
  gives(
    'parts of a lead and of a customer',
    [[a({ leads: 5, customers: 0.5 }), b({ leads: 2.5 })], 2000, FULL],
    [
      ['a', 1444],
      ['b', 556],
    ],
  ),

  // the last accepted values
  gives(
    '10^12 in every figure',
    [[item('a', 1e12, 1e12, 1e12, [1e12, 1e12, 1e12, 1e12])], 1e12],
    [['a', 1e12]],
  ),
  gives(
    'two least amounts of 10^12 in a total of 10^12',
    [[plain('a', 1e12, 1e12, 1e12), plain('b', 1e12, 1e12, 1e12)], 1e12],
    [
      ['a', 1e12],
      ['b', 0],
    ],
  ),
  gives('a tenth less than 10^12', [[plain('a', 1e12, 0, 1e12)], 9e11], [['a', 9e11]]),
  gives(
    '1,000 items',
    [many(1000, (id) => plain(id, 10)), 10001],
    [['0000', 11], ...(many(1000, (id) => [id, 10]) as [string, number][]).slice(1)],
  ),
  gives('an id of 200 characters', [[a({ id: 'x'.repeat(200) })], 1100], [['x'.repeat(200), 1100]]),
  gives(
    'a minimum equal to the maximum',
    [[a({ minMinor: 700, maxMinor: 700 })], 5000],
    [['a', 700]],
  ),

  // refusals of the items
  refuses('no argument', [], 'items'),
  refuses('items of null', [null, 1], 'items'),
  refuses('items that are an object', [{ length: 0 }, 1], 'items'),
  refuses('1,001 items', [many(1001, (id) => plain(id, 1)), 1], 'items'),
  refuses('an item of null', [[a(), null], 1], 'items[1]'),
  refuses('an item that is an array', [[[]], 1], 'items[0]'),
  refuses('an item that is a text', [['a'], 1], 'items[0]'),
  ...BAD.map(([member, name, value]) =>
    refuses(`${member} of ${name}`, [[a(), b({ [member]: value })], 5000], `items[1].${member}`),
  ),
  refuses(
    'the later of two equal ids, by the order of the input',
    [[plain('z', 1), plain('b', 1), plain('a', 1), plain('b', 1)], 5000],
    'items[3].id',
  ),
  refuses(
    'minMinor one above maxMinor, also when the item is locked',
    [[a(), b({ minMinor: 5001, locked: true })], 5000],
    'items[1].minMinor',
  ),

  // refusals of the total and of p
  refuses('totalMinor of -1', [[a()], -1], 'totalMinor'),
  refuses('totalMinor of 10^12 + 1', [[a()], 1e12 + 1], 'totalMinor'),
  refuses('totalMinor of 0.5', [[a()], 0.5], 'totalMinor'),
  ...NO_NUMBERS.map(([name, value]) =>
    refuses(`totalMinor of ${name}`, [[a()], value], 'totalMinor'),
  ),
  refuses('a bad total without items', [[], -1], 'totalMinor'),
  refuses('p is null', [[a()], 1, null], 'p'),
  refuses('p is an array', [[a()], 1, [0.2, 5, 50, 0.05]], 'p'),
  refuses('p is a number', [[a()], 1, 0.2], 'p'),
  refuses('p without a member', [[a()], 1, {}], 'p.maxShift'),
  refuses('a bad p without items', [[], 1, {}], 'p.maxShift'),
  ...BAD_P.map(([member, name, value]) =>
    refuses(`p.${member} of ${name}`, [[a()], 1, { ...P, [member]: value }], `p.${member}`),
  ),
  refuses('p with members of its prototype only', [[a()], 1, Object.create(P)], 'p.maxShift'),
  refuses('an unknown member of p', [[a()], 1, { ...P, min: 1 }], 'p.min'),
  refuses(
    'an unknown member of p that is undefined',
    [[a()], 1, { ...P, min: undefined }],
    'p.min',
  ),
  refuses(
    'the first unknown member of p by code units',
    [[a()], 1, { ...P, a: 1, Z: 1, b: 1 }],
    'p.Z',
  ),

  // two bad values: the first one is reported
  refuses(
    'too many items before a bad item',
    [[null, ...many(1000, (id) => plain(id, 1))], 1],
    'items',
  ),
  ...ORDER.slice(1).map((member, i) => {
    const first = ORDER[i] as string;
    return refuses(
      `${first} before ${member}`,
      [[a({ [member]: null, [first]: null })], 1],
      `items[0].${first}`,
    );
  }),
  refuses(
    'an equal id before the figures of its item',
    [[a(), a({ dailyMinor: -1 })], 1],
    'items[1].id',
  ),
  refuses(
    'a bad maxMinor before minMinor above it',
    [[a({ minMinor: 5, maxMinor: -1 })], 1],
    'items[0].maxMinor',
  ),
  refuses(
    'minMinor above maxMinor before locked',
    [[a({ minMinor: 6, maxMinor: 5, locked: null })], 1],
    'items[0].minMinor',
  ),
  refuses(
    'the last figure of an item before the next item',
    [[a({ spendMinor: -1 }), null], 1],
    'items[0].spendMinor',
  ),
  refuses('the items before the total', [[a({ clicks: -1 })], -1], 'items[0].clicks'),
  refuses(
    'an item behind a locked one that passes the total',
    [[a({ locked: true }), b({ leads: -1 })], 1],
    'items[1].leads',
  ),
  refuses('a bad total before p', [[a()], -1, null], 'totalMinor'),
  refuses('p before a total that the locked items pass', [[a({ locked: true })], 999, null], 'p'),
  refuses(
    'the last member of p before a total that the locked items pass',
    [[a({ locked: true })], 999, { ...P, floor: 2 }],
    'p.floor',
  ),
  ...Object.keys(P)
    .slice(1)
    .map((member, i) => {
      const first = Object.keys(P)[i] as string;
      return refuses(
        `p.${first} before p.${member}`,
        [[a()], 1, { ...P, [member]: -1, [first]: -1 }],
        `p.${first}`,
      );
    }),
  refuses(
    'p.floor before an unknown member',
    [[a()], 1, { a: 1, maxShift: 0.2, customerWeight: 5, weight: 50 }],
    'p.floor',
  ),
];
