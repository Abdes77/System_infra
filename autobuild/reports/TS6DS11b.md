STATUS: DONE

The full verify was not run here; the coordinator runs it on this tree.

## Built

- **Deletion.** `endOpenMove` in `lifecycle/delete.ts`, called in `check` after every no of `mayDelete`, `no_store` and
  `restore_open`, before the export, the refunds and Stripe. It runs under the lock on the tenant's row, and `mayDelete` is
  asked once more there. Before `switching`: `abort_requested` (a `scheduled` move is `aborted` by the same update);
  `switched`: `cleanup_after = now()`; `switching`: nothing, the next look finds it switched.
- **`tenants.delete`**: `CONFLICT` `move_open` while a move is not `switched` or `cleaning`, asked before the question about
  posted documents and again under the lock that makes the operation.
- **"Begun" is "past the line"** (`deletionBegunSql`, so `lifecycle.cancel`, `lifecycle.setRetention`, `deletionRunning`,
  `staffTenantDb`, `tenants.export`). `keyLostSql` keeps its old condition, written out there.
- **Runner of a move**: `giveUpIfClosed` (`copy/clean.ts`), asked in `copy/move.ts` before the checks and the wait for missing URLs:
  a `scheduled`, `copying` or `ready` move of a closed tenant ends `aborted`, `tenant_closed`.
- **Restore**: `requestRun` refuses a dry and a real run with `move_open` (open move, or 2 minutes after a switch) under the
  tenant's lock. `moved_since` in `checkRestoreGuards`, and with `move_open` twice in the swap: before the snapshot is read,
  and in the swap's transaction before `lockBeforeSwap`. Texts in `explain.ts`.
- **Lock**: `scheduleTenantMove` locks the tenant's row before `moveProblems`, with its own statement.
- `hasOpenMove` moved to `lifecycle/move-settle.ts` (still exported by `delete.ts`), so the restore does not import the deletion.
- Docs: `ARCHITECTURE.md`, `RUNBOOK.md`, six lines in `DECISIONS.md`.

## The loss, reproduced before the refusal was written

A tenant with one row in `tenant.user_roles`, captured in `main`, moved to `b` by the real runner, then a dry and a real run
to a moment before the move, without the refusal. Both runs ended `done`; the report of the real one had
`"user_roles":{"deleted":1,"inserted":0}`, and the test failed with:

    AssertionError: expected [] to deeply equal [ Array(1) ]
    - Expected  [ "01a2c525-57d4-778b-ac26-13486a4bf007" ]
    + Received  []

A tenant with a row of its own in `tenant.storage_state` was refused by chance (`changed_since:storage_state`: the snapshot of
`b` has no such row). Test tenants get that row; a tenant that follows the default of its database has none. The test
therefore deletes it.

## Done when

- **The step's tests**, plus `packages/server-admin/test/moves.test.ts` and `tools/db/test/move.test.ts`, which the change touches:
  `pnpm test packages/server-admin/test/databases packages/server-admin/test/restore packages/db/test/copy
  packages/server-admin/test/lifecycle/{delete,line,beside-move,refunds,auto}.test.ts packages/server-admin/test/tenant-access
  packages/server-admin/test/moves.test.ts tools/db/test/move.test.ts`: exit 0, 61 files, 1,453 tests passed, none skipped, 604 s.
- **No case over 5 s: true of the new file, not of the whole selection.** The slowest case of `move-exclusion.test.ts` took 2.1 s.
  18 cases took longer than 5 s, 17 in `test/restore` and one in `lifecycle/line.test.ts` (10.3 s, five tries at a held lock); the
  longest is 18.9 s (`after-restore.test.ts`). None of them was written or changed here. I did not time them without this
  change, so I cannot say what it adds; it adds a few platform queries to each real run.
- A deletion asked in each open state: `delete.test.ts`, "beside a move of the tenant to another database". A closed tenant with a
  scheduled and with a switched move, no row in either database at the end: `databases/move-exclusion.test.ts`, "a deletion
  beside a move" (real runner, every table of schema `tenant` counted in both).
- Opened again: `cancelled`; `no_store`, `restore_open`, `not_closed`: nothing asked (`delete.test.ts`); `posted_documents`:
  nothing asked (`line.test.ts`).
- A move that is `copying` and one that is `ready`, with and without a deletion: `aborted` `tenant_closed`, and the deletion ends `done`
  (`move-exclusion.test.ts`; also in `copy/runner.test.ts`, with an abort cut off and the tenant opened again).
- Waits in `retain`, `documents` and `objects` before the line: cancelled with a lease, cleaned by the tick, tenant opened by staff.
  In `purge`: `not_cancellable`, shut. The row staff left is in a retained file (`line.test.ts`). Both waits (`refunds.test.ts`).
- `beside-move.test.ts`: only the two answers for `retain` turned. The cancel is tried in a transaction that is rolled back, so the case
  goes on. `line.test.ts`: only cases added. `logged.test.ts`: split as the brief says.
- A restore beside each open state, after a switch, and a schedule at the same moment as a dry run, a real run and a deletion,
  in both orders: the first wins, no `40P01` (`move-exclusion.test.ts`).
- `moved_since`: before and after the switch, A to B to A (before and between), no move row, a move after the staging with the run in
  `needs_command`, and a move that appears right before the swap's transaction. In each refused case no row was removed or
  changed, only audit, outbox and change-log rows were added, and no staged page is left.
- `pnpm typecheck` exit 0, `pnpm lint` exit 0, `pnpm check` exit 0, on the final code.
- Mutation check: without the look in the swap's transaction, and without the second `mayDelete` under the lock, the cases for them
  fail. Both were put back before the runs above.
- `ps -ef | grep -c "[v]itest"` prints 0.

## Deviations

- `tools/db/move.mjs` is unchanged: since TS6DS11a it schedules in a transaction that locks the tenant first.
- `LIFECYCLE_ERROR_CODES` is unchanged: no operation ends `failed` with a new code.
- The case "a move that ends between the check and the swap" hides the run and its staged pages from the runner, for the preflight
  starts no move beside either (`operation_open`, `storage_copying`).
- A swap that meets an open move ends its run (`move_open`) and does not wait, for the move waits for the restore's end.

For the reviewer:

- A switched move counts as open for its seven days, so no restore or preview starts in them. That is the brief's
  wording ("while a move is open"), and staff will notice it.
- `pnpm db:move run` still refuses an early move when the URLs of the client or admin are missing in its environment
  (`requireRoles`), also for a closed tenant. With a deletion it passes, once that has asked for the abort; without one the move waits
  for the operator's environment.

Existing code (rule 14): not searched; the step is tenant isolation and locks of this platform.

Skipped: none.
