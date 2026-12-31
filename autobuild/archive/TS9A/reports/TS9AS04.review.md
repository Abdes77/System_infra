# TS9AS04 review

Reviewed `git diff 1a7f224e..f0032bce` against `autobuild/steps/TS9AS04.md`.

## Findings

1. **Minor (honest tests): `tools/db/replica.mjs` had no unit test for its pure logic.** The exit-3 rule
   (`refusalOf`: refusal only for EACCES/EPERM at spawn, SIGSYS, or a `runuser:` denial line), the
   standby's `postgresql.conf` (`standbyConf`) and the standby URL (`standbyUrl`: erp_client URL of
   `.env.test`, port 5434, `application_name=erp_reporting`) were proven only by hand. Siblings
   (`tools/db/reporting.test.ts`, `storage.test.ts`) have such tests. **Change:** added
   `tools/db/replica.test.ts` (5 tests, no standby needed, runs in `pnpm test`). It shows that
   `pg_basebackup`'s own "Permission denied", ENOENT, timeouts and SIGINT are failures, not exit 3.
   No production code changed.

No correctness, security or scope defects found.

## What I checked

- **Stop in every case** (my own runs):
  - Pass: `pnpm test:replica` exits 0, 3/3 pass, wall 10.0 s.
  - Failure: `pnpm test:replica --testTimeout=1` gives 1 failed / 2 passed, exit 1, `replica: stopped`.
  - SIGINT to the process group during vitest: `replica: stopped`.
  - SIGINT to node alone during the base backup: `replica: interrupted by SIGINT`, folder removed.
  - Each time, `.tmp/replica` was gone and `pg_isready -p 5434` printed `no response`. Now
    `pnpm db:replica status` prints `replica: not running`.
- **The stop path:** `pg_ctl stop -m fast`. If that fails, a SIGQUIT goes only to a pid whose
  `/proc/<pid>/cmdline` names `.tmp/replica`. A second run removes leftovers. The URL is never
  printed.
- **The refusal escape hatch:** exit 3 only for a refusal of the tool itself. The tool's own
  errors give exit 1. Nothing was refused here, and there is no HUMAN_TODO line, which is correct.
- **The case tests are real:**
  - The lag 0 of `reportingState` is LSN-based (`pg_last_wal_replay_lsn() >= primary lsn`), so
    case 3 proves real replay.
  - Case 1 also checks that the handle without the option is not in recovery.
  - Case 2 expects SQLSTATE 25006 from a direct `erp_client` connection.
- **The vitest exclusion:**
  - It reuses the `skipSlow` pattern (`exclude` and `nodeTestFiles`), with no second mechanism.
  - `pnpm test packages/db/test/reporting.replica.test.ts` finds no test file.
  - The sorted `vitest list --filesOnly` lists differ by exactly
    `[node-isolated] packages/db/test/reporting.replica.test.ts` (962 lines against 963).
- **The suites and the time budget:**
  - `test:replica` gets 120 s, at least 1.5 times the slowest of 10.5 s.
  - Core total is 11,580 s (cap 12,600). Core plus extras is 16,200 s (cap 16,200).
  - `kpi:k6` was lowered from 520 s to 400 s. Its measurements are 142.1 s and 131.8 s, so
    400 s is at least 1.5 times 142.1 s (213 s).
  - No `minPassed` changed. The DECISIONS lines are present, including the three the brief
    requires.
- **Changes outside Owns:**
  - `tools/db/lib.mjs`: `asPostgres` was extracted, and `psql` behaves as before. This removes
    duplication rather than adding it.
  - `tools/test/vitest-projects.test.ts`: one assertion added.
  - The `docs/KPI_LOG.md` row and `autobuild/kpi.json` come from the `kpi:k6` measurement.
  - No frozen contract file changed, and nothing under `packages/db/src` changed.
- **Licences:** nothing was copied, so no `THIRD_PARTY.md` row is needed.
- **`pnpm verify`:** exit 0 in 836 s with the standby stopped (945 files passed, 17 skipped).
  `pnpm exec vitest run tools/db/replica.test.ts tools/test/vitest-projects.test.ts` passes 52/52.
