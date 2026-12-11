# Independent review: T12C CI repair (commit 575dc639), `in` as one array test

This is the independent review that docs/REQUIREMENTS.md section 12 requires, because
`compileExpr` (`packages/records/src/sql/compile.ts`) builds every record filter and every
read and write permission condition. The reviewer did not see the work being done.

Verdict: the change is correct. A field `in` constants gives exactly the same truth value as
the old `or` of `((field = $n::t) is true)`, alone and under `not`, for every field type `in`
applies to, on both storage settings. It binds the same parameters in the same order. No
condition allows a row it refused before or refuses a row it allowed. No defect was found and
no production code changed. One test gap was closed (below).

## Findings

1. **Test gap (low): the new form was only proven on one text field.** The commit's
   `via-bound-plan.test.ts` checks the meaning with a single `text` field on 4 rows, and
   `expr-cases.json` has fewer than 100 entries per `in`. So the `(select array[...])::t[]` form
   was never run for `numeric`, `date`, `timestamptz` or `uuid`, nor for system fields. Nothing
   compared `not (... in ...)` with the old form, which is the three-valued-logic risk. Fixed
   with a test: `packages/records/test/expr/in-array.test.ts` (38 tests).
   - It covers every field type whose operators include `in` (it asserts this against
     `FIELD_TYPES`): text, email, phone, url, choice, number, date, dateTime, reference, user,
     orgUnit (added to the sample types), and the system fields id, ownerId, createdBy,
     updatedBy, createdAt, updatedAt and version.
   - It runs on json storage (`tenant.records_v2`, and `tenant.records` under
     `RECORDS_TEST_LAYOUT=legacy`) and on table storage (typed columns, plus `r.extra`
     for orgUnit).
   - The list shapes are: two entries; duplicates with a null entry; none equal; text
     differing only in case or spaces (`'acme gmbh'`, `' Acme GmbH'`, `''`); 99 constants plus
     a null; exactly `SHARED_LIST_MIN`; beyond it with duplicates; beyond it with none equal;
     a field entry beside 3 or 100 constants; one constant among nulls.
   - The rows cover a null field value (records `empty` and `odd`) and numeric values
     `42.5`, `-7` and `0.1`.
   - For each shape, and for `not` of it, it checks four things:
     - the SQL rows equal the rows of the old form, written as an `or` of `eq` nodes;
     - they equal the browser `evaluate`;
     - the parameter arrays are identical (§4.7);
     - the subquery form appears exactly from 100 constants.
   - Mutation check: with `is true` removed from the array term, 28 cases fail (for example
     `not in` loses the row whose field is null). So the test does detect a three-valued-logic
     regression.

## Answers to the questions asked, with evidence

- **Truth value.** Old: every term is `(x = $n) is true`, which is never null, so the `or` is
  true exactly when one entry is equal, and false otherwise. New:
  `((x = any(array[...])) is true)`. `= any` is true when one comparison is true, and null or
  false otherwise. The `is true` maps null to false, so the result is the same, and is never
  null either. Field entries keep their own `equalSql`, which is also wrapped in `is true`.
- **Null entries.** They are dropped before the branch (`isNull`), as before. An unfit or
  missing variable binds to `null` in `check.ts` and is dropped the same way, so the array
  never holds a null.
- **Null field value.** `null = any(...)` is null, and `is true` makes it false, as the old
  terms did.
- **Empty list.** With no non-null entry the result is `'false'` before the new code runs, as
  before. The array branch needs at least 2 constants, so the array is never empty.
- **Duplicates.** They make no difference to `= any`.
- **`not`.** The operand of `not` stays a definite boolean, so `not` cannot turn unknown into
  true. This is proven by the `(not)` cases and the mutation above.
- **Casts.**
  - Every element is still `$n::t` with the same `t = CAST[cls]`. Bind-time parsing is the
    same: same input functions, same session time zone for `timestamptz`, and the same
    `numeric` input with no typmod. A value that would fail to parse failed before too.
  - Values are checked by `fits()` first: a uuid must be lowercase canonical, a date a real
    date, a dateTime in the stored ISO form, a number finite.
  - The planner resolves `x = ANY(t[])` with the same operator lookup as `x = t`
    (`make_scalar_array_op`, on the element type). Every column or field SQL type equals the
    element type: `->>` gives text, `::numeric`, `::date`, `::timestamptz` and `::uuid` on
    json; on typed tables the column has the field's kind; `version` is cast to `::numeric`.
    So the operators are the same (`texteq`, `numeric_eq`, `date_eq`, `timestamptz_eq`,
    `uuid_eq`).
  - Text equality is case- and space-sensitive in both forms, with the same default
    collation, proven by the case and space entries above. `numeric` equality ignores scale in
    both forms. The extra `::t[]` on the subquery form changes nothing, because the array is
    already of type `t[]`.
- **Types not affected.** Boolean, money, longText and the multiChoice types have no `in`
  (`FIELD_TYPES`, `contract.ts`). Money is also excluded explicitly, and its old form is kept.
  An `in` whose left side is a constant keeps the old form, and so does one with a single
  constant.
- **Parameters (records.md §4.7, frozen).** `Bound` has only the kinds `field`, which binds no
  parameter, and `const`. So the constants pushed in entry order produce the same sequence as
  before; the field entries in between bound nothing. The new test asserts the parameter
  arrays are equal in every case. `via-bound-plan.test.ts` asserts 1 + `ACCESS_PARAMS_MAX`
  parameters at the bound, and `withinBound` still counts parameters, so the 20,001
  refusal is unchanged (`via-read.test.ts` passes).
- **Where the SQL is embedded.** Compiled conditions are only placed in `WHERE` clauses: list,
  totals, get, `holdsOn` for writes, and link-rule branches. None goes into a context that
  forbids a subquery: no index predicate, `CHECK`, `ON CONFLICT` target or policy DDL. No code
  renumbers or parses `$n` in the SQL text.
- **Allow or refuse change.** None found. All permission and contract suites below pass.

## Changes

- Added `packages/records/test/expr/in-array.test.ts`. It is test-only; no production code,
  contract file, frozen test or verify command changed. No frozen contract file was changed by
  commit 575dc639 or by this review.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Commands and results

- `pnpm vitest run packages/records/test/expr/in-array.test.ts`: 38 passed.
- Mutation, with `is true` removed from the array term, then restored: 28 failed, as
  expected.
- `ERP_CONTRACT=1 pnpm vitest run` on packages/records/test/contract,
  packages/permissions/test/contract, packages/permissions/test/matrix, preview-matrix,
  workflow-principal-matrix, harden-scopes, vars, packages/records/test/via,
  packages/records/test/expr, read-enforcement, write-enforcement and org-unit-field:
  36 files, 8118 passed, 1 skipped.
- `SAMPLE_FORCE_INDEXED=1 ERP_CONTRACT=1 pnpm vitest run packages/records/test/contract packages/records/test/expr`
  (the indexed contract run): 9 files, 1055 passed.
- `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm vitest run packages/records/test/expr packages/records/test/contract/expr-sql.test.ts packages/records/test/via`:
  10 files, 474 passed.
- `pnpm verify`: exit 0. typecheck, lint and check passed; tests: 782 files passed, 15
  skipped, 30711 tests passed, 25 skipped. `tools/contract-pending.json` is `[]`, so
  `pnpm test` inside verify is the full `pnpm test:contract` run.
