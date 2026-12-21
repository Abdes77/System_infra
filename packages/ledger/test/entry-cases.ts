import type { EntryIssue, EntryLine } from '../src/index.ts';

const dr = (accountId: string, debit: number): EntryLine => ({ accountId, debit, credit: 0 });
const cr = (accountId: string, credit: number): EntryLine => ({ accountId, debit: 0, credit });

const MAX = Number.MAX_SAFE_INTEGER;
const many = (count: number): EntryLine[] =>
  Array.from({ length: count }, (_, i) => (i % 2 === 0 ? dr('a', 1) : cr('b', 1)));

export const ENTRY_CASES: {
  name: string;
  lines: EntryLine[];
  opts?: { maxLines?: number };
  expected: EntryIssue[];
}[] = [
  // sound entries
  { name: 'sound: two lines', lines: [dr('a', 100), cr('b', 100)], expected: [] },
  {
    name: 'sound: three lines, one debit and two credits',
    lines: [dr('a', 125), cr('b', 100), cr('c', 25)],
    expected: [],
  },
  {
    name: 'sound: four lines on two accounts',
    lines: [dr('a', 10), dr('b', 20), cr('c', 25), cr('d', 5)],
    expected: [],
  },
  {
    name: 'sound: one unit',
    lines: [dr('a', 1), cr('b', 1)],
    expected: [],
  },
  {
    name: 'sound: the largest safe amount',
    lines: [dr('a', MAX), cr('b', MAX)],
    expected: [],
  },
  {
    name: 'sound: dimensions and currency are not checked',
    lines: [
      {
        accountId: 'a',
        debit: 50,
        credit: 0,
        costCenterId: 'cc',
        amountCurrency: { amount: 5, currency: 'EUR' },
      },
      { accountId: 'b', debit: 0, credit: 50, description: 'x', partnerId: null },
    ],
    expected: [],
  },
  {
    name: 'sound: exactly 1,000 lines',
    lines: many(1000),
    expected: [],
  },
  // no_lines
  { name: 'no lines', lines: [], expected: [{ path: 'lines', code: 'no_lines' }] },
  {
    name: 'no lines with a small maxLines',
    lines: [],
    opts: { maxLines: 2 },
    expected: [{ path: 'lines', code: 'no_lines' }],
  },
  // too_many_lines
  {
    name: '1,001 lines',
    lines: many(1001),
    expected: [{ path: 'lines', code: 'too_many_lines' }],
  },
  {
    name: 'too many lines hides every other issue',
    lines: [...many(1000), { accountId: 'x', debit: -1, credit: 0 }],
    expected: [{ path: 'lines', code: 'too_many_lines' }],
  },
  {
    name: 'maxLines 2 refuses three lines',
    lines: [dr('a', 2), cr('b', 1), cr('c', 1)],
    opts: { maxLines: 2 },
    expected: [{ path: 'lines', code: 'too_many_lines' }],
  },
  {
    name: 'maxLines 2 accepts two lines',
    lines: [dr('a', 2), cr('b', 2)],
    opts: { maxLines: 2 },
    expected: [],
  },
  {
    name: 'maxLines 3 allows what the default also allows',
    lines: [dr('a', 2), cr('b', 1), cr('c', 1)],
    opts: { maxLines: 3 },
    expected: [],
  },
  // line_empty
  {
    name: 'an empty line',
    lines: [dr('a', 5), cr('b', 5), { accountId: 'c', debit: 0, credit: 0 }],
    expected: [{ path: 'lines.2', code: 'line_empty' }],
  },
  {
    name: 'only an empty line',
    lines: [{ accountId: 'a', debit: 0, credit: 0 }],
    expected: [{ path: 'lines.0', code: 'line_empty' }],
  },
  // line_both_sides
  {
    name: 'a line on both sides',
    lines: [{ accountId: 'a', debit: 5, credit: 5 }, dr('b', 1), cr('c', 1)],
    expected: [{ path: 'lines.0', code: 'line_both_sides' }],
  },
  {
    name: 'both sides with unequal amounts',
    lines: [dr('a', 7), { accountId: 'b', debit: 3, credit: 10 }],
    expected: [{ path: 'lines.1', code: 'line_both_sides' }],
  },
  // line_negative
  {
    name: 'a negative debit',
    lines: [{ accountId: 'a', debit: -5, credit: 0 }, cr('b', 5)],
    expected: [{ path: 'lines.0.debit', code: 'line_negative' }],
  },
  {
    name: 'a negative credit',
    lines: [dr('a', 5), { accountId: 'b', debit: 0, credit: -5 }],
    expected: [{ path: 'lines.1.credit', code: 'line_negative' }],
  },
  {
    name: 'a negative debit with a positive credit is only negative',
    lines: [{ accountId: 'a', debit: -1, credit: 4 }, dr('b', 3)],
    expected: [{ path: 'lines.0.debit', code: 'line_negative' }],
  },
  // out_of_range on a line
  {
    name: 'NaN debit',
    lines: [{ accountId: 'a', debit: Number.NaN, credit: 0 }, cr('b', 1)],
    expected: [{ path: 'lines.0.debit', code: 'out_of_range' }],
  },
  {
    name: 'NaN credit',
    lines: [dr('a', 1), { accountId: 'b', debit: 0, credit: Number.NaN }],
    expected: [{ path: 'lines.1.credit', code: 'out_of_range' }],
  },
  {
    name: 'a fractional debit',
    lines: [{ accountId: 'a', debit: 10.5, credit: 0 }, cr('b', 10.5)],
    expected: [
      { path: 'lines.0.debit', code: 'out_of_range' },
      { path: 'lines.1.credit', code: 'out_of_range' },
    ],
  },
  {
    name: 'a tiny fraction of a credit',
    lines: [dr('a', 1), { accountId: 'b', debit: 0, credit: 0.1 }],
    expected: [{ path: 'lines.1.credit', code: 'out_of_range' }],
  },
  {
    name: '2 ** 53 is not safe',
    lines: [{ accountId: 'a', debit: 2 ** 53, credit: 0 }, cr('b', 1)],
    expected: [{ path: 'lines.0.debit', code: 'out_of_range' }],
  },
  {
    name: 'a negative number beyond the safe range is out of range, not negative',
    lines: [dr('a', 1), { accountId: 'b', debit: 0, credit: -(2 ** 53) }],
    expected: [{ path: 'lines.1.credit', code: 'out_of_range' }],
  },
  {
    name: 'Infinity is out of range',
    lines: [{ accountId: 'a', debit: Number.POSITIVE_INFINITY, credit: 0 }, cr('b', 1)],
    expected: [{ path: 'lines.0.debit', code: 'out_of_range' }],
  },
  {
    name: 'both sides out of range on one line give two issues, debit first',
    lines: [{ accountId: 'a', debit: Number.NaN, credit: 0.5 }, dr('b', 1)],
    expected: [
      { path: 'lines.0.debit', code: 'out_of_range' },
      { path: 'lines.0.credit', code: 'out_of_range' },
    ],
  },
  // totals
  {
    name: 'a single line is unbalanced',
    lines: [dr('a', 100)],
    expected: [{ path: 'lines', code: 'unbalanced' }],
  },
  {
    name: 'debits above credits',
    lines: [dr('a', 101), cr('b', 100)],
    expected: [{ path: 'lines', code: 'unbalanced' }],
  },
  {
    name: 'credits above debits over three lines',
    lines: [dr('a', 50), cr('b', 30), cr('c', 21)],
    expected: [{ path: 'lines', code: 'unbalanced' }],
  },
  {
    name: 'unbalanced by one unit in a large entry',
    lines: [...many(10), dr('z', 1)],
    expected: [{ path: 'lines', code: 'unbalanced' }],
  },
  {
    name: 'totals beyond the safe range, both sides',
    lines: [dr('a', MAX), dr('b', 1), cr('c', MAX), cr('d', 1)],
    expected: [{ path: 'lines', code: 'out_of_range' }],
  },
  {
    name: 'a debit total beyond the safe range, credits small',
    lines: [dr('a', MAX), dr('b', MAX), cr('c', 1)],
    expected: [{ path: 'lines', code: 'out_of_range' }],
  },
  {
    name: 'a credit total beyond the safe range, debits small',
    lines: [dr('a', 1), cr('b', MAX), cr('c', 2)],
    expected: [{ path: 'lines', code: 'out_of_range' }],
  },
  // several issues, in line order
  {
    name: 'several line issues come in line order',
    lines: [
      { accountId: 'a', debit: 0, credit: 0 },
      { accountId: 'b', debit: -1, credit: 0 },
      { accountId: 'c', debit: 2, credit: 3 },
      { accountId: 'd', debit: 0, credit: 1.5 },
      dr('e', 4),
    ],
    expected: [
      { path: 'lines.0', code: 'line_empty' },
      { path: 'lines.1.debit', code: 'line_negative' },
      { path: 'lines.2', code: 'line_both_sides' },
      { path: 'lines.3.credit', code: 'out_of_range' },
    ],
  },
  {
    name: 'line issues hide the totals check',
    lines: [{ accountId: 'a', debit: 0, credit: 0 }, dr('b', 100)],
    expected: [{ path: 'lines.0', code: 'line_empty' }],
  },
  {
    name: 'a negative credit and an empty line before it',
    lines: [
      { accountId: 'a', debit: 0, credit: 0 },
      { accountId: 'b', debit: 0, credit: -2 },
    ],
    expected: [
      { path: 'lines.0', code: 'line_empty' },
      { path: 'lines.1.credit', code: 'line_negative' },
    ],
  },
];

export const MERGE_CASES: { name: string; lines: EntryLine[]; expected: EntryLine[] }[] = [
  { name: 'no lines', lines: [], expected: [] },
  {
    name: 'different accounts stay apart',
    lines: [dr('a', 10), cr('b', 10)],
    expected: [dr('a', 10), cr('b', 10)],
  },
  {
    name: 'same account and side add up',
    lines: [dr('a', 10), dr('a', 5), cr('b', 15)],
    expected: [dr('a', 15), cr('b', 15)],
  },
  {
    name: 'a net that changes side: debit net becomes a credit',
    lines: [dr('a', 10), cr('a', 25), dr('b', 15)],
    expected: [cr('a', 15), dr('b', 15)],
  },
  {
    name: 'a net that changes side: credit net becomes a debit',
    lines: [cr('a', 3), dr('a', 8), cr('b', 5)],
    expected: [dr('a', 5), cr('b', 5)],
  },
  {
    name: 'a net of 0 is dropped',
    lines: [dr('a', 10), cr('a', 10), dr('b', 4), cr('c', 4)],
    expected: [dr('b', 4), cr('c', 4)],
  },
  {
    name: 'everything nets to 0',
    lines: [dr('a', 7), cr('a', 7)],
    expected: [],
  },
  {
    name: 'the order is that of the first appearance',
    lines: [dr('b', 1), dr('a', 2), cr('c', 4), dr('b', 1)],
    expected: [dr('b', 2), dr('a', 2), cr('c', 4)],
  },
  {
    name: 'a different cost centre is a different key',
    lines: [
      { accountId: 'a', debit: 5, credit: 0, costCenterId: 'k1' },
      { accountId: 'a', debit: 5, credit: 0, costCenterId: 'k2' },
      { accountId: 'a', debit: 5, credit: 0, costCenterId: 'k1' },
    ],
    expected: [
      { accountId: 'a', debit: 10, credit: 0, costCenterId: 'k1' },
      { accountId: 'a', debit: 5, credit: 0, costCenterId: 'k2' },
    ],
  },
  {
    name: 'a different project is a different key',
    lines: [
      { accountId: 'a', debit: 0, credit: 5, projectId: 'p1' },
      { accountId: 'a', debit: 0, credit: 6, projectId: 'p2' },
    ],
    expected: [
      { accountId: 'a', debit: 0, credit: 5, projectId: 'p1' },
      { accountId: 'a', debit: 0, credit: 6, projectId: 'p2' },
    ],
  },
  {
    name: 'a different partner is a different key',
    lines: [
      { accountId: 'a', debit: 5, credit: 0, partnerId: 'c1' },
      { accountId: 'a', debit: 5, credit: 0, partnerId: 'c2' },
    ],
    expected: [
      { accountId: 'a', debit: 5, credit: 0, partnerId: 'c1' },
      { accountId: 'a', debit: 5, credit: 0, partnerId: 'c2' },
    ],
  },
  {
    name: 'a different VAT number is a different key',
    lines: [
      { accountId: 'a', debit: 5, credit: 0, vatNumber: 'SE1' },
      { accountId: 'a', debit: 5, credit: 0, vatNumber: 'SE2' },
    ],
    expected: [
      { accountId: 'a', debit: 5, credit: 0, vatNumber: 'SE1' },
      { accountId: 'a', debit: 5, credit: 0, vatNumber: 'SE2' },
    ],
  },
  {
    name: 'a different tax code is a different key',
    lines: [
      { accountId: 'a', debit: 0, credit: 5, taxCode: 'S25' },
      { accountId: 'a', debit: 0, credit: 5, taxCode: 'S12' },
      { accountId: 'a', debit: 0, credit: 5 },
    ],
    expected: [
      { accountId: 'a', debit: 0, credit: 5, taxCode: 'S25' },
      { accountId: 'a', debit: 0, credit: 5, taxCode: 'S12' },
      { accountId: 'a', debit: 0, credit: 5 },
    ],
  },
  {
    name: 'an absent member and null are the same key, the first line is kept as it is',
    lines: [
      { accountId: 'a', debit: 5, credit: 0 },
      { accountId: 'a', debit: 6, credit: 0, costCenterId: null, partnerId: null, taxCode: null },
    ],
    expected: [{ accountId: 'a', debit: 11, credit: 0 }],
  },
  {
    name: 'null first, absent second: the copy of the first line keeps its null',
    lines: [
      { accountId: 'a', debit: 0, credit: 2, projectId: null, vatNumber: null },
      { accountId: 'a', debit: 0, credit: 3 },
    ],
    expected: [{ accountId: 'a', debit: 0, credit: 5, projectId: null, vatNumber: null }],
  },
  {
    name: 'the description is the first line description',
    lines: [
      { accountId: 'a', debit: 5, credit: 0, description: 'first' },
      { accountId: 'a', debit: 5, credit: 0, description: 'second' },
      { accountId: 'a', debit: 0, credit: 1 },
    ],
    expected: [{ accountId: 'a', debit: 9, credit: 0, description: 'first' }],
  },
  {
    name: 'amountCurrency is dropped when a group has more than one line',
    lines: [
      { accountId: 'a', debit: 10, credit: 0, amountCurrency: { amount: 1, currency: 'EUR' } },
      { accountId: 'a', debit: 10, credit: 0, amountCurrency: { amount: 1, currency: 'EUR' } },
    ],
    expected: [{ accountId: 'a', debit: 20, credit: 0 }],
  },
  {
    name: 'amountCurrency is kept on a group of one line',
    lines: [
      { accountId: 'a', debit: 10, credit: 0, amountCurrency: { amount: 1, currency: 'EUR' } },
      cr('b', 10),
    ],
    expected: [
      { accountId: 'a', debit: 10, credit: 0, amountCurrency: { amount: 1, currency: 'EUR' } },
      cr('b', 10),
    ],
  },
  {
    name: 'a line on both sides is netted',
    lines: [{ accountId: 'a', debit: 9, credit: 4 }],
    expected: [dr('a', 5)],
  },
];
