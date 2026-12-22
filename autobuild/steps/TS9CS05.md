# TS9CS05 · Exports from the reporting copy and from stored totals

## Outcome

A report export reads through the reporting copy when one is usable, answers its totals from stored totals when the tenant has them, and says up to when its data
reaches. Everything it writes (output row, file, notification) is written on the database itself. With no usable copy it reads the database itself and still succeeds.

## Read

- autobuild/steps/TS9C-common.md (section 2, items 2 to 5, are the rules of this step)
- packages/server/src/reports/export.ts (whole), packages/server/src/print/access.ts, packages/server/src/notifications/recipient.ts
- packages/server/src/context.ts: `accessFor`, `MemberAccess.storeDeps`
- packages/server/src/procedures/csv.ts: `trackingAsOf` and `exportCsv` (the pattern), packages/server/test/csv/csv-reporting.test.ts (stand-in, probe, how it sees which pool ran a read)
- packages/server/src/print/build.ts from `// ---------- reports ----------` on, and `BuildPrintInput`; packages/print/src/report/sheets.ts (`buildReportSheets`)
- packages/records/src/store/rollup/store-totals.ts (where `computedAt` is set); `readWithFallback` in packages/db/src/tenant-db.ts (a read may run twice)
- docs/contracts/permissions.md §5.2 and records.md §6.7: only the sentences on `computedAt` and its age (grep `120`); docs/HOWTO.md "How to change a frozen contract"
- tools/db/replica.mjs (`TEST_FILE`, `testReplica`), packages/db/test/reporting.replica.test.ts (`caughtUp`)
- packages/server/test/reports/{export,xlsx,notify}.test.ts and support.ts

## Owns

- packages/server/src/reports/export.ts, packages/server/src/print/build.ts, packages/print/src/report/sheets.ts, `reports.dataAsOf` in packages/server/src/print/locales/en.json
- `trackingAsOf` moved out of csv.ts into a small file both use (packages/server/src/reporting-as-of.ts); csv.ts only for that import
- packages/records/src/store/rollup/store-totals.ts: the one line of `computedAt`
- packages/server/test/reports/export-reporting.test.ts (new), packages/print/test/report/sheets.test.ts and packages/records/test/rollup/store-answer.test.ts (added cases)
- packages/records/test/rollup/store.replica.test.ts (new) and the list of files `pnpm test:replica` runs, in tools/db/replica.mjs (with its line in tools/db/replica.test.ts if that names the file)
- docs/contracts/permissions.md §5.2 and docs/contracts/records.md §6.7 (the sentence below), tools/contract-frozen.json (by `pnpm contract:record`), their record lines in docs/DECISIONS.md

## Do not change

- packages/server/src/jobs/reports-export.ts, `recipientAccess`, `printAccess`, every other job; the existing expectations of the report tests; any other clause of docs/contracts

## Interfaces

- **The store.** After `printAccess` (unchanged, on the database itself) `exportReport` builds a second store: `createRecordStore({ ...found.access.storeDeps, db: <tracked reporting handle>, ...(features.includes('totals.rollups') ? { rollups: true } : {}) })`, the handle being
  `trackingAsOf(getTenantDb(tenantId, undefined, { copy: 'reporting' }))`. Exactly the person's schema, policy and actor; never a policy of its own. `buildPrint` gets this store and, as today, the database itself as `db` (images, the logo). The handle of `readOutput` and of every write stays the job's.
- **`trackingAsOf`** also gives, for the export, whether a read ran on the copy and the earliest `asOf`, both taken only when `db.read` resolves and from the run that gave the result: `readWithFallback` calls the function again on the database itself after a recovery conflict or a lost connection, and that first run must not count. What the CSV export gets from it stays as it is.
- **"Data as of".** `BuildPrintInput` gains an optional function that is asked once, after everything is loaded, for the instant or null. For a spreadsheet `buildReportSheets` takes the instant and adds `[<reports:dataAsOf label>, <date and time as text>]` as the last row of the sheet "Parameters", making that sheet, first in the workbook, when the page has no `report.params`. No data sheet may be lost by it or counted as left out: a page without `report.params` whose sheets already fill `PRINT_LIMITS.xlsxSheets` gets the line as the last row of its first sheet instead. In a PDF it is one `keyValues` node, the first node of the body.
  The time is formatted in the row's language and time zone. Label: "Data as of".
- **`computedAt` on the copy.** In a transaction with `tx.asOf`, `computedAt` is the earlier of what it is today and `tx.asOf`: a copy three minutes behind cannot know that nothing happened since. Without `tx.asOf` nothing changes.
- **The contracts.** TS9B's clauses promise an age of at most 120 seconds. A usable copy may be up to `REPORTING_MAX_LAG_SECONDS` (300) behind, so add beside that promise in both files: "Read on the reporting copy (tenancy.md §4.1), the age counts from the copy's `asOf`, and `computedAt` is never later than it." Clause, reason and review (`autobuild/reports/TS9CS05.review.md`) in one record line per file.
- The 15 seconds of an export, the limits and the error codes stay.

## Tests: `export-reporting.test.ts`, names with these tags, for PDF and spreadsheet where it says "file"

- `copy-equal:` with the stand-in the file has the same figures, rows and notices as without it, and one line more, "Data as of"; every record read ran on the stand-in's connection, no write did
- `copy-none:` without a reporting variable the file is exactly today's: no line, no additional sheet
- `copy-unusable:` the probe says lag, then error: the export succeeds, the file equals the one without a copy, no line
- `copy-rerun:` every read on the stand-in fails with SQLSTATE 40001 "conflict with recovery" and runs again on the database itself: no line; when only one of several does: the line, with the earliest `asOf` of the reads that stayed on the copy or ran on the database
- `copy-time:` the line is the earliest `asOf` of the reads; a time zone and a language other than the default
- `copy-writes:` through the real job: output row `done`, `file_objects` row and notification are on the database itself
- `copy-hidden:` a person with a hidden measure and a read condition gets the file they get without the copy; `copy-roles:` roles changed after asking: the roles at run time
- `stored-export:` (this is the API-level proof of Q32.56) through the API request `reports.export`, the job and the downloaded file, with the stand-in, `totals.rollups` and a live, synced rollup: a table with two groupings has the figures of the file made with the feature off, and says "Figures as of" and "Data as of"; without the feature no "Figures as of"
- in store-answer.test.ts `computed-at-copy:` nothing pending and `tx.asOf` three minutes ago: `computedAt` is `tx.asOf`; on a normal handle it is as before
- in sheets.test.ts `data-as-of:` with and without `report.params`; 20 data sheets without `report.params`: all 20 there, `leftOut` as without the line, the line in the first
- in store.replica.test.ts `replica-two-keys:` on the real standby of `pnpm test:replica`: `totals` with `rollups: true` and two keys on `{ copy: 'reporting' }`, after the standby caught up, ran in recovery, carries `computedAt` not after `asOf`, and equals the live answer. The stand-in is the writable database itself, so only this shows that TS9B's guards (the horizon, the epoch, `now()`) and statements work on a standby

## Done when

- `pnpm test packages/print packages/server/test/reports packages/server/test/print packages/server/test/csv packages/records/test/rollup` passes
- `pnpm test packages/permissions/test/matrix/part-10b.test.ts packages/server/test/isolation/reports.test.ts` passes unchanged
- `pnpm test:replica` passes, and still runs TS9A's file. If the sandbox refuses the standby (exit code 3): the line `TS9CS05: the local standby could not run in this sandbox` with the output in docs/DECISIONS.md, and it is reported as not run, never as passed
- `node tools/checks/frozen.mjs` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, `Frozen files:`, `Replica:`

## Out of scope

- Print templates, e-mails, lists on screen: they keep reading the database itself. A screen.

## For the reviewer

Follow every read of an export from `exportReport` to a handle: record data only through the person's store on the reporting handle. Check that `buildPrint` gets the effective policy (`MemberAccess.policy`), that `storeDeps` holds the same, and that nothing is written through a reporting handle. Read both contract sentences against the code, and name docs/contracts/permissions.md and docs/contracts/records.md by full path in your report.
