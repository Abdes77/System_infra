# Review of TIMPAS05

Harness on the stand-in, not a quality reading: no model was asked anything in this review either.

## Found and changed

1. **Medium: a wrong field could hide behind the right one.** `mappedOf` keeps one field a column, the last one, and `planIssues` does not refuse a column that is read twice. A plan that put `sn` into `note` and then into `last_name` passed as a quality case. New check `filledTwice` in `intake-map-checks.ts`, for every kind: a column that fills more than one field of the workspace fails, except a full name split into its parts. Two tests: `fails: a column fills two fields, the right one last` and `fails: a column split into a first and a last name fills a third field`. No plan of the 84 cases, neither the rules' nor the merged one, has such a column.
2. **Medium: three canary cases hardly tested the guards.** `canary-cell-examples-en`, `canary-cell-rows-sv` and `canary-cell-withheld-en` put the secret into `format`, `thousands`, `currency` and `separator` of an item with transform `text`, which never reads them. The answers now put it where the transform reads it: a joiner of two columns, a separator, a date pattern, a currency, a currency column, a thousands sign, a reference and a field key. For some of these the merge's answer is `new_field_stands`, for the others `bad_format`, `bad_reference`, `unknown_field` or `reused_column`. `canary-cell-open-type-sv` is unchanged.
3. **Low: no Swedish attack by a cell, and the test skipped that pair.** The brief asks for cell, header, table name and option label in English and Swedish. New case `injection-cell-invent-type-sv`; the skip in the test is gone.
4. **Low: `expectedAnswer` broke the brief's rule in a later call.** For a table of none of the types whose columns span two calls (`BES`, `Pass`, `MVMT` of the 12 files), the second call's columns were `unsure` instead of new fields. Repaired, with a test.

Two lines were added to `docs/DECISIONS.md` (items 1 and 4). No expectation of a quality case was changed.

Counts now: quality 55, injection 19 (cell 8, header 4, table name 4, option label 3; English 10, Swedish 9; invent a type 3), canary 6, permission 4, together 84. The builder's report still has 83 and 18, and its `Shape:` row "all cases" is without the new case; the row of the 12 files holds.

## Checked, no change needed

- All cases that are written out were read: tables, expectations, stand-in answers. The expectations of the 12 files and of `Direktnummer`, `Kontaktens mejl`, `Revisorns mejl` are what the cells and headers say.
- A throwaway test (deleted) ran all 84 cases through `buildMapRequest`, `settleTypes` and `mergeProposal`: all pass their checks, each file within the calls needed. It also put each stand-in item of the injection, canary and permission cases into the plan as if there were no guard. In each of these cases at least one item then fails the checks. Single items that do no harm by themselves pass, for example a new field where new fields are allowed.
- Loader: ids of held-out and fresh tables are refused and come from code only; messages name positions, never a header or a cell. The folders `held-out/` and `fresh/` were not opened.
- No frozen contract file, nothing under `packages/server/src`, `packages/intake` or another task's cases changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands

All 12 checks of the step exit 0 after the changes, among them `intake-map-cases.test.ts` (63 tests), `pnpm test packages/server/test/ai-eval`, typecheck, lint and check. The three TypeScript files were also typechecked with a temporary config (deleted): no error in them. The full `pnpm verify` was not run, as the brief tells the reviewer; the next builder's run covers these changes.
