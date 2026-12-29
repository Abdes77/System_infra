// The fixture tables that measure column kinds (KIMP2a) and the mapping by rules (KIMP2b).
// Everything is invented. Never change an expectation to make an implementation pass.
import type { SourceTable } from '../../src/index.ts';
import { ENGLISH_HELD_OUT } from './held-out/english.ts';
import { MIXED_HELD_OUT } from './held-out/mixed.ts';
import { SWEDISH_HELD_OUT } from './held-out/swedish.ts';
import { ENGLISH } from './tables/english.ts';
import { MIXED } from './tables/mixed.ts';
import { SWEDISH } from './tables/swedish.ts';
import type { FixtureTable } from './types.ts';

export type { FixtureColumn, FixtureTable } from './types.ts';

/** A third of each group: only their figures are shown, never their columns. */
export const HELD_OUT: FixtureTable[] = [
  ...ENGLISH_HELD_OUT,
  ...SWEDISH_HELD_OUT,
  ...MIXED_HELD_OUT,
];
/** All tables, the held-out ones included. */
export const FIXTURES: FixtureTable[] = [...ENGLISH, ...SWEDISH, ...MIXED, ...HELD_OUT];

/** The table as a reader hands it over: an empty piece is `null`, `⏎` is a line break. */
export function toTable(fixture: FixtureTable): SourceTable {
  return {
    name: fixture.name,
    columns: [...fixture.columns],
    rows: fixture.rows
      .split('\n')
      .map((line) =>
        line.split('¦').map((piece) => (piece === '' ? null : piece.replaceAll('⏎', '\n'))),
      ),
  };
}
