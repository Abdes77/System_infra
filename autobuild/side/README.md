# T15U: work waiting for its turn (removed at closing)

Written when the track was parked on 23 December 2026, at step T15US04b, attempt 1.

- **T15US04b**: code, tests and DECISIONS lines are committed on the branch, but the step is **not built**: no full verify has
  passed. `T15US04b.report.md` is an unfinished report from before its database tests ran. Since then both test files passed
  (twice through `beside`, the lock cases several times more), without a repair.
  - Full verify, run 1: `exit 1 in 1904 s`, 1 failed, 73,124 passed. Run 2 was stopped on purpose by the parking; it has no result.
  - The failure: `packages/db/test/generated/apply.test.ts` "skips platform rows without a placement". Cause, reproduced with a
    script: `packages/db/test/migrate/invalid-index.test.ts` ran beside it, and its `migrate({ target: 'test' })` passes no
    tenant ids, so it handles the other test's row first and clears `ddl_pending`; the test's own run then has nothing to skip
    and logs two lines. Not caused by this track; both files are older than it.
  - To do: the full verify, then the report in autobuild/reports/, then the gate.
- **T15US04c**: built ahead without the database (42 tests, typecheck, lint and check pass). `T15US04c.patch` (against
  e391c0528; code, tests, five DECISIONS lines) and `T15US04c.report.md`. Apply it when the runner issues the step.
