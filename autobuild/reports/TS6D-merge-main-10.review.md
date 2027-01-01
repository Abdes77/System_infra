VERDICT: APPROVED, on condition that the cases listed at the end are seen green and red as named; one SHOULD about an emergency with no way out

# Merge of main 20ffb91152 (track TS6B) into the track

Read from git objects only: fa70be6e80 (`--cc`, the 31 conflicts; the files that joined without one
by their diff to each parent), 3bfb9825a9 (the additions), with the code around them at 3bfb9825a9.
Base 56ce363388 and 20ffb91152. Nothing was run (one read-only script compared the 54 hashes of
`tools/contract-frozen.json` with the files of the commit: all equal). Nothing was written but this
file. The report `autobuild/reports/TS6D-merge-main-10.md` is `STATUS: BLOCKED` by its own word:
nothing of the two commits has run. What I confirm below I read; no run stands behind it.

No MUST. One SHOULD (S1). Four NITs.

## The six points

| Point | Verdict |
| --- | --- |
| 1. Platform migration 3032, `DATABASE_IN_MOVE` | `retired` and `preparing`: right, not passable by an app role, no race in either order. `disabled`: safe, but it leaves an emergency without a way out (S1) |
| 2. F45: `writeState`, the schedule's insert, the resumed run, the switch, the removal | right; no statement found that fills a database a removal is about to drop, and no source is removable before its cleaning |
| 3. `withMigrationLock` with a limit, `erp:db-create:<id>`, `db:migrate --all`, `online.ts`, `generated/apply.ts` | right: no ring, no lock that stays |
| 4. The conflict resolutions | right; no permission is wider than on either side; the frozen hashes are those of the files |
| 5. `tenant.personal_pages` | right: changed and deleted rows are found, by the round or by the check in the window |
| 6. The new tests | each proves its guard, by reading; two guards have no case of their own (N1, N2) |

### 1. Migration 3032

**Who writes the state.** `erp_admin` (column right of 3013: `update (state, ...)`) through the
staff procedure `databases.update` (permission `databases.manage`, the owner's role only), and the
migrator through `pnpm db:databases set` and `pnpm db:create`. The trigger is
`before update of state ... for each row` and its function runs as whoever writes, like main's
guards; it reads `platform.tenant_moves`, which the staff role reads already (it schedules moves).

**Can it be passed?** Not by an app role. An update that does not name `state` cannot change it (no
other trigger sets it); `insert ... on conflict do update set state` fires it; the row cannot be
deleted and made again while a move's row names it (foreign keys of 3030, and 3113 took `delete`
from the staff role). It is passed by the owner of the table with the triggers off or
`session_replication_role = replica`, which main's own comment says of its guards too (3012:38-39)
and `docs/THREAT_MODEL.md` HM-9 names.

**The race with the insert of a move, both orders.**
- Insert first, not committed (target T): the insert holds T's row `for share`
  (`move-schedule.ts:268-271`; the staff path holds both rows `for no key update` before,
  `lockMoveDatabases`). The change of state takes the row's lock before its row triggers run, so it
  waits; the trigger's query is a new statement of a volatile function under read committed and
  sees the committed move: `DATABASE_IN_MOVE`.
- Change of state first, not committed: the insert's `for share of d` waits, then the condition
  `takesTenantSql` is judged again on the new row: no row is written, `target_not_active`.
- The source needs no lock of its own: while the tenant lives there main's guard refuses
  (`DATABASE_IN_USE`, 3016:26-28), and once it has left the move's row has long been committed.
  At the switch itself either the route's update is not committed (main's guard sees the tenant) or
  it is (this guard sees the move, `switching` or later).
- A move that ends meanwhile is seen as open: the safe side.

**Is refusing `disabled` right?** It is not needed for F45 and it costs something. Not needed: a
removal needs `retired` (`create.ts:1176-1180`), and `disabled -> retired` is refused by the same
trigger while the move is open, so letting `disabled` through lets no row go. The builder's reason
is that a move in a `disabled` database never ends (`copy/preflight.ts:577`); that is a move that
stands still and can be seen, not a loss, and it goes on when the database is enabled again.
What it costs is S1.

### 2. F45

- **The schedule** (`move-schedule.ts:262-273`): one statement writes the row only for a target that
  is `active` without a mark of a removal, with its row locked. There is no other insert of a move
  in `packages/*/src` or `tools`.
- **`writeState`** (`copy/rows.ts:190-199`): into `copying`, `read_only` and `switching` the update
  holds `exists (select ... from platform.databases d where ... for share)`. A row lock in a
  sub-select of an `update` is the form `lifecycle/archive.ts:265-273` uses already; an `exists`
  with a row mark stays a sub-plan, locks the row and judges it again after a wait. The lock lasts
  only as long as the statement or the short transaction of `setState`; that is enough, because
  from the schedule's commit on migration 3032 keeps both databases from `retired`. What the
  statement adds is `draining` (free for staff) and a row marked before 3032.
- **The resumed run**: `ready -> copying` (`copy/move.ts:457`) goes through `writeState`; a run that
  finds the move `copying` writes no state and is held by the look of `copy/preflight.ts:568-578`.
  A run that is already copying when its target becomes `draining` fills it until its next change
  of state; nothing can drop that database, the move is open.
- **The switch**: the look at `copy/switch.ts:159` and main's `tenants_route_guard` in the update
  of the route, as before; now also the change into `switching`.
- **Every other writer of the target** (the bulk copy, the rounds, the generated tables, the hosting
  row, sequences and epoch, the pointers of the job queue after the switch, the abort's emptying)
  writes while the move's row is open: `aborted` and `done` are written after the last row
  (`copy/clean.ts:215-224`, and the cleaning's points), `failed` only from `scheduled`.
- **The removal** (`create.ts:1189-1201`): asks for an open move after the look for tenants and
  before the row is believed, with and without the mark of an earlier run. The mark is written
  only `where state = 'retired' ... and provider_ref = <as read>` (`create.ts:1217-1225`), so a row
  brought back into service between the look and the mark is not marked, and a marked one stays
  `retired` (3016:23-25).
- **A source with the old copy, or the only copy**: after the switch the move is `switched` or
  `cleaning`, both open: not `retired`, so not removable, until `done` is written after the source
  is empty. Before the switch the tenant's own row holds it (`DATABASE_IN_USE`).

Not in this track: the part of F45 about a restore (the builder leaves it to TS6E; see "Not checked").

### 3. The locks

`withMigrationLock` (`migrate.ts`, the resolution): the limit is handed to `withTryLock`, which
throws before it calls `onBusy` once more; the waiting lock is then let go on the backend that holds
it, and a connection that was replaced has lost it anyway. `migrateDatabase` ends its connection in
`finally`, so nothing outlives a database of `db:migrate --all`; the limit counts all waiting on
one database together (20 minutes). A run that gives up lets windows open again, by design; the
plain `pnpm db:migrate` still waits without an end.
Orders, as read: a creation and a removal hold `erp:db-create:<id>` on the platform and then take
row locks in short statements; a move never asks for `erp:db-create`, and what it now waits for
(the row of its target, `for share`) is held only by transactions that wait for nothing a move holds
(`databases.update`, `setDatabase`, the schedule of another move, a sign-up's placement). The
trigger of 3032 reads `tenant_moves` without a lock. `online.ts` and `generated/apply.ts` are the
union of both sides: main's walk over the registry, the track's look for a move under the lock of
one database at a time.

### 4. The resolutions

- `packages/api-contract-admin/src/roles.ts`: the list is main's plus `databases.move`; `owner`
  holds all, `support` is the same thirteen permissions on all three sides. `databases.read` stood
  in both and stands once; who holds it reads the databases (main) and the moves (track), and only
  the owner's role does on either side.
- `procedures/delete.ts`, `lifecycle/export.ts`, `experiments/walk.ts`, `print/outputs.ts`,
  `reports/export.ts`: conflicts in comments and imports; the code of both is whole
  (`walk.ts:142-147`: the move's refusal is asked before main's `NoAnswer`).
- `archive-drop.ts`: main's `ownerTargets` and the look at the database's own id on the connection
  that drops; the order deletions, moves, files, moves again, mark, drop is untouched.
- `logs-switch.ts`, `tools/db/{feed-reset,logs,storage}.mjs`: main's databases of the registry, the
  track's `withToolLocks` around each tenant; every import named there exists in the commit.
- `lifecycle/delete.ts`, `lifecycle/auto.ts`, `procedures/reopen.ts`, `restore/engine.ts` joined
  without a conflict; what main brought there is the region of a tenant, nothing that meets a move.
- `tools/contract-frozen.json`: 54 entries, each hash equals its file at 3bfb9825a9 (recomputed).

### 5. `tenant.personal_pages`

`policies.ts:333-335`, `append` by `id` and `updated_at`. A new page has a new id; a save sets
`updated_at` (`packages/server/src/personal/pages.ts:327-329`); the reorder of neighbours (`:318`)
and the deletes (`:84`, `:364`, and the sweep of a person who left) set none. Those are found by
the window, which compares every row of every table of the move list and repairs: a deleted page
does not arrive in the target, and one that a round copied before its deletion is taken away
there. The second unique index (`personal_pages_command_idx`) is covered by `copy/bulk.ts` as for
every table. The export keeps the table out (`tenant-tables.ts`, `UNEXPORTED_PERSONAL_TABLES`).
See N4 for the old copy.

### 6. The new tests, and what to take out for a red run

| Cases | Guard to take out | Expected red |
| --- | --- | --- |
| `target-in-service.test.ts`, "the schedule of a move": three "writes no move to a target that is ...", "waits for a change ... not committed yet" | `join platform.databases d ... takesTenantSql` and `for share of d` in `move-schedule.ts:269-271` | a move is written; the wait never shows |
| the same, "that is not committed yet holds a closing of the target back" | only `for share of d` | the update does not wait (`waiting` times out) |
| the same, "a change of state": 12 refusals, 4 waits | `whileActive` in `copy/rows.ts:190-199` | the state is written |
| the same, "a run whose target is closed right after its checks": four cases | `targetAway` in `copy/move.ts:802-812` (first case: the run would end `lock_lost`); `putOff` in `copy/window.ts:249-253` (third case: the error is thrown) | as named |
| the same, "a database that a move names": 8 open states, both sides, both roles; 3 ended states | the trigger of migration 3032 | `accepted` instead of `DATABASE_IN_MOVE` |
| `hosts/remove.slow.test.ts`, "an open move ..." (3, each with and without the mark) | `create.ts:1189-1201` | the database is dropped |
| `server-admin/test/databases.test.ts`, "... (DATABASE_IN_MOVE)" | `IN_MOVE` in `procedures/databases.ts:222-223` | an internal error instead of `CONFLICT` |
| `archive-beside-move.test.ts`, the two cases of N6 | none (they hold down what the code does); the first would be red if the restart kept `cursor.tenant` | |

Honest as far as reading goes: the cases against a change "that is not committed yet" hold a real
transaction open and wait on `pg_stat_activity`; the two roles are the real ones; the removal cases
run the removal itself. Two guards have no case (N1, N2).

## Findings

- **S1 (SHOULD)** `packages/db/migrations/platform/3032_databases_state_move_guard.sql:21`, with
  `docs/RUNBOOK.md` "Retire and remove a database". `disabled` is the state that takes a database
  out of the owner's work: `migratorDatabaseIds` (`packages/db/src/migrate-targets.ts:261-279`)
  passes a `disabled` database over and otherwise refuses to start anything while one cannot be
  reached ("nothing was started, because the migrator cannot reach every database").
  Sequence: a move is `copying` into T; T's host fails for good (or T is compromised and its
  credentials are withdrawn). Staff give the move up; `abort` must empty the target and put its
  hosting row back before it writes `aborted` (`copy/clean.ts:215-224`), which it cannot: the move
  stays open. T can now not be set `disabled` (`DATABASE_IN_MOVE`), so every online step and every
  command over all databases refuses to start, for as long as the move is open, which is for good.
  The same with a source that is lost after the switch, before its cleaning. Before this commit
  staff could disable T. The message says "wait until the move is cleaned, or give it up", and
  neither is possible; the only way left is SQL as the migrator with the trigger off, which no
  document describes.
  Repair, either: (a) take `disabled` out of the trigger's list (keep `retired` and `preparing`;
  the removal needs `retired`, which stays refused, so F45 holds) and change the cases "is not
  closed while the move is ..." and `databases.test.ts` accordingly; or (b) keep it and write the
  way out: a RUNBOOK paragraph, and a command that ends a move whose database is lost and says so
  in the move's row. With (a) a move whose database is lost still never ends, so the paragraph is
  owed in both cases. To be proven for (a): `update platform.databases set state = 'disabled'`
  passes for a database of an open move, `'retired'` is still `DATABASE_IN_MOVE` from `disabled`.
- **N1 (NIT)** `packages/db/src/copy/preflight.ts:568-572` (a marked row counts as `retired`) has no
  case: "copies nothing more in a later run" closes its target with `draining` only. To be proven:
  the same case for each of `AWAY`.
- **N2 (NIT)** `packages/db/src/move-schedule.ts:286-288` with `targetProblem` (`:159-164`): when the
  insert writes nothing for a target that is marked but still `active`, the second look judges by
  `state` alone and the caller is told `open_move`. It cannot happen while the triggers are on (a
  marked row is `retired`); the three cases assert only that there are `problems`, not which.
- **N3 (NIT)** `packages/db/src/registry-write.ts:634-638`: the sentence tells the operator to give
  the move up, also for a move that has switched, which cannot be given up. Say "before its switch".
- **N4 (NIT)** `packages/db/src/copy/clean.ts` (the days an old copy is kept) beside
  `packages/server/src/personal/`: what a person's erasure or the sweep of somebody who left deletes
  after the switch is deleted in the target only; the old copy in the source keeps the pages until
  its cleaning (seven days, or what `--keep-days` says). Not new with this merge, but
  `personal_pages` is the first table of people's own texts a move carries: worth a line where the
  keeping of the old copy is described.

A fault that is also open in main: none found in this part.

## Frozen contract files changed by the merge

- `/home/user/System_infra/docs/contracts/tenancy.md` (conflict; every line of both sides but one
  of main's, where the track's wording of the online-step clause stands; its `CONTRACT` line is in
  `docs/DECISIONS.md` by the report, not read by me).
- `/home/user/System_infra/docs/contracts/configuration.md` (main's, as it is there).

## To be seen green before this counts (nothing has run yet)

1. `pnpm db:setup`, `pnpm db:migrate` (3032 applies), typecheck, lint, check (with
   `personal-tables` and `design-colors`), the frozen check.
2. `packages/db/test/copy/target-in-service.test.ts`, `packages/db/test/copy/archive-beside-move.test.ts`,
   `packages/server-admin/test/databases.test.ts`, and with `ERP_SLOW_TESTS=1`
   `packages/db/test/hosts/remove.slow.test.ts`; then each red run of the table above.
3. `packages/db/test/copy/policies.test.ts` (the catalog knows `personal_pages`) and the copy group.
4. `packages/db/test/migrate` and `tools/standby/test/migrate-all.slow.test.ts` (the limit of
   `--all` with the waiting lock), `packages/db/test/generated/apply.test.ts` and `parity.test.ts`,
   the window's migrate group of `copy/window.test.ts`.
5. `packages/api-contract-admin` (roles and its contract test), `packages/db/test/platform/staff-roles.test.ts`,
   `packages/server-admin/test/coverage.test.ts`, `tools/seed/platform.test.ts`.
6. `tools/db/test/migrator-writers.test.ts` and the cases of `feed-reset`, `logs`, `storage` beside
   a move; `packages/server-admin/test/moves.test.ts`.
7. The isolation group with `hosting-move.test.ts` (every `personal.pages.*` procedure in a window).
8. `pnpm kpi:k1 --gate` and the full `pnpm kpi:move --gate --log`.

## Not checked

- Anything a run shows.
- F45's part about a restore into a database that is removed: left to TS6E by the builder; I read
  nothing of it here.
- F33 and F34 beyond the resolution of `generated/apply.ts`: the report's "confirmed, no repair" is
  the builder's word.
- The files that joined without a conflict, beyond the five named under point 4; the locale files,
  `package.json`, `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` and `docs/KPI_LOG.md` as wholes;
  `autobuild/kpi.json`.
- Whether a lane of the platform has a `lock_timeout` for the wait on the target's row inside a
  window; the same row was already waited for by the route's update.

---

# Repairs in 1f05fa8f7e (parent 3bfb9825a9)

VERDICT: APPROVED, on condition that the cases at the end are seen green and red as named. No MUST
for this commit. Two requirements for the track's end (R1, R2 under point 4), one SHOULD (S2, a
missing case), NITs N5 to N9. S1 and N1 to N4 are closed.

Read from git objects only (`git show`, `git diff`, `git grep` at 1f05fa8f7e); nothing was run and
nothing written in a checkout. The builder's report is a claim; every "by reading" below is mine.

## 1. `setState` and the 5 s (`packages/db/src/copy/rows.ts:143-178`)

| Question | Answer |
| --- | --- |
| Where does the limit hold | In the transaction only. `set_config('lock_timeout', '5s', true)` (`rows.ts:161`) is the first statement after `begin isolation level read committed` and ends with its `commit` or `rollback`; the session of the reserved platform lane keeps no limit. All three changes (`copying`, `read_only`, `switching`) are now a transaction of their own; `switching` was one bare statement before. |
| What it bounds | Each lock wait of the update by itself: the row of the move, and the target's row in `platform.databases` (`for share` in the `exists`). So 5 s per lock, 10 s at the very most, not 5 s in all (N5). |
| A state written and reported as not written | No. `row_locked` is made only from SQLSTATE `55P03` (`rows.ts:170-174`), which the server answers for a statement of that transaction; the transaction is aborted by it and is rolled back. A lost connection at `commit` is no `55P03`: it is thrown on as it is, and the callers load the row again, as before. `MoveStateError` comes after an update that matched nothing. |
| A tenant left read-only | No. Into `copying` and `read_only` the source is not shut yet (`window.ts:230-256`: `inWindow` is taken back, `later(row_locked)`). Into `switching` the tenant is read-only: `closeWindow` catches (`window.ts:315-320`), `giveUp` opens the source first and commits that, then writes `ready` with `error = row_locked`; the run answers `next: 'window'`. A process that dies inside the 5 s leaves `verifying`, which the next run takes up as before. |
| What still waits without a limit | `giveUp`'s own `setState(… 'ready')` and every other update of the move's row (`verifying`, cursor, stats). When it is the row of the move that somebody holds, the window is given up after 5 s, the source is open, and the run then waits on that row; the tenant works, the alert `runner_gone` follows after 5 minutes. The report says so; I agree that it can stay. |

The beat runs its look or its `saveStats` on the same lane; inside the new transaction both only
queue behind it or become part of it, and neither takes a lock the limit could break. No finding.

## 2. `askWhyToStop` (`packages/db/src/copy/clean.ts:78-92`, `copy/move.ts:778, 884-893`)

It is asked at each `commit` of a guarded lane and at each beat (10 s) outside a window. `away` is
true only in `copying` and `ready`, and takes no lock, so it sees what is committed.

| Where | Does the run stop | How |
| --- | --- | --- |
| bulk copy, inside a table | yes, after the batch on its way (one per lane) | the look is before the commit, the commit still goes through; `copyTable` ends between batches |
| between two tables | yes | `bulk.ts:519` looks at the signal before each table; a table without rows gives no commit, then the beat does it |
| catch-up rounds, the pass, the pause between rounds | yes | all take `copySignal` (`oneRound` by default, `stayReady` and `onlinePass` through `within`); the throw is the signal's own reason, which `run` knows (`move.ts:807`) and the next turn ends with `later(database_not_active)` (`move.ts:778`); the pause ends with the signal |
| `ready` and due for its window | yes, no window opens | `closed` is looked at before `turnOf` |
| in the window (`read_only`, `verifying`) | no, by design | `away` is false there, and the beat does not look in a window. The final round and the verification go on writing the target; the change into `switching` refuses (`database_not_active`), the source opens, the move is `ready`. After that `switchOver`'s look and the route's guard stand as before. |

An abort asked for after the target was closed still wins: `isGivenUp` of the row is looked at
before `closed`. `later` answers `again: false`, so the run ends and does not spin on its aborted
signal. The window case costs the tenant the rest of one window and sends the rows of one final
round into a closed database; it is bounded by the window and I make no finding of it (N6 is the
wording only).

## 3. Migration 3032 and `IN_MOVE`

Right. The trigger refuses `retired` and `preparing` (`3032_…sql:24`), also from `disabled`: the
condition is on `new.state` alone. Nothing of F45 is lost by it: a removal needs `retired`, a move
fills only a target that `takesTenantSql` accepts, and `removeDatabase` asks for an open move
itself. `IN_MOVE` is gone from `packages/server-admin/src/procedures/databases.ts`, and rightly:
the staff contract takes `active`, `draining`, `disabled` only (`contract.ts:1894`), so no staff
call can meet the trigger any more; the contract's text is main's again. `setDatabase` keeps the
sentence for the operator's command, now true before and after the switch (N3). The frozen files
are untouched by this commit.

## 4. The runbook section and TS6D-F5

**The section is right** in every sentence I could hold against the code, with four remarks
(N7 to N9, and the alert). Checked: a `scheduled` move ends at once (`requestAbort`); an abort
opens the source before it asks the target, and a target that is away does not keep it
(`clean.ts:256-282`); a disabled target that answers is emptied and the move ends `aborted` (new
case); `switching` cannot be given up (`BEFORE_SWITCH`) and is tried without an end
(`move.ts:791-801`, case "the target away in the switch: tried until it is back"); a disabled source
is cleaned when it answers (new case); nothing is removed from the old copy while the target does
not say `active` (`clean.ts:343-347`); `db:online` refuses for the whole platform while any move is
between `copying` and `switching` (`online.ts:107-114`, `move-guard.ts:29-35`), which an abort that
cannot end does not leave.

**F5 is stated right, but `medium` holds only while no move runs on a production platform.** What
the open move costs is not the one workspace: every new online step of the platform is refused,
the workspace cannot be deleted (an erasure that is asked for waits without an end), a critical
alert stays open, and the runbook rightly forbids the only thing left, a change of the row by hand.

**Is "lost in `switching` keeps the tenant read-only" acceptable?** For this merge, yes: no row is
lost, no tenant meets another, the alert comes within 5 minutes (`error = connection_lost`, rule
`database_move_failed`), and the state lasts for four statements on the target and one transaction
on the platform. For the track's end, not as it stands: the section ends in "call a developer"
and there is nothing written that the developer may do.

**Can the engine go back by itself?** Partly, and safely, under two proofs.

1. *The route is not changed.* Provable on the platform alone: `changeRoute` writes the route and
   `switched` in one transaction on the lane that holds the run's lock (`switch.ts:101-141`), and a
   second run gets that lock only after the first backend has ended. So a run that holds the lock
   and reads, in one statement, `m.state = 'switching'` and `t.database_id = m.from_database_id`
   knows that no switch was committed and that none is on its way.
2. *The target does not serve.* Not provable today without the target. Of the parts of
   `switchOver` before the route, `sequences` and `epoch` may be done twice and change nothing a
   tenant sees; `target active` (`switch.ts:165-166`) is the one that counts. While the target's
   hosting row is `incoming`, going back needs nothing from the target: it is what `read_only` and
   `verifying` already do (`move.ts:682-686`). Once it may be `active`, opening the source without
   reaching the target breaks "never both sides are" (`window.ts`, `giveUp`), and the route would be
   the only wall left; I would not let the engine do that by itself. Two things in the code count
   on `incoming` afterwards: an abort stops with `not_hosted` for a target that is `active`
   (`clean.ts:236, 273`), and `prepare` would store that `active` as `targetHostingBefore`
   (`move.ts:391-394`), which a later abort puts back.

So the whole of the exposure can be cut down to one statement:

- **R1 (required before the track's end, or before the first move on a production platform,
  whichever is first): the command of F5.** On the operator's word, for a database that is
  `disabled` only, with an audit line: (a) before the switch, a move that is being given up and
  whose source is open ends `aborted` without emptying the target; (b) after the switch, a move
  whose source is lost ends `done` without emptying it; (c) in `switching`, only together with
  proof 1 in the statement that changes the state, and then as (a). In each case the database can
  from then on only be `retired` (never `active` or `draining` again: it may hold a copy, and in
  (c) an `active` hosting row, of a tenant that lives elsewhere); the removal's own look at
  `hosting.tenants` (`create.ts:775-825`) is then met with `--project-gone`. Cases: each of (a) to
  (c) with a target that does not answer; refused for a database that is not `disabled`; refused in
  `switching` when the route already names the target; `db:online` runs again afterwards.
- **R2 (required with R1, small): a mark before `target active`.** The run stores on the platform
  (for example `stats.targetOpening`) that it is about to open the target, before it asks the
  target; `switchOver` looks at the platform before it opens its lanes (`switch.ts:146` opens them
  first today, so a target that is away hides the look of `switch.ts:154-161`). Without the mark
  and with proof 1, a target that does not answer gives the window up as in `verifying`: the
  source opens, the move is `ready`. With the mark, as today, until R1 (c). The existing case
  "the target away in the switch: tried until it is back" stops at `epoch`, before the mark: its
  expectation changes to a window given up, and a new case at `target active` keeps today's
  behaviour; say so in the report when it is done.

Neither belongs in this merge.

## Findings

**S2 (SHOULD, a case is missing).** `packages/db/test/copy/target-in-service.test.ts`: the only case
for `askWhyToStop` ends a bulk copy at a commit. Nothing holds the beat, nor a run that is `ready`
and waits for its window, which is where a move spends its days. Take `look` out of `beating`
(`move.ts:741-743`) and every case stays green, while such a run would go on with its rounds into
a disabled target until the next run. To be proven, in the group "a run whose target is closed
after its checks" (names as in the file; `setMove` is imported there):

```ts
it('ends a run that waits for its window, at the next beat', async () => {
  const { moveId, tenantId } = await plantReady(multi.env);
  await setMove(multi.env, moveId, `window_at = now() + interval '2 days'`);
  let pauses = 0;
  const sleep = async (): Promise<void> => {
    pauses += 1;
    if (pauses > 1) throw new Error('the run went on after its target was disabled');
    setB(`state = 'disabled'`);
    // Long enough for two beats.
    await new Promise((done) => setTimeout(done, 400));
  };
  const run = await turn(moveId, { wait: true, sleep }, { beatMs: 100 });
  expect(run).toMatchObject({ state: 'ready', next: 'round', error: 'database_not_active', ended: null });
  expect(await hostedAt(multi.env, tenantId)).toEqual([null, 'incoming']);
});
```

Red with `askIfGivenUp` back in `look`, or with `look()` taken out of `beating`. Should
`plantReady` leave a notice that keeps the first turn from its round, set the window with the
helper the file's other cases use; the point is the pause of `ready`.

**N5 (NIT).** `rows.ts:105-109`, `docs/ARCHITECTURE.md:782`, `docs/DECISIONS.md` (the line of the
5 s): "5 s at most" is per lock. The update waits for the move's row and then for the target's, so
a window can wait 10 s before it is given up. Say "5 s for each of the two rows".

**N6 (NIT).** `clean.ts:73-77` and RUNBOOK 4273 ("From then on nothing more is copied there"): a
batch that is on its way is still committed, one per lane, and a window that is open goes on to
its end. The report's table says it; the comment and the runbook should.

**N7 (NIT).** RUNBOOK 4273 and 4279: "set it `disabled`" is refused with `DATABASE_IN_USE` when
other workspaces live in that database, which is the usual case for the old, shared one. Say that
step 1 is left out then, that step 2 needs no step 1, and that such a database is its own
incident ("Restore a backup or a point in time").

**N8 (NIT).** RUNBOOK 4281: "the cleaning does not begin while the new database does not answer"
is true of the rows, but the state is written first (`clean.ts:333-336`, then the look at the
target at 343): `pnpm db:move list` shows `cleaning` for an old copy that is whole and is the only
good one. Say so in the sentence; better, ask the target before `cleaning` is stored, with R1.

**N9 (NIT).** RUNBOOK 4283-4287, "What stays": add that the alert `database_move_failed` stays open
for that move, and that an erasure of the workspace waits with it. And the sentence of "Retire and
remove a database" that this commit extends is TS6B's own; the addition reads as well as a
sentence after it.

## Earlier findings

| Finding | State |
| --- | --- |
| S1 (`disabled` refused, no way out) | closed: repair (a), `3032_…sql:24`, with the runbook section; what is left is F5, R1 and R2 |
| N1 (no case for a marked row in the preflight) | closed: `stateForMoveSql` in one place (`move-rules.ts:18-24`), the cases "copies nothing in a later run while it is under removal / removed" |
| N2 (`open_move` for a marked target) | closed: `factsOf` reads `stateForMoveSql`; both looks of "writes no move to a target that is …" now assert `['target_not_active']` |
| N3 (the sentence of `setDatabase`) | closed: `registry-write.ts:634-640`, asserted word for word |
| N4 (the old copy after an erasure) | closed as a note: `clean.ts:7-10`, RUNBOOK 4291 |
| the open question of the first reading (no `lock_timeout` on the target's row) | closed: point 1 |

## To be seen green, and red

Green: everything of the list above ("To be seen green before this counts"), with these of this
commit named: in `target-in-service.test.ts` "ends a copy that runs, and the move can still be
given up", "gives its window up after 5 s when somebody holds the row of the target", "a source
that is disabled after the switch", "can leave the work while the move is %s, and is not removed
from there"; in `packages/server-admin/test/databases.test.ts` "disables a database that an open
move names, on either side"; the whole of `copy/rows.test.ts`, `copy/window.test.ts`,
`copy/switch.test.ts` and `copy/clean.test.ts` (the change into `switching` is a transaction now);
`packages/server-admin/test/databases/alert-rules.test.ts` (the list of codes has `row_locked`).

Red, one guard out at a time:

| Taken out | Must go red |
| --- | --- |
| `set_config('lock_timeout', …)` in `rows.ts:161` | "gives its window up after 5 s …" (it ends `switched` after the holder's 15 s) |
| the mapping of `55P03` in `rows.ts:174` | the same case (the run throws instead of `row_locked`) |
| `away` in `askWhyToStop` (`clean.ts:84-86`) | "ends a copy that runs …"; the case of S2 |
| `look()` in `beating` (`move.ts:742`) | the case of S2 only |
| `closed` in `run` (`move.ts:778-781`) | "ends a copy that runs …" (the run goes on copying) |
| `disabled` back in the list of `3032` | "can leave the work …", the case of `databases.test.ts` |
| `stateForMoveSql` replaced by the bare state in `preflight.ts:570` and `move-schedule.ts:142` | the marked and the removed target of "copies nothing in a later run" and of "writes no move" |

## Frozen contract files changed by this commit

None (`docs/contracts/**`, `packages/*/test/contract/**` and `tools/contract-frozen.json` are the
same at 3bfb9825a9 and 1f05fa8f7e).

## Not checked

- Anything a run shows; the 5 s case and the case of S2 depend on timing and are the first to try.
- That `platform_api.database_endpoint` hands out the credential of a `disabled` database: the two
  new cases that empty a disabled database prove it when they are green; I did not read the function.
- That `pnpm db:move abort` runs the move after it stored the wish, and the words it prints when
  the target does not answer: read in an earlier step, not again here.
- "A database whose address stands in variables is still visited" (RUNBOOK 4273): taken from
  `tenantDatabaseIds`, not followed through every command.
- `pnpm jobs:rebuild --tenant` with `--staff`: the runbook of main names it; its code was not read.
- `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md` beyond the changed lines.
