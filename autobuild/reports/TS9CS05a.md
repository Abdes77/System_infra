STATUS: DONE

A report export reads its records on the reporting copy through the person's own store dependencies, and its file says "Data as of {time}" only when a read got its result there. Everything it writes stays on the database itself.

## Done when

- `pnpm test packages/print packages/server/test/reports packages/server/test/print packages/server/test/csv tools/db/replica.test.ts`: exit 0, 72 files passed, 1152 tests passed. The 2 skipped files are the existing `kpi.test.ts` of `reports` and `print`, which run only with `KB2_RUN` and `KA1_RUN`.
- `pnpm test packages/permissions/test/matrix/part-10b.test.ts packages/server/test/isolation/reports.test.ts packages/server/test/isolation/reports-copy.test.ts packages/server/test/isolation/reporting-copy.test.ts`: exit 0, 4 files, 370 tests passed.
- `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation/reports-copy.test.ts`: exit 0, 4 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2522 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49)`. It took 250.9 s by the clock, over the 240 s limit of its suite `kpi:k1`; that is the known finding TS9A-F2 (146 to 254 s here before this step), no limit was changed.
- `pnpm test:replica`: exit 0 on a real standby, both files run, TS9A's last (see `Replica:`).
- `node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files match the manifest`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The first run of `--only check` failed at `db-access`, because the new replica test wrote the name of the reporting variable; it now takes the name from `reportingStandInEnv`, and the check, `test:replica` and the full verify were run after that repair.

Verify: exit 0

One full run of `pnpm verify`, 1706.0 s, green the first time.

## What was built

- `packages/server/src/reporting-as-of.ts` (new): `trackingAsOf` and `stillPreparing`, moved out of `csv.ts`. `earliest` is what the CSV export had. New: `dataAsOf` (from the runs that gave a result, null unless one ran on the copy) and `databaseOnly`.
- `packages/server/src/reports/export.ts`: the store on the reporting handle; a wrapper that notices a refusal "still being prepared" and then has the whole document built again with `found.store`, inside the same 15 seconds.
- `packages/server/src/print/build.ts`, `packages/print/src/report/sheets.ts`, `reports.dataAsOf`: the line, as the last row of "Parameters" or as the first node of a PDF's body.
- `tools/db/replica.mjs`: `TEST_FILES` and `runInOrder`. Both files always run; the exit code is the first one that is not 0.
- Tests: every tag of the brief is there, each for PDF and spreadsheet where the brief says "file".

Reused: `trackingAsOf`, `stillPreparing` (moved, not copied), `getTenantDb`, `createRecordStore` with `MemberAccess.storeDeps`, `printAccess`, `buildPrint`, `ctx.format` and `sharedColumns` for the line, `caughtUp` (moved), and in the tests `reportingStandInEnv`, `setReportingProbeForTests`, `exportWorkspace`, `readXlsx`, `readFakePdfs`, `runJobsUntilIdle`. No search for outside code: nothing generic was written.

Deviations:
- The document is built a second time only when the refusal can be the copy's. When every read ran on the database itself (no usable copy), its refusal is the last word, as today; reading everything twice would only use up the 15 seconds. After a refusal of the copy its later reads are refused at once. Recorded in docs/DECISIONS.md.
- Changed outside "Owns": `packages/print/src/report/index.ts` (exports `dataAsOfLine`, so PDF and spreadsheet share one text) and docs/HOWTO.md (the new place of `trackingAsOf`, one sentence).
- `TEST_FILE` of `tools/db/replica.mjs` became the list `TEST_FILES`; nothing else used the old name.
- `autobuild/kpi.json` was rewritten by `pnpm kpi:k1 --gate`.

Replica: 20.0 s for the whole of `pnpm test:replica` (limit 120 s), on a real hot standby: 1 test of the export, then 5 of TS9A.

Skipped: none. No live check needed an account.

Screens left out: none. This step has no screen part.

Plan changes needed:
Do not run `next`. Pause and push, wait for TS9B, merge (plan.json, notes 2 and 3), then resume.

No later brief was made wrong. For TS9CS05b: the list it adds its file to is `TEST_FILES` in `tools/db/replica.mjs`, and `tools/db/replica.test.ts` checks that TS9A's file stays the last.
