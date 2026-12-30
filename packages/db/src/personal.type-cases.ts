// Type cases of `PersonalUser` (docs/design/part-47.md section 4). `pnpm typecheck` enforces them:
// Vitest does not typecheck, and the package's tsconfig includes only `src`, so they live here and
// not in a test file. Each function is exported and never called; each `@ts-expect-error` line must
// stay an error, or typecheck fails with "Unused '@ts-expect-error' directive".
// `test/personal.test.ts` checks the cases are here.
import { ownColumns, ownRows, type PersonalTable, type PersonalUser } from './personal.ts';

/** An object literal with the two ids is no `PersonalUser`: refused. */
export function caseLiteralRows(table: PersonalTable, tenantId: string, userId: string) {
  // @ts-expect-error a PersonalUser comes from personalUser only
  return ownRows(table, { tenantId, userId });
}

/** The same for an insert: refused. */
export function caseLiteralColumns(table: PersonalTable, tenantId: string, userId: string) {
  // @ts-expect-error a PersonalUser comes from personalUser only
  return ownColumns(table, { tenantId, userId });
}

/** A table name that is only a string: refused. */
export function caseAnyTable(table: string, who: PersonalUser) {
  // @ts-expect-error the table is one of the closed map
  return ownRows(table, who);
}

/** What is accepted. */
export function caseAccepted(table: PersonalTable, who: PersonalUser) {
  return [ownRows(table, who), ownRows(table, who, 'p'), ownColumns(table, who)];
}
