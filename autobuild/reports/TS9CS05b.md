STATUS: DONE

For a tenant with `totals.rollups` a report export answers its totals from stored totals, on the reporting copy and on the database itself, and says "Figures as of {time}". A stored figure read on a copy never says a later time than the copy, and both contracts say so.

## Done when

- `pnpm test packages/print packages/server/test/reports packages/server/test/csv packages/records/test/rollup`: exit 0, 80 files passed, 1803 tests passed. The 1 skipped file was there before this step; no test was skipped here.
- `pnpm test packages/permissions/test/matrix/part-10b.test.ts packages/server/test/isolation/reports.test.ts packages/server/test/isolation/reports-copy.test.ts` (run together with `tools/db/replica.test.ts`): exit 0, 4 files, 372 tests passed. The three files are unchanged.
- `pnpm test:replica`: exit 0 in 20.5 s, all three files run (see `Replica:`).
- `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Also run: `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run` on `export-reporting.test.ts` and `store-answer.test.ts`: exit 0, 99 tests passed.

Verify: exit 0

One full run of `pnpm verify`, 1891.4 s, green the first time (96921 tests passed, 63 skipped).

## What was built

- `packages/records/src/store/index.ts`: the guard `!readsCopy(ctx)` is gone. `packages/records/src/store/rollup/store-totals.ts`: `computedAt` is the earlier of what it was and `tx.asOf`. The two are one change. The other uses of `readsCopy` are untouched.
- `packages/server/src/print/access.ts`: `exportAccess(db, access, actor, { rollups? })`. `packages/server/src/reports/export.ts` passes it for both of its stores when the tenant's `features` hold `totals.rollups`; never `explainTotals`. The callers in `print/render.ts`, `print/email.ts` and `procedures/print.ts` are unchanged and pass nothing.
- `reporting-handle-live:` (TS9B) keeps its tag and has a new expectation. The old one said that a store on a reporting handle never reads stored totals, because a copy that is behind would have called them complete up to now. The rule for `computedAt` removes that reason. The test now proves what stays live there: a total over a stored computed field is computed on the records and asks for the field's state on that handle (`FieldNotReadyError` while it is not ready), and no answer, stored or live, reads or fills the totals memory.
- New cases: `computed-at-copy:`, `stored-export:` (request, job and downloaded file), `stored-no-copy:`, `stored-hidden:` (two persons), `stored-copy-rerun:` (a cancelled read, and the second build after "still being prepared"), each `stored-*` for pdf and xlsx; `replica-two-keys:` for both storages.
- Eight faults planted one at a time, each turned at least one of these tests red, then taken back: no limit on `computedAt`; always `asOf`; the old guard; the option missing on the store of the copy; the option missing on the store of the database; the feature ignored; the totals memory used on a copy; the kept readiness used on a copy.

Reused: `exportAccess`, `createRecordStore`, `totalsWithRollups`, `TOTALS_ROLLUPS_FEATURE`; in the tests `startRollup`, `buildAll`, `runPass`, `horizonPast`, `definition`, `putRecords`, `storeOf`, `both`, `served`, `reportingStandInEnv`, `setReportingProbeForTests`, `caughtUp`, `exportWorkspace`, `grantFeatures`, `setFeatures`, `testApp`, `readXlsx`, `readFakePdfs`, `runJobsUntilIdle`. No search for outside code: nothing generic was written.

Deviations:
- In `stored-export:` the person who asks is the sales member, not the admin: the earlier cases of the file leave more than 10 unfinished exports of the admin, which is the limit of `reports.export`.
- `computed-at-copy:` uses a copy 30 seconds old, not three minutes, for "pending changes and an older pass": a pass older than three minutes is over the 120 seconds, so that total is computed live. The case with nothing pending uses three minutes, as the brief says.
- Sentences outside "Owns" that this step made too narrow, left as they are: `docs/ARCHITECTURE.md`, "When an answer comes from stored totals" (`rollups` only for a signed-in person's request; "jobs and printed files count live, and so does a store on a reporting handle"), which TS9CS12 replaces; and the row `ST-1 (TS9B)` of `docs/THREAT_MODEL.md` ("only the public `store.totals` of a signed-in request reads the rows"): a report export now does so too, under the person's own export rule. No step I read has that row.

Frozen files: `docs/contracts/permissions.md` (§5.2, "Age"), `docs/contracts/records.md` (§6.7, the point on `computedAt`); `tools/contract-frozen.json` rebuilt with `pnpm contract:record`; one record line each in `docs/DECISIONS.md`, review `autobuild/reports/TS9CS05b.review.md`.

Replica: run on a real hot standby, 20.5 s for the whole of `pnpm test:replica` (limit 120 s): 1 test of the export, 2 of `packages/records/test/rollup/store.replica.test.ts`, then 6 of TS9A, whose file stays last. In recovery a total by two keys came from stored totals, equal to the live answer, with `computedAt` not after `asOf`; a change that no pass had seen was known as pending there, and `fresh` counted it.

Skipped: none. No live check needed an account.
