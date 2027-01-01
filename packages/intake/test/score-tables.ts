// Scores a mapping on any set of fixture tables, counting as `scoreMapping` of score.ts does, and
// tells a wrong type from an open one. It gives figures only: no text names a table or a column.
import type { SourceTable, TargetType } from '../src/index.ts';
import { type FixtureTable, toTable } from './fixtures/index.ts';
import { TARGETS } from './fixtures/targets.ts';
import type { Mapped, MappingScore } from './score.ts';

export interface TableScore extends MappingScore {
  /** Tables given a type that is not the expected one, a table without a type included. */
  wrongTypes: number;
  /** Tables with an expected type that were given none. */
  openTypes: number;
}

/** Percent with one decimal: a share to reach is rounded down, a share to stay under up. */
const share = (round: (value: number) => number, part: number, whole: number) =>
  whole === 0 ? 0 : round((part * 1000) / whole) / 10;

export function scoreTables(
  tables: FixtureTable[],
  map: (table: SourceTable, targets: TargetType[]) => Mapped,
): TableScore {
  let [withField, right, wrong, typeRight, wrongTypes, openTypes] = [0, 0, 0, 0, 0, 0];
  for (const fixture of tables) {
    const { typeKey, fields } = map(toTable(fixture), TARGETS);
    const isTypeRight = typeKey === fixture.type;
    if (isTypeRight) typeRight += 1;
    else if (typeKey === null) openTypes += 1;
    else wrongTypes += 1;
    fixture.expect.forEach(({ field }, c) => {
      const got = fields[c] ?? null;
      if (field !== null) withField += 1;
      // The same key under another type is another field, so it is wrong too.
      if (got !== null && got === field && isTypeRight) right += 1;
      else if (got !== null) wrong += 1;
    });
  }
  return {
    withField,
    right,
    wrong,
    rightShare: share(Math.floor, right, withField),
    wrongShare: share(Math.ceil, wrong, withField),
    tables: tables.length,
    typeRight,
    typeShare: share(Math.floor, typeRight, tables.length),
    wrongTypes,
    openTypes,
  };
}
