# TS9CS05a · Report exports read the reporting copy

## Outcome

A report export (PDF and spreadsheet) reads its records on the tenant's reporting copy when one is configured and usable, and its file says "Data as of {time}".
Everything it writes (output row, file, audit, notification) is written on the database itself. Without a usable copy it reads the database itself and gives today's file.
TS9A is in this branch, TS9B is not: nothing here needs stored totals, and no file TS9B edits is touched.

## Read

- autobuild/steps/TS9C-common.md, sections 1 and 3, and section 2 items 3 and 9
- packages/server/src/reports/export.ts (whole), packages/server/src/print/access.ts; `accessFor` and `MemberAccess.storeDeps` in packages/server/src/context.ts lines 205 to 300 (`storeDeps` holds the very policy `buildPrint` reads: the effective one; read only)
- packages/server/src/procedures/csv.ts lines 185 to 330: `trackingAsOf`, `stillPreparing`, `exportCsv` (`fromCopy`, `fromDatabase`): the pattern. `sed -n '/^## Make a heavy read use the reporting copy/,/^## /p' docs/HOWTO.md`
- packages/server/src/print/build.ts from `// ---------- reports ----------` on, and `BuildPrintInput`; packages/print/src/report/sheets.ts (`buildReportSheets`); packages/server/src/print/load.ts lines 455 to 471 (`whyEmpty`) and 590 to 650
- `inTenantTransaction` and `rerunCause` in packages/db/src/tenant-db.ts (a read of the copy may run its function twice)
- tests to copy from: packages/server/test/csv/csv-reporting.test.ts (stand-in, probe), csv-reporting-store.test.ts (a seam on `createRecordStore`), packages/server/test/reports/{export,xlsx,notify}.test.ts and support.ts, packages/server/test/isolation/reporting-copy.test.ts lines 1 to 90 and case 6, reports.test.ts case 3
- tools/db/replica.mjs (`TEST_FILE`, `testReplica`), packages/db/test/reporting.replica.test.ts (`caughtUp`, and its last case, which promotes the standby)

## Owns

- packages/server/src/reports/export.ts, packages/server/src/print/build.ts, packages/print/src/report/sheets.ts, `reports.dataAsOf` in packages/server/src/print/locales/en.json
- packages/server/src/reporting-as-of.ts (new: `trackingAsOf` and `stillPreparing`, moved out of csv.ts); csv.ts only for that move
- packages/server/test/reports/export-reporting.test.ts, export.replica.test.ts (new), as-person.test.ts (the new file joins its list `EXPORT_PATH`), packages/print/test/report/sheets.test.ts (added cases)
- packages/server/test/isolation/reports-copy.test.ts (new)
- tools/db/replica.mjs (which files it runs, in what order), tools/db/replica.test.ts (an added case), packages/db/test/replica-support.ts (new: `caughtUp`, moved) and the import in reporting.replica.test.ts

## Do not change

- packages/db/src, packages/records, packages/server/src/context.ts, `recipientAccess`, `printAccess`, packages/server/src/jobs, any existing expectation, docs/contracts, tools/accept

## Interfaces

- **The store.** After `printAccess` (unchanged, on the database itself) `exportReport` builds `createRecordStore({ ...found.access.storeDeps, db: copy.db })` with `copy = trackingAsOf(getTenantDb(tenantId, undefined, { copy: 'reporting' }))`. Never a policy or actor of its own. `buildPrint` gets this store, `access` as today, and the database itself as `db` (images, the logo). `readOutput` and every write keep the job's handle.
- **`trackingAsOf`** keeps `{ ...db }` (the member `copy` must stay) and what the CSV export gets from it. It also gives, for this export, whether a read ran with `source: 'reporting'` and the earliest `asOf`, both taken only when `db.read` resolves, from the run that gave the result: a run cancelled on the copy and repeated on the database itself must not count.
- **A copy that is still preparing.** The copy may refuse with `FieldNotReadyError` or `FILTER_INDEX_FILLING` when the database itself is ready, and `whyEmpty` turns both into an empty block. So the export notices such a refusal of the copy's store (a wrapper of the store that remembers it and throws on is enough) and then builds the whole document once more with `found.store`, inside the same 15 seconds: the file is the one of the database itself. Any other refusal stays as today.
- **"Data as of".** `BuildPrintInput` gains an optional function, asked once after everything is loaded, for the instant or null. Null, the file is exactly today's; that is so unless a read ran on the copy. Spreadsheet: `buildReportSheets` takes the instant and adds `[label, date and time as text]` as the last row of the sheet "Parameters", making that sheet, first in the workbook, when the page has no `report.params`.
  No data sheet may be lost by it or counted as left out: when a page without `report.params` already fills `PRINT_LIMITS.xlsxSheets`, the row is the last one of its first sheet. PDF: one `keyValues` node, the first node of the body. Label `reports.dataAsOf`: "Data as of"; the time in the row's language and time zone, by `ctx.format`.
- **`pnpm test:replica`** runs export.replica.test.ts and TS9A's file, one after the other in two vitest runs, **TS9A's last**: its last case promotes the standby, and vitest would run both files at the same time. It fails when either fails; options given are passed to both.

## Tests, names with these tags; `export-reporting.test.ts` unless named otherwise; "file" means PDF and spreadsheet

- `copy-equal:` with the stand-in the file has the figures, rows and notices of the one without it and one line more; every record read ran on the stand-in's `application_name`, no write did
- `copy-none:` no reporting variable: exactly today's file, no line, no additional sheet; `copy-unusable:` the probe says lag, then error: the same, and the export succeeds
- `copy-rerun:` every read on the copy fails with SQLSTATE 40001 "canceling statement due to conflict with recovery" and runs again: no line; only the first read fails so: the line, with the earliest `asOf` of the runs that gave a result
- `copy-preparing:` the copy's store refuses with each of the two errors: the file of the database itself, no line, no notice
- `copy-time:` a language and a time zone other than the default, and an `asOf` of the probe that changes between reads: the earliest
- `copy-writes:` through the real job: output `done`, `file_objects` row and notification are on the database itself; `copy-roles:` roles changed after asking: the roles at run time
- `copy-hidden:` a person with a hidden measure, a read condition, and a computed measure over a hidden field: the same empty columns and rows as without the copy
- in sheets.test.ts `data-as-of:` with and without `report.params`; 20 data sheets without it: all 20 there, `leftOut` unchanged, the line in the first
- in reports-copy.test.ts, form and stand-in as reporting-copy.test.ts: `TS9C case 1:` the jobs `reports.export.pdf` and `.xlsx` of A through the stand-in with B holding the same type ids, pages and roles: A's file equals the one made without a copy but for the line and holds nothing of B; B's output id makes nothing. `TS9C case 3:` a person whose role is taken away after asking gets the file with the roles at run time, one who left the workspace gets none, both through the copy
- in export.replica.test.ts `replica-export:` on the real standby, once caught up: a spreadsheet of a small workspace read in recovery (`tx.source`), equal to the one of the database itself but for the line

## Done when

- `pnpm test packages/print packages/server/test/reports packages/server/test/print packages/server/test/csv tools/db/replica.test.ts` passes
- `pnpm test packages/permissions/test/matrix/part-10b.test.ts packages/server/test/isolation/reports.test.ts packages/server/test/isolation/reports-copy.test.ts packages/server/test/isolation/reporting-copy.test.ts` passes, the last also with `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation/reports-copy.test.ts`; `pnpm kpi:k1 --gate` exits 0
- `pnpm test:replica` passes under its suite's 120 s. If the sandbox refuses the standby (exit code 3): the line `TS9CS05a: the local standby could not run in this sandbox` with the output in docs/DECISIONS.md, and it is reported as not run
- `node tools/checks/frozen.mjs` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, `Replica:` (its time) and, under `Plan changes needed:`, this text, word for word and on one line (the gate looks for it): "Do not run `next`. Pause and push, wait for TS9B, merge (plan.json, notes 2 and 3), then resume." Below it name a later brief your work made wrong, if any

## Out of scope

- Stored totals, "Figures as of", contracts (TS9CS05b). Print templates, e-mails and everything on screen keep reading the database itself.

## For the reviewer

This is a permission and isolation review. Follow every read of an export from `exportReport` to a handle: record data only through the person's store on the reporting handle, or after a refusal through `found.store`; nothing written through a reporting handle. Check that `buildPrint` and the store have the same policy, and that no path gives a file without "Data as of" whose rows came from the copy.
