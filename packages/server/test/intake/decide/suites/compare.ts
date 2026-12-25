// The cases of compare.ts against an implementation given as an argument, called only inside `it`:
// see keys.ts beside this file.
import { describe, expect, it } from 'vitest';
import type {
  CompareInput,
  CompareRow,
  ObjectComparison,
} from '../../../../src/intake/decide/types.ts';
import {
  type CompareCase,
  type Compared,
  GROUP_CASES,
  REFUSED_CASES,
  SUM_CASES,
} from '../cases/compare.ts';

export interface Compare {
  compareObject(input: CompareInput): ObjectComparison;
}

/** The rows one time only, as a reader of many rows hands them over: a second pass finds none. */
function* once(rows: readonly CompareRow[]): Generator<CompareRow> {
  yield* rows;
}

/** The input of a case; the lists are frozen, for the function has no business changing them. */
function inputOf(
  {
    read,
    moneyFieldIds = [],
    vendorCount = null,
    goneThere = 0,
    onlyHere = 0,
    openFields = 0,
  }: Compared,
  rows: readonly CompareRow[],
): CompareInput {
  return Object.freeze({
    read,
    rows: once(rows.map((r) => Object.freeze({ ...r, money: Object.freeze([...r.money]) }))),
    moneyFieldIds: Object.freeze([...moneyFieldIds]),
    vendorCount,
    goneThere,
    onlyHere,
    openFields,
  });
}

export function compareSuite({ compareObject }: Compare): void {
  const register = (cases: readonly CompareCase[]) => {
    for (const given of cases) {
      it(given.name, () => {
        // The order of the rows changes nothing.
        for (const rows of [given.rows, [...given.rows].reverse()]) {
          const got = compareObject(inputOf(given, rows));
          expect(got).toEqual(given.answer);
          // `toEqual` does not look at the order of the keys; the reasons come sorted.
          expect(Object.keys(got.skipped)).toEqual(Object.keys(given.answer.skipped));
        }
      });
    }
  };

  describe('Q40.612 groups', () => {
    register(GROUP_CASES);
  });

  describe('Q40.612 sums', () => {
    register(SUM_CASES);
    for (const given of REFUSED_CASES) {
      it(given.name, () => {
        expect(() => compareObject(inputOf(given, given.rows))).toThrow(RangeError);
      });
    }
  });
}
