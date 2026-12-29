No changes needed.

This was a permission and isolation review. No file was changed but this report, and the step changed no frozen contract file.

## Checked by reading

- **Every read of an export, from `exportReport` to a handle.** The output row, the access (`printAccess`) and the images' file rows and bytes use the job's handle. Record data is read only through the store given to `buildPrint`: lists, totals, `get`, `labels`, the formulas (`evalOnRecords`) and the row behind a field image. That store is on the reporting handle, or is `found.store` after a refusal. People's names come from `listPeople`, as before.
- **Same policy.** The copy's store is `{ ...found.access.storeDeps, db: copy.db }`. `storeDeps.policy` and `access.policy`, which `buildPrint` and its loader read, are the same object from `accessFor` (the effective policy). `recipientAccess` asks for no shared totals, and a store on a reporting handle uses neither the totals memory nor the kept readiness, so no figure can come from the copy without a counted read.
- **Nothing written through a reporting handle.** `exportReport` writes nothing. The job's claim, commit, failure and notification use `ctx.db` and `ctx.commit`.
- **No file with rows of the copy and without the line.** `dataAsOf` is asked after `loadPrintCtx`, when all store reads have ended. On a reporting handle `tx.asOf` is always set, so an answered read on the copy always gives an instant. The other file without the line is the second build, which has only `found.store`.
- **Refusals "still being prepared".** They are noticed at the store, so the loader's own `catch` blocks (`get`, `labels`, formulas) cannot hide one. A build that throws after such a refusal is repeated too; the deadline is shared. If the refusal came from the database itself but another read ran on the copy, the document is also built again, which gives the file of the database itself.
- **`trackingAsOf`.** `earliest` gives the CSV export what it had. The new members are set only when `db.read` resolves, from the last run.
- **Sheets and PDF.** The rule for 20 sheets, "Figures" counted as one sheet, the cut with `report.params`, and a first sheet of one column (the writer accepts a longer row). `buildTree` always gives a plain `stack`, so `withFirst` loses nothing.
- **Tests.** Every tag of the brief is there and asserts what it says. The seams wrap the real store and the real `commitChange`; they do not replace them. No existing expectation was changed; `caughtUp` was moved as it was.
- **Scope.** The two changes outside "Owns" (the export of `dataAsOfLine`, one sentence in docs/HOWTO.md) are needed and are in the step report.

## Run by this review

- `pnpm test packages/print packages/server/test/reports packages/server/test/print packages/server/test/csv tools/db/replica.test.ts`: 72 files passed, 2 skipped (the existing KPI files); 1152 tests passed, 2 skipped.
- `pnpm test` of the four permission and isolation files of the brief: 4 files, 370 tests passed.
- `reports-copy.test.ts` with `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1`: 4 tests passed.
- `node tools/checks/frozen.mjs`: 53 frozen files match the manifest.

Not run, because no file was changed (TS9C-common.md, "Reviewers"): `pnpm verify`, `kpi:k1`, `test:replica`, and typecheck, lint and check. For those only the builder's report was read.

## Noted, not changed

- Trivial: when `pnpm test:replica` is interrupted by a signal during its first file, `runInOrder` throws before the second, so the exit code is 1 and no longer the signal's (130 for SIGINT). It still fails and still stops the standby. Found by reading, not tried.
- docs/ARCHITECTURE.md, "Reporting copy (track TS9A)", still says that report exports use the request's store and that `pnpm test:replica` runs one file. TS9CS12 owns that document and has the export's store in its brief; these two sentences should be corrected there.
