# TS9BS15 · Review

The step changed no code, so no answer, guard or order changed. One statement in the step's report is wrong; it is corrected here
and in `docs/DECISIONS.md`. No reading was changed.

## Found

1. **The report names the wrong time limit for the slow `checkMembers`** (medium; a document, corrected). It says the slowest call, 9.8 s,
   "stayed under the worker's 30 s". 30 s is the limit of a worker's transaction. A single statement is ended after 10 s
   (`TENANT_STATEMENT_TIMEOUT_MS`, `packages/db/src/tenant-db.ts`) and a job run after 20 s (`packages/jobs/src/run.ts`).
   So the call was 0.2 s below its limit. On a larger rollup or a slower machine the run of `totals.check` fails, and that rollup stays
   unchecked until its members are analyzed. No wrong total is served or recorded.
2. **The cause, which the report only assumed, is now measured.** In one transaction that was rolled back, 2,000,000 members of rollup B
   were written and not analyzed:

   | `checkMembers`, 2,000 records | time of 3 calls | plan for the members |
   | --- | --- | --- |
   | as it is | 6.5, 6.1, 5.8 s | `totals_rollup_members_key_idx`, reads all members, then sorts |
   | with `enable_sort` off | 28, 26, 30 ms | `totals_rollup_members_pkey`, reads 2,001 members |

   The answers were the same.
   **Not repaired:** the brief allows a change of `sync.ts` only when a target is missed, and none was. The repair is small: rule out the sort for
   this statement, as `forLookups` in `maintain.ts` does. The next change of `sync.ts` should include it and measure again. One line in
   `docs/DECISIONS.md` says so.
3. **A wrong source** (low, not changed). The 3.9 s for a slice of one key comes from the TS9BS04 line in `docs/DECISIONS.md`, not from the
   notes of TS9BS08.
4. **`sync-overlap` is still flaky** (known, TS9B-14-1; not changed, because the brief freezes every test). It was red in the first of my two
   runs of the test command below, with `pollUntil: nothing within 10000 ms`; the second run was green. My read-only queries on
   `erp_perf` ran beside the first. The failure fits the cause suspected in TS9B-14-1: the test asks whether the lock is taken by
   taking it, and the run under test can meet that. This command is in the step's gate, so the gate can fail on it by chance.

## Checked, without a finding

- **Readings.** Each number in `autobuild/kpi.json`, `docs/KPI_LOG.md` and `docs/acceptance/k3-vs-base.json` was compared with the logs in
  `.tmp/`. They agree, and the K3 run that missed its target still has its row.
- **Comparison with the start.** The base `4a9c1452` is the parent of the first TS9BS01 commit, with three rounds each. The report rightly does
  not claim a gain.
- **`Verify: exit 0`.** The log of the second full run ends with it: 58,932 passed, 48 skipped. The one failure of the first run is as reported.
- **`erp_perf`.** No rollup, member or row is left, the index is ready, and autovacuum is not switched off on any table. I ran
  `pnpm kpi:totals --clean` again after my measurement.
- **Scope.** No tool, test, data set or frozen contract file changed, no file was copied from elsewhere, and there is no new dependency.

## Commands

- `node autobuild/steps/ts9b-checks.mjs report TS9BS15`, `readings TS9BS15 TS9B-KT1 TS9B-KT3 TS9B-KT4 K3` and `perf-clean`: ok.
- `pnpm test packages/records/test/rollup packages/server/test/background`: first run 779 of 780 (finding 4), second run 780 of 780.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. `check` ran again after the line in `docs/DECISIONS.md`; one
  phrase of that line was reworded afterwards.
- Not run: the full `pnpm verify` (`autobuild/steps/TS9B-common.md`, "Reviewers"). I did not repeat the KPI measurements, because no
  measured code changed.
