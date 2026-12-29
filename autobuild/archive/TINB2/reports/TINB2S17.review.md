No changes needed.

What was checked (review of e5a8d2ba..d640399f, step TINB2S17):

- No job outcome is excepted any more. `grep -n "outcome === 'again'" packages/server/test/inbox/kpi.test.ts` finds nothing (exit 1). The setup's `runJobsUntilIdle` and every batch loop assert `ran.filter((r) => r.outcome !== 'done')` equals `[]`, in both forms. The test also asserts that each tenant's last `records.index.fill` run (from the `onRun` seam) has `fill.done === true`.
- The seam is used correctly. `registerRecordIndexFillJob({ now, onRun })` is called after `resetJobs()` and before `registerServerJobs()`. Because `registerRecordIndexFillJob` returns early when `jobByName` already knows the job, the seamed definition is the one that stays. `now` only feeds `fillRecordIndex`'s 60-second rule, so it does not change what the KPI measures. The existing seams are reused, and the fill job's code was not duplicated (rule 15).
- What the KPI measures:
  - `toStored` is still the record's `created_at` minus the first post's time.
  - The setup's publish jobs now run once before the first batch. The brief names this kind of test-setup cost as one to repair, and the report and DECISIONS record it.
  - `timeJobRuns` wraps the registered `JobDef.handler` objects, which the runner calls through `def.handler` (`packages/jobs/src/run.ts:263`). It passes the context, result and errors through unchanged, and `afterAll` restores the handlers and `ingestHooks.afterStep`.
  - The file calls `resetJobs`/`register*`, so vitest's `ISOLATION_PATTERNS` run it in the isolated project. Its module state does not leak into other files.
- Targets and timeouts: no target, timeout or wait was loosened. The asserts for 0/0/0, answer p95 ≤ 150 ms and stored p95 ≤ 5 s are unchanged, and `beforeAll` stays at 120 s.
- The cause is backed by evidence. Both breakdowns are in the report and in DECISIONS. I spot-checked the claim: `tenant.records_v2` and the index v2 are `partition by hash (tenant_id)` (`packages/db/migrations/tenant/0251_records_v2.sql`, `0252_record_index_v2.sql`), and `packages/records/src/store/write.ts:229` reads `select 1 from … where id = $1::uuid` with no tenant predicate. The fix lies in the records part, which is frozen for this step, so it is correctly handed to the chain session.
- Scope:
  - Only the files under Owns changed, plus the step report.
  - No frozen file changed: nothing under `packages/*/test/contract/**` or `docs/contracts/**`, and nothing under `packages/records`, `packages/jobs`, `packages/server/src/jobs`, `tools` or `e2e`.
  - DECISIONS and KPI_LOG only gained lines at the end.
  - Nothing was copied, so `THIRD_PARTY.md` needs no row.
- Commands I ran myself:
  - `pnpm test packages/server/test/inbox/kpi.test.ts` passed in 11.4 s (the report gives 9.6 to 10.9 s, about the same as before).
  - `INBOX_KPI=1 pnpm test packages/server/test/inbox/kpi.test.ts --silent=false` passed in 88.8 s: lost 0, duplicates 0, wrong tenant 0; stored p95 3621 ms; top 5 % = posting 106 + otherIngest 3334 + indexFill 0 + otherJobs 0 + runner 428 + ownRun 32. This reproduces the report's reading.
  - `pnpm verify` exited 0 (`verify: ok in 825.2 s`, under the 900 s limit).

Minor, not changed:
- `timeJobRuns` replaces `ingestHooks.afterStep` without chaining the previous hook. That hook is null when the KPI calls it, so nothing is lost.
- The full form only shows its console lines with `--silent=false`, as in earlier TINB steps.
