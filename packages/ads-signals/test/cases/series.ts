// Shared by the case files of `anomaly` and `fatigue` (S02b): rows, series, and every refusal of the
// argument `series` (spec Q41.203, section 3 of the track's contract). Data and small builders only.
import type { Case } from './types.ts';

export type Members = Record<string, unknown>;

export const row = (day: string, figures: Members = {}) => ({
  day,
  spendMinor: 0,
  impressions: 0,
  clicks: 0,
  leads: 0,
  customers: 0,
  valueMinor: 0,
  ...figures,
});
export const series = (...days: unknown[]) => ({ id: 's', days });

/** Every figure of a row has the same value. */
export const every = (value: number) => ({
  spendMinor: value,
  impressions: value,
  clicks: value,
  leads: value,
  customers: value,
  valueMinor: value,
});

/** `count` rows from `first` on, one a day; `figures` gives those of the row at an index. */
export const manyRows = (first: string, count: number, figures: (i: number) => Members) =>
  Array.from({ length: count }, (_, i) =>
    row(new Date(Date.parse(first) + i * 86400000).toISOString().slice(0, 10), figures(i)),
  );

/** What no figure can be, besides numbers outside the range. */
export const NO_NUMBERS: readonly [name: string, value: unknown][] = [
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['null', null],
  ['undefined', undefined],
  ['a text', '1'],
];

/** Values that are no day: in a row, as `day` of `anomaly` and as `today` of `fatigue`. */
export const BAD_DAYS: readonly [name: string, value: unknown][] = [
  ['29 February of a common year', '2026-02-29'],
  ['29 February of 2100', '2100-02-29'],
  ['31 April', '2026-04-31'],
  ['month 13', '2026-13-01'],
  ['day 0', '2026-03-00'],
  ['the last day of 1969', '1969-12-31'],
  ['one digit for the month', '2026-3-01'],
  ['a year of five digits', '10000-01-01'],
  ['a time behind the day', '2026-03-01T00:00:00Z'],
  ['a line end behind the day', '2026-03-01\n'],
  ['an empty text', ''],
  ['a number', 20260301],
  ['null', null],
  ['undefined', undefined],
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

/** Every refusal of `series` by `fn`; `rest` holds the good arguments behind it. */
export function seriesRefusals(fn: string, rest: readonly unknown[]): Case[] {
  const refuses = (name: string, value: unknown, path: string): Case => ({
    name: `${fn}: ${name}`,
    args: [value, ...rest],
    throws: `${fn}: ${path}`,
  });
  return [
    { name: `${fn}: no argument`, args: [], throws: `${fn}: series` },
    refuses('a series of null', null, 'series'),
    refuses('a series that is an array', [row('2026-03-01')], 'series'),
    refuses('a series that is a text', 's', 'series'),
    refuses('an empty id', { id: '', days: [] }, 'series.id'),
    refuses('an id of 201 characters', { id: 'x'.repeat(201), days: [] }, 'series.id'),
    refuses('an id that is a number', { id: 1, days: [] }, 'series.id'),
    refuses('no id', { days: [] }, 'series.id'),
    refuses('no days', { id: 's' }, 'series.days'),
    refuses('days that are an object', { id: 's', days: { length: 0 } }, 'series.days'),
    refuses('4,001 rows', series(...manyRows('1970-01-01', 4001, () => ({}))), 'series.days'),
    refuses('a row of null', series(row('2026-03-01'), null), 'series.days[1]'),
    refuses('a row that is an array', series([]), 'series.days[0]'),
    refuses('a row that is a text', series('2026-03-01'), 'series.days[0]'),
    ...BAD_DAYS.map(([name, day]) =>
      refuses(
        `a row with ${name} as its day`,
        series(row('2026-03-05'), { ...row(''), day }),
        'series.days[1].day',
      ),
    ),
    refuses(
      'the later of two equal days, by the order of the input',
      series(row('2026-03-09'), row('2026-03-02'), row('2026-03-05'), row('2026-03-02')),
      'series.days[3].day',
    ),
    ...BAD_FIGURES.map(([member, name, value]) =>
      refuses(
        `${member} of ${name}`,
        series(row('2026-03-05'), row('2026-03-02', { [member]: value })),
        `series.days[1].${member}`,
      ),
    ),
    // two bad values: the first one is reported
    refuses('id before days', { id: '', days: null }, 'series.id'),
    refuses(
      'the last figure of a row before the day of the next',
      series(row('2026-03-01', { valueMinor: -1 }), row('2026-02-30')),
      'series.days[0].valueMinor',
    ),
    refuses(
      'the day of a row before its figures',
      series(row('2026-02-30', { spendMinor: -1 })),
      'series.days[0].day',
    ),
    refuses(
      'an equal day before the figures of its row',
      series(row('2026-03-01'), row('2026-03-01', { spendMinor: -1 })),
      'series.days[1].day',
    ),
    ...['spendMinor', 'impressions', 'clicks', 'leads', 'customers'].map((member, i, all) => {
      const next = [...all, 'valueMinor'][i + 1] as string;
      return refuses(
        `${member} before ${next}`,
        series(row('2026-03-01', { [next]: -1, [member]: -1 })),
        `series.days[0].${member}`,
      );
    }),
  ];
}
