// Totals for the software tests of both homes: rows that can be handed in, and every refusal of the check
// (TAB2S04b) alone among good rows, with the one issue it must name.
import type { VersionKey } from '@erp/experiments';
import type { PutTotals, TestRow } from '@erp/server/experiments';
import {
  evenly,
  goal,
  money,
  stage,
} from '../../../server-admin/test/experiments/figure-stories/home.ts';

type Row = PutTotals['rows'][number];

/** A share, an amount and tries with hits, in two stages with two versions. */
export const HANDED_TEST: Partial<TestRow> = {
  ...evenly,
  delivery: 'outside',
  stages: [stage(1, 0, { a: 5000, b: 5000 }), stage(2, 4, { a: 3000, b: 7000 })],
  goals: [
    goal('clicked'),
    money('paid', { role: 'guard' }),
    goal('tried', { role: 'shown', measure: 'rate' }),
  ],
};

/** What makes it a draft. */
export const DRAFT = { state: 'draft', startedAt: null, intakeUntil: null } as const;

/** `n` units of which `hits` have the value 1. */
export const clicked = (
  version: VersionKey,
  n: number,
  hits: number,
  over: Partial<Row> = {},
): Row => ({
  goal: 'clicked',
  stage: 1,
  version,
  n,
  sum: hits,
  squares: hits,
  hits,
  ...over,
});
/** `n` units that each paid `each`, as the first and the second total. */
export const paid = (version: VersionKey, n: number, each: number, no = 1): [Row, Row] => {
  const row = { stage: no, version, n, sum: n * each, squares: n * each * each, hits: n };
  return [
    { goal: 'paid', ...row },
    { goal: 'paid:uncut', ...row },
  ];
};

/** What stands before every wrong row: three rows that are good. */
export const GOOD: readonly Row[] = [clicked('a', 100, 10), ...paid('a', 4, 500)];

interface Refused {
  what: string;
  /** Instead of the good call: other rows, source or `seq`. */
  over: Partial<Omit<PutTotals, 'testId'>>;
  issues: readonly { path: string; code: string }[];
}
const wrong = (what: string, row: Row, path: string, code: string): Refused => ({
  what,
  over: { rows: [...GOOD, row] },
  issues: [{ path: `rows[3]${path}`, code }],
});
const figure = (what: string, over: Partial<Row>, field: string, code: string): Refused =>
  wrong(what, clicked('b', 10, 1, over), `.${field}`, code);
const [cut, uncut] = paid('b', 4, 500);
const uncutOnly = (what: string, over: Partial<Row>): Refused => ({
  what,
  over: { rows: [...GOOD, cut, { ...uncut, ...over }] },
  issues: [3, 4].map((i) => ({ path: `rows[${i}]`, code: 'uncut' })),
});
/** Both totals of an amount with the same wrong figure. */
const amounts = (what: string, over: Partial<Row>, field: string, code: string): Refused => ({
  what,
  over: { rows: [...GOOD, { ...cut, ...over }, { ...uncut, ...over }] },
  issues: [3, 4].map((i) => ({ path: `rows[${i}].${field}`, code })),
});
const call = (what: string, over: Refused['over'], path: string, code: string): Refused => ({
  what,
  over,
  issues: [{ path, code }],
});

export const REFUSED: readonly Refused[] = [
  wrong('a goal the test does not have', clicked('b', 9, 1, { goal: 'x' }), '.goal', 'unknown'),
  figure('a stage the test does not have', { stage: 3 }, 'stage', 'unknown'),
  figure('a version the test does not have', { version: 'c' }, 'version', 'unknown'),
  wrong('an amount without its second total', cut, '', 'uncut'),
  wrong('a second total without its amount', uncut, '', 'uncut'),
  uncutOnly('a second total with another n', { n: 5 }),
  uncutOnly('a second total with other hits', { hits: 3 }),
  {
    what: 'a second total of another stage',
    over: { rows: [...GOOD, cut, { ...uncut, stage: 2 }] },
    issues: [3, 4].map((i) => ({ path: `rows[${i}]`, code: 'uncut' })),
  },
  figure('a second total of a share', { goal: 'clicked:uncut' }, 'goal', 'unknown'),
  figure('a second total of tries', { goal: 'tried:uncut' }, 'goal', 'unknown'),
  figure('missing units of a share', { goal: 'clicked:missing' }, 'goal', 'unknown'),
  figure('missing units of an amount', { goal: 'paid:missing' }, 'goal', 'unknown'),
  call('the source of the engine', { source: 'units' }, 'source', 'reserved'),
  call('no source', { source: '' }, 'source', 'length'),
  call('a source of blanks', { source: '  ' }, 'source', 'length'),
  call('a source of 61 characters', { source: 'x'.repeat(61) }, 'source', 'length'),
  ...(['n', 'sum', 'squares', 'hits'] as const).flatMap((field) => [
    figure(`${field} that is no number`, { [field]: Number.NaN }, field, 'number'),
    figure(`${field} without end`, { [field]: Number.POSITIVE_INFINITY }, field, 'number'),
    figure(`${field} below 0`, { [field]: -1 }, field, 'range'),
  ]),
  figure('more hits than units', { hits: 11 }, 'hits', 'above_n'),
  figure('half a unit', { n: 10.5 }, 'n', 'whole'),
  figure('half a hit', { hits: 0.5 }, 'hits', 'whole'),
  figure('more units than can be counted', { n: 2 ** 53 }, 'n', 'whole'),
  figure('a share above its units', { sum: 10.5 }, 'sum', 'above_n'),
  {
    what: 'an amount above the largest safe integer',
    over: { rows: [...GOOD, cut, { ...uncut, sum: 2 ** 53 }] },
    issues: [{ path: 'rows[4].sum', code: 'max' }],
  },
  figure('a share whose sum is not its hits', { sum: 2 }, 'sum', 'not_hits'),
  figure('a share without its squares', { squares: 0 }, 'squares', 'not_hits'),
  amounts('an amount with a part of a cent', { sum: 2000.5 }, 'sum', 'whole'),
  amounts('an amount without hits', { hits: 0 }, 'hits', 'impossible'),
  amounts('hits that paid less than 1 each', { sum: 3, squares: 9 }, 'hits', 'impossible'),
  amounts('squares too small for the sum', { squares: 999_000 }, 'squares', 'impossible'),
  amounts('squares too large for the sum', { squares: 4_001_000 }, 'squares', 'impossible'),
  amounts('money of no units', { n: 0, hits: 0 }, 'hits', 'impossible'),
  {
    what: 'the two totals of an amount mixed up',
    over: { rows: [...GOOD, { ...cut, sum: 2400, squares: 1_440_000 }, uncut] },
    issues: [{ path: 'rows[3].sum', code: 'above_uncut' }],
  },
  wrong('a row twice', clicked('a', 100, 10), '', 'duplicate'),
  call(
    'more than 500 rows',
    { rows: Array.from({ length: 501 }, () => clicked('a', 1, 1)) },
    'rows',
    'count',
  ),
  call('a seq below 0', { seq: -1 }, 'seq', 'whole'),
  call('a seq that is not whole', { seq: 9.5 }, 'seq', 'whole'),
  call('a seq that is no number', { seq: Number.NaN }, 'seq', 'whole'),
];

/** Ten numbers in no order; 10 is the highest. */
export const MIXED = [4, 9, 1, 10, 7, 2, 8, 3, 6, 5];
/** Rows by which the call of `seq` is known: three figures that belong together. */
export const rowsOf = (seq: number): Row[] => [clicked('b', 100, seq), ...paid('a', seq, 500)];
