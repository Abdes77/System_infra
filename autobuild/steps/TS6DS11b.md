# TS6DS11b · A move beside a deletion and a restore

Group 2.

## Outcome

A tenant is never deleted or restored while a move of it is open, and no copy of a deleted tenant stays behind
in the old database (Q30.57).

- **Deletion** (`packages/server-admin/src/lifecycle/delete.ts`, `procedures/delete.ts`). For seven days after a
  switch the source still holds every row of the tenant, and the deletion empties only the tenant's current
  database. So, as for `restore_open`:
  - `hasOpenMove(tenantId, runner)`: a row of `platform.tenant_moves` that is not `done`, `aborted` or `failed`.
    `tenants.delete` answers `CONFLICT` `move_open` while the move is not `switched` or `cleaning`.
  - the runner's `check` phase: a move before `switching` of a closed tenant gets `abort_requested`; one that is
    `switched` gets `cleanup_after = now()`; then the operation waits an hour (`queued` again, as it does for a
    running export) until no move is open. The cleaning itself is the operator's `pnpm db:move run --watch`: a
    deletion that waits shows it in its `progress` (`waiting: 'move_open'`).
  - The runner of a move aborts one whose tenant is closed before its window opens (`tenant_closed`).
- **Restore** (`packages/server-admin/src/restore/`): a restore run is not started while a move is open
  (`move_open`), and its swap does not begin either; the other way round `operation_open` of the preflight and
  of `scheduleTenantMove` exists already. Each side makes its check in the transaction that opens its own row,
  so two that start at once cannot both pass (a lock on the tenant's platform row).

## Read

- `docs/design/part-30.md` 2.27 (the pattern for restores)
- `packages/server-admin/src/lifecycle/delete.ts` (header, `hasOpenRestoreRun`, the `check` phase),
  `procedures/delete.ts`
- `packages/server-admin/src/restore/engine.ts` and `procedures/tenant-restore.ts` (where a run starts and
  swaps)
- `packages/db/src/copy/{move,rows,clean}.ts`, `packages/db/src/move-schedule.ts`

## Owns

- the files named above; `packages/server-admin/test/databases/move-exclusion.test.ts`; cases in
  `packages/server-admin/test/lifecycle/delete.test.ts`; `packages/db/src/copy/move.ts` (`tenant_closed`) with
  its case in `packages/db/test/copy/runner.test.ts`; `packages/db/src/move-schedule.ts` (the lock);
  `LIFECYCLE_ERROR_CODES` if a code is added

## Done when

- `pnpm test packages/server-admin/test/databases packages/server-admin/test/lifecycle/delete.test.ts
  packages/server-admin/test/restore packages/db/test/copy` passes; no case over 5 s:
  - a deletion asked in each open state; a closed tenant with a scheduled move and with a switched one: deleted
    only after the abort or the cleaning, and then no row of it in either database
  - a restore refused while a move is open; one that was started before keeps the move from starting; a schedule
    and a restore, and a schedule and a deletion, at the same moment: one wins
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Archive runs (TS6DS11d), alerts (TS6DS11c), restored copies (TS6E).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s
  (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests
  fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.

## For the reviewer

This changes the deletion runner. TS6DS14 has the Fable review of it; here check that no path deletes a tenant
while rows of it are left in another database, and that a deletion cannot wait for ever without showing why.
