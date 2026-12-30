# TS6DS11a: review

Reviewed `git diff 20472f6747f80c96ccab20c323a47d7782401539 53d500a908bb36631906040f10cc2b4859944c80` against the brief,
`docs/design/part-30.md` 4.4 and 5.4, and the coordinator's addition on the repair in `packages/db/src/copy`. One fault
repaired, five cases added, one decision line and one paragraph of architecture added.

The full verify is run by the coordinator. After my last change I ran, on the same tree:

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` (at the same time) | 0, 0, 0 | 92 s, 63 s, check ok |
| `pnpm test packages/db/test/copy/rows.test.ts packages/db/test/copy/window.test.ts packages/server-admin/test/moves.test.ts` | 0 | 3 files, 92 cases |
| `pnpm test packages/db/test/copy/{runner,switch,clean,tools-lock,moves-table,schedule}.test.ts tools/db/test/move.test.ts` | 0 | 7 files, 319 cases |
| `pnpm test packages/db/test/copy/{hooks,json-values}.test.ts packages/server/test/hosting packages/db/test/write-path/exports.test.ts` | 0 | 9 files, 102 cases |
| `pnpm test packages/server-admin/test/tenant-access packages/server-admin/test/staff-roles packages/api-contract-admin` | 0 | 10 files, 830 cases |
| `pnpm kpi:k2 --gate` | 0 | 24383 of 24383 |

Before the change: `moves.test.ts` (30 cases) and `purge`, `bulk`, `catchup` of `packages/db/test/copy` (201 cases), exit 0.
`ps -ef | grep -c "[v]itest"`: 0 at the end. No server was started.

## Problem found and what changed

1. **A new time that staff gave in the last moment was answered `ok` and not kept** (medium; `packages/db/src/copy/rows.ts`,
   `window.ts`). The runner reads the move's row at the start of a turn, finds the window due, makes its checks (seconds;
   up to a minute where the reporting copy is behind) and then makes the move `read_only` in an update that asked for
   the state and for `abort_requested` only. A `moves.reschedule` that reached the row in between got `{ ok: true }`, its
   audit row and a cleared notice, and the window opened at the old time all the same; from `read_only` on nothing looks
   at the time again, so the tenant was moved then. This step is the first caller of `rescheduleTenantMove` outside
   tests ("the only way to a new time"), and a cancel in the same moment was already held (`abort_requested`, with its
   case "also in the last moment").
   Repair: `setState` takes `still: { windowAt }`, and the update of `openWindow` also asks that the row's window is
   no later than the one the run found due (plus one millisecond: the column keeps microseconds, the row as read has
   none). When staff gave a later one, `MoveStateError` has the new code `window_changed`, nothing is written, the
   run logs `db.move_window_changed` and goes on with rounds; the next turn reads the new time. Both updates take the
   move's row, so one of the two is first: either the window does not open, or the reschedule is `CONFLICT`
   `not_reschedulable`. An abort is still said first. No other transition changed.
   Cases: `window.test.ts` "after staff gave the move another time, also in the last moment" (red before the repair:
   `state: 'switched'`); `moves.test.ts` "counts until the moment the window opens" (the staff procedure itself at the
   point `state read_only`; red with the repair taken out, checked once and put back, same file hash);
   `rows.test.ts`, three cases: a later window is refused and nothing written and an abort is said first; a window
   with microseconds and one of a whole second open; an earlier one opens and another state is said as before.
   `docs/DECISIONS.md` (one line, `TS6DS11a (review)`), `docs/ARCHITECTURE.md` (the paragraph on `moves.*`).

## What I checked and found right

**The permission and the staff procedures.**
- `databases.read` and `databases.move` are in `STAFF_PERMISSIONS` before the three `advertising` names, held by `owner`
  by definition and not by `support`; no migration; both catalogs have label and description. All four procedures name
  `admin.core` and their permission; `support` gets `FORBIDDEN` on each, and nothing is written.
- The answers hold what design 4.4 names and no more: no reason, cursor content or staff id in `moves.list`; issues are
  path and code only (the messages of `MoveProblem`, which name ids, stay on the server); `CONFLICT` carries the state
  or `abort_requested`. `error` is always a code (every writer of the column passes one).
- Each change writes its audit row in its own transaction (`context.audit.record(tx)`); a refusal rolls back and the app
  writes none for an answer that is not 2xx.
- A cancel cannot touch a move past `ready`: the row is locked, and the one update names the three states and
  `not cursor ? 'abort_requested'`; it writes the key with `jsonb_set`, never the cursor.
- The look into the tenant is `staffTenantDb(..., 'move', 'admin')` then `tenantHasFiles`, only when the regions differ,
  before the platform transaction; within one region no tenant is opened.
- Lock order: tenant, then `platform.databases` (a schedule takes source and target by id, `for no key update`, which
  does not hold off the key-share of a new tenant), then the move; `changeRoute` of the engine has the same order.
  No import of `@erp/db/copy` in the staff API (`pnpm check`, `imports`).
- The command locks in the same way, in one transaction with the insert, for `schedule` and `drain`.

**The repair in `packages/db/src/copy`** (read as strictly as the permission).
- *Visibility.* The look runs as the role that owns `tenant_fn.purge_tenant_batch`, with the same `app.tenant_id`; every
  table of schema `tenant` has one policy, the tenant filter, forced, and no trigger that fires in replica mode. So the
  look sees exactly the rows a batch would delete, and the copy's look sees what its reads see.
- *Purge, a row between the look and the pass.* A row that comes into a table the look left out is found by the look of
  the next pass, which always follows a pass that named a table; the purge returns only after a look that found every
  table empty. A row after that last look is after the end, as a row behind the last empty batch was before.
- *Purge, deleted wrongly.* The look deletes nothing; every delete is still `purge_tenant_batch` in a transaction that
  read the route under the share lock, took the tenant's lock, read own id and state, and showed the platform
  transaction open before both commits. A tenant without rows is now refused too (`lives_here`, `state_differs`).
- *The end of the purge.* The last look is one statement inside `whileMayGo`: same locks, same state proof, replica
  mode, `stillHeld` before the commit. A connection lost in it is an error, never "empty" (cases for both sides).
- *Copy and rounds.* The look is asked after the horizon was read, at a moment not before the copy's start. A table
  left out is as a table that was read while empty: a record table's later rows are named by the change log from the
  saved horizon, an `append` table's by its time column from `fromAt` minus the overlap, a `whole` table is read by
  each round. A round leaves a table out only when neither side has a row, so rows that only the target still has are
  removed as before; record tables are not gated at all. In the window the last round looks again after the writes
  stopped, and the verification reads every table on both sides without the look.
- *Generated tables and partitions.* `purge_order` lists parents only and the look reads through the parent (case with
  `outbox_v2`); a generated table of the tenant is emptied, table and ledger stay (case). A locked table makes the purge
  try again after 250 ms with no lock held, and makes a copy or a round read each table by itself.
- *The four assertions.* `runner`, copy beside writes: the roles are now counted exactly, and each table of the share
  must have rows on both sides. `runner`, cut in the bulk copy: rows on the target if and only if planted and done; the
  cut is in the middle of each share, which tests "done means copied" for more tables than the fixed `config_versions`
  did. `runner`, cut in a round: the third reading of the clock is after the page of the record and before the tables,
  still inside the round (`lock_lost`, cursor unchanged). `window`: every table of the share has rows; the three shares
  are the whole list (`sharesOfTables` asserts it). None is weaker than before. `keeping` now compares rows, not sums.

## Seen, not changed

- (low) One look takes about 775 relation locks at once here (155 tables, their indexes, 219 dated parts), where a
  batch took one table's. `max_locks_per_transaction` is 64 with 100 connections, so about 6,400 for the whole
  cluster; a round looks at both sides at once. Far from the limit for one move; worth a line in the runbook when
  several moves run in one cluster or the dated parts grow (TS6DS13 or TS6DS16).
- (low, cannot happen with today's schema) A row that the look sees and a batch cannot delete would make the purge
  pass again without end; before, it ended with the row left behind. It needs a rule or an always-firing trigger on a
  tenant table, and none exists.
- (low, as before the repair) `purge_order` is read before the look, in a transaction of its own: a generated table
  made in between is not looked at in that pass.
- (low) `moves.schedule` to another region for a tenant that is `read_only` by its own open move answers 500 from the
  log row, not `open_move`; other staff procedures treat `TenantMovingError` the same way.
- The builder's report keeps, under "Done when", the table of an earlier state ("shards not started", "the verify has
  not passed yet") beside its first lines, which say that it passed. The first lines are the true ones.
- For TS7B, as the builder wrote: the staff API sees no `crossRegion` hook and refuses such a move.

Frozen contract files changed by the step (`packages/*/test/contract/**`, `docs/contracts/**`): none.
Copied files (rule 7): none; nothing in `THIRD_PARTY.md` is owed.

## The full verify, run by the coordinator

Verify: exit 0

Verify time: 6965 s

In parts, on commit dfbf04024 (the last code of this review), 30 December 01:08 to 03:04 UTC, each part once:

- typecheck exit 0 1 s
- lint exit 0 43 s
- check exit 0 134 s
- shard1 exit 0 923 s Test Files 404 passed | 3 skipped (407) Tests 26517 passed | 6 skipped (26523)
- shard2 exit 0 892 s Test Files 400 passed | 7 skipped (407) Tests 16779 passed | 15 skipped (16794)
- shard3 exit 0 850 s Test Files 401 passed | 5 skipped (406) Tests 16359 passed | 7 skipped (16366)
- shard4 exit 0 575 s Test Files 403 passed | 3 skipped (406) Tests 17790 passed | 4 skipped (17794)
- shard5 exit 0 933 s Test Files 401 passed | 5 skipped (406) Tests 15116 passed | 6 skipped (15122)
- shard6 exit 0 824 s Test Files 400 passed | 6 skipped (406) Tests 16227 passed | 20 skipped (16247)
- shard7 exit 0 875 s Test Files 401 passed | 5 skipped (406) Tests 20137 passed | 15 skipped (20152)
- shard8 exit 0 1093 s Test Files 401 passed | 5 skipped (406) Tests 14580 passed | 13 skipped (14593)
