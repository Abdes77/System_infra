STATUS: DONE

The eight test shards are run by the coordinator, who adds their results and the line of the verify.
The status above therefore stands under that condition: when this report was written, no shard had ended.

Attempt 2. The code is that of attempt 1 (commit `a964020c6`), read again against the brief; nothing in it had to be
changed. This attempt changed no file but this report.

## Built

- Router `moves` (`list`, `schedule`, `reschedule`, `cancel`), feature `admin.core`:
  `packages/api-contract-admin/src/contract.ts`, `packages/server-admin/src/procedures/moves.ts`. No page.
- Permissions `databases.read` (did not exist, track TS6B had not brought it: added here) and `databases.move`, both `owner`
  only, before the three `advertising` names, with label and description in the catalog. No migration.
- `STAFF_TENANT_ACCESS` has `move`; `moves.list` is in `READ_ONLY_PROCEDURES`.
- Locks: tenant, databases, move. `lockMoveDatabases` (`packages/db/src/move-schedule.ts`) is used by `moves.schedule` and by
  `pnpm db:move schedule` and `drain`, in one transaction with the insert.
- `docs/ARCHITECTURE.md`: a paragraph and the row `move` of the access table. `docs/DECISIONS.md`: four lines `TS6DS11a`.

## Done when

- `pnpm test packages/server-admin/test/moves.test.ts`: exit 0, 1 file, 30 tests passed, 34 s. It has each procedure's answer,
  the codes of `moves.schedule`, paging, both kinds of cancel with the runner of `@erp/db/copy`, the audit rows, nothing
  written on the platform after a refusal, and cancel, reschedule and deletion of one tenant at the same moment in four orders,
  without a deadlock.
- `pnpm test packages/server-admin/test/tenant-access`: exit 0, 1 file, 103 tests passed, 22 s. `staff_access.move` is
  written before the look; within one region no tenant is opened.
- `pnpm test packages/server-admin/test/staff-roles packages/api-contract-admin`: exit 0, 9 files, 727 tests passed, 26 s.
  `support` gets `FORBIDDEN` on all four (also a case of `moves.test.ts`).
- No answer holds `postgres://` or a sealed value: the `afterEach` of `moves.test.ts` searches every answer of the file, and its
  last case proves that all four procedures were asked.
- The other suites the change touches (`tools/db/test/move.test.ts`, `packages/db/test/platform/staff-roles.test.ts`,
  `packages/db/test/write-path/exports.test.ts`, `packages/server-admin/test/{gate,overrides,coverage.test.ts}`,
  `tools/seed/platform.test.ts`): exit 0, 13 files, 168 tests passed, 88 s. Two schedules to one target at once by the
  command are a case of the first.
- `pnpm kpi:k2 --gate`: exit 0, 97 s, 24383 of 24383 matrix cases pass. Run on the final code.
- Typecheck, lint and check pass, as parts of the verify (`node tools/verify.mjs --only <part>`):

  | Part | Exit code | Time |
  | --- | --- | --- |
  | typecheck | 0 | 1 s (57 of 57 tasks answered from turbo's cache of the same inputs) |
  | lint | 0 | 35 s |
  | check | 0 | 128 s |
  | test, shards 1 to 4 of 8 | started one after the other, shard 1 running | |
  | test, shards 5 to 8 of 8 | not started | |

  The line of the verify that the brief asks for is not in this report, because the verify has not passed yet.

UI_DEFERRED: the page `/databases/moves` and the tenant page's action "Move to another database" (the row TS6DS13 that stands in
`autobuild/UI_DEFERRED.md` already; track TUI20 builds them, of blocks). The page lists the moves newest first with filters for
tenant and state and pages by `nextCursor` (`moves.list`, `databases.read`); each row shows from, to, state, window, expected
minutes, progress, read-only seconds and the error code; for a holder of `databases.move` it gives another window to a move that
is `scheduled`, `copying` or `ready` (`moves.reschedule`) and cancels one after a confirmation (`moves.cancel`; of a `copying` or
`ready` move the runner ends it, so the state changes later). The tenant page's action asks for target, window, reason and notice
hours (`moves.schedule`) and shows each `VALIDATION` code at its field and the `CONFLICT` reason.

## Changes outside "Owns"

- `packages/db/src/move-schedule.ts`, `packages/db/src/index.ts`: `lockMoveDatabases`, one lock for the API and the command;
  `packages/db/test/write-path/exports.test.ts`: its entry in the reviewed export list.
- `packages/server-admin/src/tenant-lock.ts`: the comment on the lock order names `platform.databases`.
- `packages/server-admin/test/coverage.test.ts`, `packages/api-contract-admin/test/contract.test.ts`,
  `tools/seed/platform.test.ts`: the new group and the two names in lists that must be complete.
- `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`: added lines. `autobuild/kpi.json`: written by the K2 measurement.

## Findings

- For TS7B: the staff API does not import `@erp/db/copy`, so it cannot see a `crossRegion` hook. It refuses to move a tenant with
  files to another region even when a hook would take them along. This is the safe side; TS7B must decide how the API learns of it.
- Nobody tells the tenant's admins that an announced move was cancelled. The brief did not ask for it.

Deviations:
- A schedule locks the source's row in `platform.databases` together with the target's, in the order of their ids; the brief
  names the target only. The foreign key of the move's row asks for the source too, and two schedules could wait for each other.
- A second cancel of a move that is being given up is `CONFLICT` `not_cancellable` with `abort_requested`, not `ok`.
- A tenant that does not exist is the issue `tenant_not_active` of `moves.schedule`, not `NOT_FOUND`.
- The test shards were handed to the coordinator on its instruction, where the brief has the builder run them.

Existing code (rule 14): no search; the step is platform-specific (permissions, locks, audit).

Skipped: no live check belongs to this step.
