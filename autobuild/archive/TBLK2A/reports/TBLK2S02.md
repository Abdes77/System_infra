STATUS: DONE

# TBLK2S02 · Filter, sort, cursor

Second attempt: the gate refused the first because the orchestrator had committed edits to the briefs of S03 to S06 after this step was issued, and they were counted as this step's; the code is the same as in the first attempt.

## Done when

The commands of 1 to 6 were run again in this attempt, on the code as it is.

1. **query.test.ts, refusals**: `pnpm test packages/server/test/module-views/query.test.ts`: `Test Files 1 passed (1)`, `Tests 44 passed (44)`.
   - Hidden, unknown and unmarked columns, the system names, `__proto__`, `constructor` and an empty name are compared as whole answers (the API error and the error itself, as text) in 24 forms of a filter and 5 of a sort: one text for all. The forms include `and`, `or`, `not`, `in`, `hasAny`, `hasAll`, `empty`, a field on the right, and filters that are also too deep (12 and 5,000 levels), too long, of a wrong shape, version, operator or type.
   - `filter_too_complex`, `invalid_sort`, `invalid_cursor` and the kept codes of `parseExpr` and the check.
   - System names the view has as columns: `createdAt` of the same type as a record's, `version` of another.
2. **500 random filters** on random rows, in memory (`rowFilter`) and on PostgreSQL (`select … from (values …)`), nulls and empty text among them: the same rows. The test also asks that over 150 of them keep some rows and not all. In the same file.
3. **200 random lists**, paged to the end: every row once and in the order of the unpaged statement, both directions, nulls, equal values, ids that are no UUID. Where no value is null, the statement with `notNull` keeps the same rows as the long form on every page. In the same file.
4. **A hidden default sort**: `'id'` gives an empty sort, the same query as a view without a default sort, and a decoded cursor `{ v, q, k: [], id }`; `'refuse'` gives the same bytes as a sort by an unknown column. In the same file.
5. **cursor.test.ts**: fingerprints, cursors and `afterSql` texts of today's calls against fixed values, taken from the code before it was changed. 18 tests, part of the next command.
6. `pnpm test packages/records/test/store packages/records/test/contract packages/records/test/expr`: `Test Files 24 passed (24)`, `Tests 1758 passed (1758)`. `pnpm check:imports`: `imports ok: 9106 files, 50582 imports`.
   - The third command of the brief, `pnpm test packages/records/test/expr packages/records/test/list-one-read.test.ts packages/records/test/index-plan.test.ts`: `Test Files 6 passed (6)`, `Tests 533 passed (533)`.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm verify` was not run, as the brief says.
7. In the first attempt only: all of `packages/api-contract` and `packages/server/test/module-views` with `list-one-read`, `index-plan` and `named-actions` of records (`Test Files 20 passed (20)`, `Tests 681 passed (681)`). After it only the seed in `query.test.ts` was changed, from an environment variable to a constant.

In the first attempt five faults were put into the code by hand (row comparison for mixed directions, no branch for null, system names not renamed, hidden columns not refused, cursor not compared with its own writing). Each made these tests fail; they are taken out again.

The seed is the constant `SEED` (6021). It is in the name of the test group and in the message of a failing case, and it is written with `console.log`, which the repository's reporter shows for a failing file and not for a passing one.

## What was built

- `packages/server/src/module-views/query.ts` (`readQuery`, `makeCursor`, `viewId`), `pseudo-type.ts` (`pseudoType`, `rowFilter`), `index.ts`.
- `@erp/records/query` (`packages/records/src/query.ts`); in `cursor.ts` the params of `queryFingerprint`, the id check of `decodeCursor`, `Atom.notNull` and the id's order of `afterSql`.

## For the next steps

- **All makers**: a view whose ids are no UUIDs passes `id: viewId` to `readQuery`, or its own cursors are refused.
- **S03, S04**: `makeCursor` takes the stored values by the type of the column, a time with six decimals. A time read in milliseconds (`listView`) needs three zeros added; it throws otherwise. A choice is carried as its value, so its place is worked out again on the next page.
- **S03**: `afterSql` with a null for a `notNull` column is `invalid_cursor`. Nothing here proves an `Index Cond`; S03's `explain` test does.
- **S04, S05**: `readQuery` reads only cursors whose keys are the sort columns. A list with its own `order(row)`, or a view that carries the store's cursor, calls `readQuery` without `cursor` and reads it with `decodeCursor(cursor, query.q, keys, { id })` and its own check of the keys, or adds an option to `readQuery`.
- **S04**: filter with `rowFilter(query.type, query.filter, scope)`, not with `evaluator` itself: `evaluator` takes a column named `createdAt` or `version` for the value of a record.

## Deviations:

- `@erp/records/query` also exports `fits` and the types `Atom`, `CursorPosition`, `IdOrder`: the keys of a cursor are checked with `fits`.
- `readQuery` has a further option `id`, because `decodeCursor` needs the view's check of its ids.
- `packages/api-contract/src/index.ts` (outside "Owns") now exports `VIEW_SORT_MAX`, `ViewQueryInput` and `ViewSort`, which S01 had written but not exported.
- A `notNull` column has no branch for null in the long form either; the brief says both "no branch" and "as today". No call of today sets it.
- A text with a NUL or half a surrogate pair in a filter is `invalid_shape`; a list of records lets it reach PostgreSQL.
- A cursor changed into another place of the same question, with values of the right types, is accepted: it is not sealed, as the brief says.

Searched and used (rule 14): nothing here is a generic format or protocol, so no search was made; the cursor and the expression code of `@erp/records` are reused.

Skipped: none.
