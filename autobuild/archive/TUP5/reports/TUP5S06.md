STATUS: DONE

# TUP5S06 · The audit log keeps quiet

Built: `hiddenFromTenant` and `AuditReader` in `packages/db/src/logs.ts`; `auditListQuery` and `readAuditPage` take `{ reader }` as fifth argument, `'tenant'` when absent, and put the condition into the shared `where` of both branches. `auditItems` asks as `'tenant'`, the staff `audit.list` as `'staff'`. `auditDetails` cuts the counts of `personal_*` tables and `personal.*` topics out of a restore's row and lowers `setAside` by them. `reportTotals(report, { forTenant: true })` makes the totals of the row `tenant.restore.previewed`; the staff row keeps the full sums.

## Done when

1. `node autobuild/steps/tup5-checks.mjs cases packages/db/test/logs/quiet.test.ts 'quiet rule=9' 'quiet plan=1'`
   -> `tup5 cases: 11 cases of packages/db/test/logs/quiet.test.ts passed; quiet rule=9, quiet plan=1`
2. `... cases packages/server/test/personal/audit-quiet.test.ts 'quiet list=9' 'quiet export=3'`
   -> `tup5 cases: 15 cases of packages/server/test/personal/audit-quiet.test.ts passed; quiet list=9, quiet export=3`
   `... cases packages/server-admin/test/logs/quiet.test.ts 'quiet staff=3' 'quiet totals=2'`
   -> `tup5 cases: 6 cases of packages/server-admin/test/logs/quiet.test.ts passed; quiet staff=3, quiet totals=2`
3. `pnpm test packages/db/test/logs ... packages/server-admin/test/restore/swap.test.ts` (the whole list of the brief)
   -> exit 0, `Test Files 14 passed (14)`, `Tests 149 passed (149)`; no old case was changed
4. `ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation/audit-log.test.ts` -> `Tests 9 passed (9)`
5. `node autobuild/steps/tup5-checks.mjs surface` -> `tup5 surface: 127 path(s) changed by this track since 640ee88df: none it must not touch, nothing deleted outside autobuild/, no new environment read`

Also run: the three new files with `--sequence.shuffle`, twice (32 of 32 passed each time); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each `verify: ok`).

Verify: exit 0 in 2330 s

Quiet p95: 7.2 ms, 8.0 ms and 8.9 ms in three runs (p50 4.5 to 6.1 ms, slowest single reading 29.7 ms), target 200 ms. Taken by hand with a scratch test, since removed: 50 readings of `readAuditPage(tx, {}, null, 50, { reader: 'tenant' })`, 10,000 `personal.changed` rows newer than 100 ordinary ones in `audit_log_v2`, 10,000 rows of another tenant beside them. With 10,000 more hidden rows in the old table too, after `analyze`: p95 11.7, 14.3 and 22.4 ms. It is the reader's time, not that of the HTTP call.
The plan: an index scan of the month on `..._tenant_id_at_id_idx`, under a merge append and the limit. The first page without a filter is held to this by `quiet plan`; with dates the case forbids a scan in sequence of the two tables that hold the tenant's rows, where the planner may take the index as a bitmap. It reads empty months whole, which costs nothing.

Rule 14: nothing here is generic, so no package was searched for. Reused: the one reader of the log (`auditListQuery`, `readAuditPage`), `auditDetailsFor`, the engine's `tenantEntry` and `reportTotals`. There is no second list.

Callers: of `auditListQuery` and `readAuditPage`: `auditItems` (`'tenant'`; behind it `audit.list` and `/api/audit/export`, support sessions too), the staff `audit.list` (`'staff'`), and tests with four arguments, which read as the tenant. `auditPartRows` (new from main) reads every row of a part and has one caller, `packages/server-admin/src/lifecycle/archive.ts`, the staff archive; no tenant reader reaches it, so it stays as it is. `reportTotals`: `finishedRow` (staff log, full), `finishingPhase` for `tenant.restore.previewed` (`forTenant`), `tools/tenant-restore/cli.ts` (staff command, full).

Rows whose detail counts, found by the grep for `byTopic` and `tables:` and by following `tenantEntry`:
- `tenant.restore.applied` (swap.ts): counts by table and topic; cut in `auditDetails`.
- `tenant.restore.previewed` (engine.ts): sums only; written without the personal part. Its event carries the same detail.
- `tenant.restore.requested` (`runId`, `at`, `dryRun`), `.failed` and `.cancelled` (`runId`, `code`): no counts.
- The other hits of the grep are types, the intake of files, the run's report (count.ts) and the progress and result of export and delete (lifecycle/export.ts, lifecycle/delete.ts), which are the state of a staff operation. The grep for `commitChange(` and `staffTenantDb(` in `packages/server-admin/src/lifecycle` found nothing, so they write no row into the tenant's log that way.
- `lifecycle.sweep` counts old outbox rows and finished jobs of all topics together; it names no topic.
- `totals` in `COUNTS_OF_ALL` and `totals.marked`: `marked` is the number of stored totals of records a restore switched off (`rebuildRollups(...).disabled`). Neither carries a number of personal rows.

Other ways to audit rows: record history reads only the actions `record.create`, `record.update` and `record.delete`. `packages/server/src/experiments/staff-read.ts` looks for its own action. `auditStaffNames` answers names for the staff ids of a page already filtered.

Faults planted one at a time and restored (the diff was the same before and after), with the red cases:
- `coalesce` removed: 8 in the db file. The condition in one branch only: 1 there (`quiet rule: with dates both branches ...`); the API file stays green for this one, as its rows all have ids of version 7.
- `auditItems` asking with `'staff'`: 12. `personal.changed` filtered after the page was read, the condition out of the statement: 6 in the db file, 12 in the API file.
- `setAside` not lowered: 3. The tables not cut: 3. `reportTotals` without its option for the tenant's row: 1.
- The staff list asking with `'tenant'`: 2. The default `'staff'`: 1. One exception (`personal.admin.reset`) dropped: 1.

Time of an empty filtered page: it grows with the rows read, hidden ones too. Passing 10,000 hidden rows took the database about 1.5 ms in one `explain analyze`. I judge that too little to read a colleague's few changes from over a network, but did not measure it over HTTP.

Deviations:
- `quiet totals` proves the preview's row by calling the engine's own finishing phase (`RESTORE_PHASES.finishing`) with a made report, not by a whole dry run on a snapshot: the real rows are written, the counting before them is not run with personal rows.
- The cut in `auditDetails` is by the object kind `tenant_restore_run`, not by the action alone (docs/DECISIONS.md).
- `packages/db/src/index.ts` has one more line, the type `AuditReader`, which the brief allows. `exports.test.ts` is unchanged.

For later steps: a topic `job.personal.*` stays in a restore's row, since the spec names `personal.*` only. The daily sweep tells nothing of a person; a part that queues a job at a user's change must add its topic to the cut (docs/DECISIONS.md).

Skipped: none.
