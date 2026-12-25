# Review of TS9CS05c: The copy never costs an export its file

No fault found in the product code. One gap in the tests, closed.

## Found and changed

1. **`copy-cap:` did not prove its "no file with an empty table" (medium, tests).** All three cases used a page with a list and
   then a total. A total that the cap refuses ends its build by itself (`load.ts` throws any unexpected error of a report's
   total), so the cases stayed green when the export's own checks were taken out: `!onCopy.busy()` in `ofCopy`, and
   `!onDatabase.busy()` after the second build. On a page whose only read is a list, the build gives a document with an empty
   table, and those checks are all that keeps it out of the file.
   Changed `packages/server/test/reports/export-reporting.test.ts`: a page with a list only, and each `copy-cap:` case runs on both
   pages (3 more tests; the expectations of the builder's cases are unchanged). With each check removed for a trial, a "list only" case
   fails: the one in `ofCopy` (1 red), the one after the second build (1 red), the one in `lastWord` (2 red). The source was restored.

Product code, documents and frozen contract files: unchanged by this review.

## Checked, by reading unless a run is named

- **Mixed file:** each build has its own store, loader and `dataAsOf`; the result is one `BuiltPrint`, and the second build gets no `dataAsOf`.
- **Build given up:** `begin` never rejects and the reads are followed by `allSettled`. Trial: without the `stillWanted` checks in the run and
  in `tx.query`, the three `copy-given-up:` cases fail.
- **Second build:** begun only after a refusal of the copy or the end of its part; an earlier error of the copy's build is the export's.
- **No copy:** `databaseOnly()` or `not_configured` leaves the first build alone with the whole time. Trial: without `own`, the third
  `no-copy-time:` case fails.
- **Deadline:** the wait for the copy ends at it, a later document of the copy is not used, and the timers are cleared in `finally` (no test for the timers).
- **CSV export:** passes no `own` and never gives up; its only change is the wrapped `tx.query`, and `transactionDatabaseKey` knows a wrapped handle.
- **Moved helpers, threat model row, DECISIONS lines:** `onStandby` and `standbyUrl` moved unchanged; the row and the lines say what the code does.

## Noted, not changed

- A tenant is kept off the copy from the moment a read is given up, which is at the end of an export (as the brief says). Exports of one tenant
  that run at the same time in one process can therefore each hold a read of a hung copy. With the cap enforced they may then fail with
  `TenantBusyError`, which is tried again. Not reproduced.
- A list on the copy that fails for a reason other than "still being prepared" or the cap still gives an empty table. The brief puts this out of scope.

## Runs after the change

- The four test paths of "Done when": 24 files passed, 1 skipped (the replica file); 275 tests passed, 1 skipped; 87 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- `pnpm test:replica`: passed, 30 s.
- Full `pnpm verify`: not run by this review (`autobuild/steps/TS9C-common.md`, "Reviewers"); the builder reports exit 0.
