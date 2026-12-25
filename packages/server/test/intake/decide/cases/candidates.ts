// Which record a row may be (design 4.2 and D7, corrected: the holders of a key are counted before
// the taken ones are left out), written by hand from the design, never from an implementation.
// Records are capitals, keys are small letters.
import type { RowMatch } from '../../../../src/intake/decide/types.ts';

export interface MatchCase {
  name: string;
  /** Row number, and its key per match field. */
  rows: readonly (readonly [rowNo: number, keys: readonly (string | null)[]])[];
  /** Per match field: the records under each key. */
  holders: readonly Readonly<Record<string, readonly string[]>>[];
  taken?: readonly string[];
  /** In the order of the rows. */
  answers: readonly (readonly [rowNo: number, answer: RowMatch])[];
}

const none: RowMatch = { found: 'none' };
const one = (recordId: string, by: number): RowMatch => ({ found: 'one', recordId, by });
const severalRecords = (...recordIds: string[]): RowMatch => ({
  found: 'several_records',
  recordIds,
});
const severalRows = (recordId: string): RowMatch => ({ found: 'several_rows', recordId });

export const MATCH_CASES: readonly MatchCase[] = [
  // ---------- one row, field by field ----------
  {
    name: 'nobody has a key of the row',
    rows: [[1, ['a', 'p']]],
    holders: [{ b: ['R'] }, { q: ['S'] }],
    answers: [[1, none]],
  },
  {
    name: 'a row without any key',
    rows: [[1, [null, null]]],
    holders: [{ a: ['R'] }, { p: ['S'] }],
    answers: [[1, none]],
  },
  {
    name: 'one by the first field',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['R'], b: ['S'] }, {}],
    answers: [[1, one('R', 0)]],
  },
  {
    name: 'the first key is empty: one by the second field',
    rows: [[1, [null, 'p']]],
    holders: [{ a: ['S'] }, { p: ['R'] }],
    answers: [[1, one('R', 1)]],
  },
  {
    name: 'nobody has the first key: one by the second field',
    rows: [[1, ['a', 'p']]],
    holders: [{ b: ['S'] }, { p: ['R'] }],
    answers: [[1, one('R', 1)]],
  },
  {
    name: 'only the third field has a holder',
    rows: [[1, ['a', null, 'x']]],
    holders: [{}, { p: ['S'] }, { x: ['R'] }],
    answers: [[1, one('R', 2)]],
  },
  {
    name: 'a key says nothing in another field',
    rows: [[1, ['a', 'b']]],
    holders: [{ b: ['R'] }, { a: ['S'] }],
    answers: [[1, none]],
  },
  {
    name: 'two holders, sorted',
    rows: [[1, ['a']]],
    holders: [{ a: ['S', 'R'] }],
    answers: [[1, severalRecords('R', 'S')]],
  },
  {
    name: 'the same holder twice in the list is one',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['R', 'R'] }, { p: ['R', 'R'] }],
    answers: [[1, one('R', 0)]],
  },

  // ---------- taken records ----------
  {
    name: 'one taken and one free holder: several records, with the free one alone',
    rows: [[1, ['a']]],
    holders: [{ a: ['R', 'T'] }],
    taken: ['T'],
    answers: [[1, severalRecords('R')]],
  },
  {
    name: 'one taken and one free holder: the second field does not settle it',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['T', 'R'] }, { p: ['R'] }],
    taken: ['T'],
    answers: [[1, severalRecords('R')]],
  },
  {
    name: 'one taken and two free holders: the two free ones',
    rows: [[1, ['a']]],
    holders: [{ a: ['S', 'T', 'R'] }],
    taken: ['T'],
    answers: [[1, severalRecords('R', 'S')]],
  },
  {
    name: 'two taken holders: the next field is asked',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['T', 'U'] }, { p: ['R'] }],
    taken: ['T', 'U'],
    answers: [[1, one('R', 1)]],
  },
  {
    name: 'two taken holders and no other field',
    rows: [[1, ['a']]],
    holders: [{ a: ['T', 'U'] }],
    taken: ['T', 'U'],
    answers: [[1, none]],
  },
  {
    name: 'one taken holder: one by the free holder of the second field',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['T'] }, { p: ['R'] }],
    taken: ['T'],
    answers: [[1, one('R', 1)]],
  },
  {
    name: 'every holder of every field is taken',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['T'] }, { p: ['U'] }],
    taken: ['T', 'U'],
    answers: [[1, none]],
  },

  // ---------- what a later field says ----------
  {
    name: 'a later field names the same record',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['R'] }, { p: ['R'] }],
    answers: [[1, one('R', 0)]],
  },
  {
    name: 'a later field names another record',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['S'] }, { p: ['R'] }],
    answers: [[1, severalRecords('R', 'S')]],
  },
  {
    name: 'a later field names the same record and another',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['R'] }, { p: ['R', 'S'] }],
    answers: [[1, severalRecords('R', 'S')]],
  },
  {
    name: 'the third field names another record',
    rows: [[1, ['a', 'p', 'x']]],
    holders: [{ a: ['R'] }, { p: ['R'] }, { x: ['S'] }],
    answers: [[1, severalRecords('R', 'S')]],
  },
  {
    name: 'a later field has a taken holder and, free, the record of the first field',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['R'] }, { p: ['R', 'T'] }],
    taken: ['T'],
    answers: [[1, severalRecords('R')]],
  },
  {
    name: 'a later field with taken holders only says nothing',
    rows: [[1, ['a', 'p']]],
    holders: [{ a: ['R'] }, { p: ['T', 'U'] }],
    taken: ['T', 'U'],
    answers: [[1, one('R', 0)]],
  },

  // ---------- several rows ----------
  {
    name: 'two rows with one key',
    rows: [
      [1, ['a']],
      [2, ['a']],
    ],
    holders: [{ a: ['R'] }],
    answers: [
      [1, severalRows('R')],
      [2, severalRows('R')],
    ],
  },
  {
    name: 'three rows with one key, and one that has another',
    rows: [
      [7, ['a']],
      [3, ['a']],
      [5, ['b']],
      [1, ['a']],
    ],
    holders: [{ a: ['R'], b: ['S'] }],
    answers: [
      [7, severalRows('R')],
      [3, severalRows('R')],
      [5, one('S', 0)],
      [1, severalRows('R')],
    ],
  },
  {
    name: 'two rows reach one record by different fields',
    rows: [
      [1, ['a', null]],
      [2, [null, 'p']],
    ],
    holders: [{ a: ['R'] }, { p: ['R'] }],
    answers: [
      [1, severalRows('R')],
      [2, severalRows('R')],
    ],
  },
  {
    name: 'R has the keys r and p, S has s; the rows are (r, p) and (s, p)',
    rows: [
      [1, ['r', 'p']],
      [2, ['s', 'p']],
    ],
    holders: [{ r: ['R'], s: ['S'] }, { p: ['R'] }],
    answers: [
      [1, severalRows('R')],
      [2, severalRecords('R', 'S')],
    ],
  },
  {
    name: 'two rows with one key, one of which names a second record as well',
    rows: [
      [1, ['a', null]],
      [2, ['a', 'p']],
    ],
    holders: [{ a: ['R'] }, { p: ['S'] }],
    answers: [
      [1, severalRows('R')],
      [2, severalRecords('R', 'S')],
    ],
  },
  {
    name: 'two rows with one key that two records have',
    rows: [
      [1, ['a']],
      [2, ['a']],
    ],
    holders: [{ a: ['R', 'S'] }],
    answers: [
      [1, severalRecords('R', 'S')],
      [2, severalRecords('R', 'S')],
    ],
  },
  {
    name: 'two rows with one key that a taken and a free record have',
    rows: [
      [1, ['a', null]],
      [2, ['a', null]],
      [3, [null, 'p']],
    ],
    holders: [{ a: ['R', 'T'] }, { p: ['R'] }],
    taken: ['T'],
    answers: [
      [1, severalRecords('R')],
      [2, severalRecords('R')],
      [3, severalRows('R')],
    ],
  },
  {
    name: 'two rows share the key of a taken record, and each has a record of its own',
    rows: [
      [1, ['a', 'p']],
      [2, ['a', 'q']],
    ],
    holders: [{ a: ['T'] }, { p: ['R'], q: ['S'] }],
    taken: ['T'],
    answers: [
      [1, one('R', 1)],
      [2, one('S', 1)],
    ],
  },
  {
    name: 'rows that share a key nobody has',
    rows: [
      [1, ['a']],
      [2, ['a']],
      [3, ['a']],
    ],
    holders: [{ b: ['R'] }],
    answers: [
      [1, none],
      [2, none],
      [3, none],
    ],
  },

  // ---------- the shape of the input ----------
  { name: 'no rows', rows: [], holders: [{ a: ['R'] }], answers: [] },
  {
    name: 'a row with fewer keys than there are fields',
    rows: [
      [1, ['a']],
      [2, []],
    ],
    holders: [{ a: ['R'] }, { p: ['S'] }],
    answers: [
      [1, one('R', 0)],
      [2, none],
    ],
  },
];
