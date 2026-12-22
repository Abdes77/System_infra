// The expected answers of `totals` (spec Q41.202 to Q41.204), checked against `../reference.ts`.
import type { Case } from './types.ts';

type Members = Record<string, unknown>;

const row = (day: string, figures: Members = {}) => ({
  day,
  spendMinor: 0,
  impressions: 0,
  clicks: 0,
  leads: 0,
  customers: 0,
  valueMinor: 0,
  ...figures,
});
const series = (...days: unknown[]) => ({ id: 's', days });
const total = (days: number, figures: Members = {}) => ({
  days,
  spendMinor: 0,
  impressions: 0,
  clicks: 0,
  leads: 0,
  customers: 0,
  valueMinor: 0,
  ...figures,
});

/** Every figure of a row has the same value. */
const every = (value: number) => ({
  spendMinor: value,
  impressions: value,
  clicks: value,
  leads: value,
  customers: value,
  valueMinor: value,
});

/** `count` rows from 1970-01-01 on, one a day. */
const manyRows = (count: number, figures: Members = {}) =>
  Array.from({ length: count }, (_, i) =>
    row(new Date(i * 86400000).toISOString().slice(0, 10), figures),
  );

const gives = (name: string, args: unknown[], result: unknown): Case => ({
  name: `totals: ${name}`,
  args,
  result,
});
const refuses = (name: string, args: unknown[], path: string): Case => ({
  name: `totals: ${name}`,
  args,
  throws: `totals: ${path}`,
});

const MARCH = ['2026-03-01', '2026-03-31'];
const SPEC_ROWS = [
  row('2026-03-02', { spendMinor: 500, impressions: 1000, clicks: 20, leads: 0.1 }),
  row('2026-02-28', {
    spendMinor: 1000,
    impressions: 2000,
    clicks: 31,
    leads: 0.2,
    customers: 1,
    valueMinor: 5000,
  }),
  row('2026-03-05', every(9)),
];
const SPEC_TOTAL = {
  days: 2,
  spendMinor: 1500,
  impressions: 3000,
  clicks: 51,
  leads: 0.3,
  customers: 1,
  valueMinor: 5000,
};

/** What no figure can be, besides numbers outside the range. */
const NO_NUMBERS: [name: string, value: unknown][] = [
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['null', null],
  ['undefined', undefined],
  ['a text', '1'],
];
const WHOLES = ['spendMinor', 'impressions', 'clicks', 'valueMinor'];
const PARTS = ['leads', 'customers'];
const BAD_FIGURES: [member: string, name: string, value: unknown][] = [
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
];

/** Texts and values that are no day, each refused in a row and as `from` and `to`. */
const BAD_DAYS: [name: string, value: unknown][] = [
  ['29 February of a common year', '2026-02-29'],
  ['29 February of 2100', '2100-02-29'],
  ['31 April', '2026-04-31'],
  ['month 13', '2026-13-01'],
  ['month 0', '2026-00-10'],
  ['day 0', '2026-03-00'],
  ['the last day of 1969', '1969-12-31'],
  ['one digit for the month', '2026-3-01'],
  ['a year of five digits', '10000-01-01'],
  ['a time behind the day', '2026-03-01T00:00:00Z'],
  ['a line end behind the day', '2026-03-01\n'],
  ['a space before the day', ' 2026-03-01'],
  ['an empty text', ''],
  ['a number', 20260301],
  ['null', null],
  ['undefined', undefined],
];

export const CASES: Case[] = [
  gives('spec row 1', [series(...SPEC_ROWS), '2026-02-28', '2026-03-04'], SPEC_TOTAL),
  refuses('spec row 2', [series(row('2026-11-01')), '2026-11-02', '2026-11-01'], 'from'),
  refuses(
    'spec row 3',
    [series(row('2026-02-29')), '2026-01-01', '2026-12-31'],
    'series.days[0].day',
  ),
  refuses(
    'spec row 4',
    [series(row('2026-01-01'), row('2026-01-02', { clicks: 0.5 })), '2026-03-01', '2026-03-01'],
    'series.days[1].clicks',
  ),
  refuses(
    'spec row 5',
    [series(row('2026-01-01'), row('2026-01-01')), '2026-03-01', '2026-03-01'],
    'series.days[1].day',
  ),

  // which rows count
  gives('no row at all', [series(), ...MARCH], total(0)),
  gives('no row in the range', [series(row('2026-02-28', every(7))), ...MARCH], total(0)),
  gives(
    'the first and the last day count, the days beside them do not',
    [
      series(
        row('2026-02-28', every(1)),
        row('2026-03-01', every(10)),
        row('2026-03-31', every(100)),
        row('2026-04-01', every(1000)),
      ),
      ...MARCH,
    ],
    total(2, every(110)),
  ),
  gives(
    'from and to may be one day',
    [
      series(row('2026-03-01', every(1)), row('2026-03-02', every(10)), row('2026-03-03')),
      '2026-03-02',
      '2026-03-02',
    ],
    total(1, every(10)),
  ),
  gives(
    'a range over the end of a year',
    [
      series(
        row('2026-01-01', every(5)),
        row('2025-12-31', every(3)),
        row('2025-01-01', every(7)),
        row('2026-12-31', every(9)),
      ),
      '2025-12-31',
      '2026-01-01',
    ],
    total(2, every(8)),
  ),
  gives('a row of zeros is a day too', [series(row('2026-03-07')), ...MARCH], total(1)),

  // the order of the input and extra members
  gives(
    'the rows of spec row 1 in another order',
    [series(...[...SPEC_ROWS].reverse()), '2026-02-28', '2026-03-04'],
    SPEC_TOTAL,
  ),
  // Beside 10^12 a double has steps of 2^-13 = 0.000122…: 0.00005 is lost, 0.0001 is one step.
  gives(
    'the smallest rows are the first days, given last: added first',
    [
      series(
        row('2026-03-03', { leads: 1e12, customers: 1e12 }),
        row('2026-03-02', { leads: 0.00005, customers: 0.00005 }),
        row('2026-03-01', { leads: 0.00005, customers: 0.00005 }),
      ),
      ...MARCH,
    ],
    total(3, { leads: 1000000000000.0001, customers: 1000000000000.0001 }),
  ),
  gives(
    'the smallest rows are the last days, given first: added last',
    [
      series(
        row('2026-03-03', { leads: 0.00005, customers: 0.00005 }),
        row('2026-03-02', { leads: 0.00005, customers: 0.00005 }),
        row('2026-03-01', { leads: 1e12, customers: 1e12 }),
      ),
      ...MARCH,
    ],
    total(3, { leads: 1e12, customers: 1e12 }),
  ),
  gives(
    'extra members are ignored',
    [
      {
        name: 'x',
        id: 's',
        days: [{ ...row('2026-03-01', every(2)), n: -1, note: null, days: 'x' }],
        from: 5,
      },
      ...MARCH,
    ],
    total(1, every(2)),
  ),

  // rounding, once at the end
  gives(
    'parts of a lead are rounded after they are added up',
    [
      series(
        row('2026-03-01', { leads: 0.0000004, customers: 1.0000004 }),
        row('2026-03-02', { leads: 0.0000004, customers: 1.0000004 }),
      ),
      ...MARCH,
    ],
    total(2, { leads: 0.000001, customers: 2.000001 }),
  ),
  gives(
    'the smallest number above 0 rounds to 0',
    [series(row('2026-03-01', { leads: 5e-324, customers: 5e-324 })), ...MARCH],
    total(1),
  ),
  gives('-0 in every figure gives 0', [series(row('2026-03-01', every(-0))), ...MARCH], total(1)),

  // the last accepted values
  gives('10^12 in every figure', [series(row('2026-03-01', every(1e12))), ...MARCH], {
    days: 1,
    ...every(1e12),
  }),
  gives(
    '4,000 rows of 10^12',
    [series(...manyRows(4000, every(1e12))), '1970-01-01', '1980-12-13'],
    { days: 4000, ...every(4e15) },
  ),
  gives(
    'an id of 200 characters',
    [{ id: 'x'.repeat(200), days: [row('2026-03-01', every(1))] }, ...MARCH],
    total(1, every(1)),
  ),
  gives(
    'the first and the last day there is',
    [series(row('9999-12-31', every(2)), row('1970-01-01', every(1))), '1970-01-01', '9999-12-31'],
    total(2, every(3)),
  ),
  gives(
    '29 February of leap years',
    [series(row('2000-02-29', every(1)), row('2028-02-29', every(2))), '2000-02-29', '2028-02-29'],
    total(2, every(3)),
  ),

  // refusals of the series
  refuses('no argument', [], 'series'),
  refuses('a series of null', [null, ...MARCH], 'series'),
  refuses('a series that is an array', [[row('2026-03-01')], ...MARCH], 'series'),
  refuses('a series that is a text', ['s', ...MARCH], 'series'),
  refuses('an empty id', [{ id: '', days: [] }, ...MARCH], 'series.id'),
  refuses('an id of 201 characters', [{ id: 'x'.repeat(201), days: [] }, ...MARCH], 'series.id'),
  refuses('an id that is a number', [{ id: 1, days: [] }, ...MARCH], 'series.id'),
  refuses('no id', [{ days: [] }, ...MARCH], 'series.id'),
  refuses('no days', [{ id: 's' }, ...MARCH], 'series.days'),
  refuses('days that are an object', [{ id: 's', days: { length: 0 } }, ...MARCH], 'series.days'),
  refuses('4,001 rows', [series(...manyRows(4001)), ...MARCH], 'series.days'),
  refuses('a row of null', [series(row('2026-03-01'), null), ...MARCH], 'series.days[1]'),
  refuses('a row that is an array', [series([]), ...MARCH], 'series.days[0]'),
  refuses('a row that is a text', [series('2026-03-01'), ...MARCH], 'series.days[0]'),
  ...BAD_DAYS.map(([name, day]) =>
    refuses(
      `a row with ${name} as its day`,
      [series(row('2026-03-05'), { ...row(''), day }), ...MARCH],
      'series.days[1].day',
    ),
  ),
  refuses(
    'the later of two equal days, by the order of the input',
    [series(row('2026-03-09'), row('2026-03-02'), row('2026-03-05'), row('2026-03-02')), ...MARCH],
    'series.days[3].day',
  ),
  ...BAD_FIGURES.map(([member, name, value]) =>
    refuses(
      `${member} of ${name}`,
      [series(row('2026-03-05'), row('2026-03-02', { [member]: value })), ...MARCH],
      `series.days[1].${member}`,
    ),
  ),

  // refusals of from and to
  ...BAD_DAYS.map(([name, day]) =>
    refuses(`from is ${name}`, [series(), day, '2026-03-31'], 'from'),
  ),
  ...BAD_DAYS.map(([name, day]) => refuses(`to is ${name}`, [series(), '2026-03-01', day], 'to')),
  refuses('from one day after to', [series(), '2026-03-02', '2026-03-01'], 'from'),

  // two bad values: the first one is reported
  refuses('id before days', [{ id: '', days: null }, ...MARCH], 'series.id'),
  refuses(
    'too many rows before a bad row',
    [series(null, ...manyRows(4000)), ...MARCH],
    'series.days',
  ),
  refuses(
    'the last figure of a row before the day of the next',
    [series(row('2026-03-01', { valueMinor: -1 }), row('2026-02-30')), ...MARCH],
    'series.days[0].valueMinor',
  ),
  refuses(
    'the day of a row before its figures',
    [series(row('2026-02-30', { spendMinor: -1 })), ...MARCH],
    'series.days[0].day',
  ),
  refuses(
    'an equal day before the figures of its row',
    [series(row('2026-03-01'), row('2026-03-01', { spendMinor: -1 })), ...MARCH],
    'series.days[1].day',
  ),
  ...['spendMinor', 'impressions', 'clicks', 'leads', 'customers'].map((member, i, all) => {
    const next = [...all, 'valueMinor'][i + 1] as string;
    return refuses(
      `${member} before ${next}`,
      [series(row('2026-03-01', { [next]: -1, [member]: -1 })), ...MARCH],
      `series.days[0].${member}`,
    );
  }),
  refuses(
    'a row outside the range before from',
    [series(row('2026-01-01', { clicks: -1 })), 'x', 'y'],
    'series.days[0].clicks',
  ),
  refuses('from before to', [series(), 'x', 'y'], 'from'),
  refuses('a bad to before from after to', [series(), '2026-03-05', '2026-02-30'], 'to'),
];
