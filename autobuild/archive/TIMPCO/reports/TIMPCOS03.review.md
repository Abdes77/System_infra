# TIMPCOS03: review

No fault found in the product code: `owner.ts`, `write.ts` and `index.ts` are unchanged by this review. Two gaps in the tests, both closed in `packages/records/test/owner/write.test.ts`.

## Found and changed

1. **Minor, missing test: the stored `updated_by`.** With `updated_by = coalesce(r.updated_by, $1)` in `owner.ts`, so that the previous updater stays, all 1,471 tests of the track passed: everywhere the stored updater was looked at, the giver was already the last updater. "checks the rules on the row as it will be: new owner, new values and the giver as updater" now also asserts the answer's `updatedBy` and the stored column, after a colleague's save.
2. **Minor, missing test: the clock of `deps`.** With `deps.now` ignored, all tests passed too, although an `update` condition may read `now`, so the clock takes part in the permission. New test "reads `now` in the update rule from the clock of the deps, as the store does" (both storage settings).

Each change was run against its mutant (2 tests fail, one on each storage setting), and `owner.ts` was restored after each (`cmp`: identical).

## Checked

- `owner.ts` against the brief's points 1 to 7, and against `update`, `locked`, `withCommand`, `computedSets`, `linkSets`, `afterSave` and `createRecordStore`: order of refusals, guard on the locked row, null users, version before values and rules, currency mix of a hidden field, what a repeat and a conflict show, totals forgotten.
- The diff of `write.ts` is six times the word `export`; `index.ts` has one line more; no other product file changed; the TIMPCOS02 tests are untouched.
- The two deviations in the builder's report (context and the one `jsonb_strip_nulls` statement repeated) are right: their sources are frozen or not owned here.
- Every `Mutant W1:` to `W16:` line names a test that exists. I did not run those 16 again. Two mutants of my own were caught by the tests as they were: a history row without its changes, and a conflict that shows hidden fields.

## Commands

- The four test files of the track in the old layout (`RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1`): 1,473 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `pnpm verify`, once, after the last change: exit 0 in 1,366.9 s; Test Files 1406 passed, 26 skipped; Tests 52213 passed, 46 skipped. It includes `packages/records` and `packages/permissions`, which were not run separately. Copy refreshed: `.tmp/timpco-verify-TIMPCOS03.json`.

Frozen contract files changed: none. Copied files: none.
