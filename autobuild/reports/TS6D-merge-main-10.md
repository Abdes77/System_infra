STATUS: DONE

Merge of `origin/main` 20ffb91152 (bundle 22, with track TS6B) into the track at 56ce363388, on 1 January 2027 (UTC).
Three commits: `TS6D: merge main 20ffb91152` (fa70be6e80) holds only the merge; `TS6D: what main 20ffb91152 needs beside a move` (3bfb9825a9) holds the rest; `TS6D: what the review of the merge asked for` holds the
repairs of the independent reading (approved without a MUST: S1, N1 to N4 and its open question) and this report.

**Measured on 1 January 2027 (UTC)**, together with TS6DS14L, on 74001feaed; the numbers are under "Commands". What was red on the way, and the one change of product code after the readings, stand in `autobuild/reports/TS6DS14L.md`.

## First commit: conflicts (31 files)

| File | Resolved |
| --- | --- |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines first, this track's last; the merge's own `CONTRACT` line for `docs/contracts/tenancy.md` names parents no earlier line has |
| `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md` | the sections of both |
| `autobuild/kpi.json` | main's readings, ours for `KDB5` to `KDB7`; K1 is to be measured again |
| `tools/contract-frozen.json` | the entries of both; each hash was compared with its file |
| `package.json`, `packages/i18n/src/init.ts`, `packages/i18n/test/i18n.test.ts`, both locale files | the union; `databases.read` has one description for both uses |
| `packages/api-contract-admin/src/roles.ts` and its contract test, `packages/server-admin/test/coverage.test.ts` | the permissions of both; `databases.read` stood in both lists and is there once |
| `packages/db/src/migrate.ts`, `generated/apply.ts`, `online.ts`, `logs-switch.ts`, `archive-drop.ts` | both, see below |
| `tools/db/{feed-reset,logs,storage}.mjs` | both: main's walk over every database, and our tool lock and refusals beside a move for each of them |
| `packages/server-admin/src/lifecycle/export.ts`, `procedures/delete.ts`, `experiments/walk.ts` | both: main's databases and regions, our refusals and waits |
| `packages/server/src/print/outputs.ts`, `packages/server/src/reports/export.ts` | both: main's new outputs, and our rule that a refusal of the database is thrown on |
| `packages/db/test/write-path/exports.test.ts`, `packages/server-admin/test/tenant-access/logged.test.ts`, `packages/server/test/billing-stage/matrix.test.ts` | the lists of both |

Joined without a conflict, and repaired in the same commit because the two sides did not fit: `packages/db/src/create.ts` (main's `onWait` of `withTryLock` is our `onBusy`, which is called at each try: the caller is
still told once), `tools/seed/platform.test.ts` and `packages/db/test/platform/staff-roles.test.ts` (`databases.read` once).

### What each side guards, and why the joined order is right

- **The migration lock (`migrate.ts`).** Ours: whoever wants it takes the waiting lock first, so no new window opens before it has had its turn. Main: `db:migrate --all` waits for one database only so
  long and then goes to the next. `withMigrationLock` has that limit now as an optional argument. A run that gives up lets go of the waiting lock too, so it keeps no window out.
- **The generated tables (`generated/apply.ts`).** Main walks over every database of the registry and compares each one's own id. Ours looks again, under the lock, whether a tenant is being moved. The walk
  takes the lock of one database, does its work and gives the lock back before it goes to the next.
- **The drop of an archived month (`archive-drop.ts`).** The order stays deletions, moves, files, moves again, mark, drop; main's databases of the registry and its check of the own id come before all of them.

**No ring of locks.** The orders, from the outside to the inside:

| Who | Takes, in this order |
| --- | --- |
| a creation (`db:create`) | `erp:db-create:<id>`, then the lock of the server's roles, then waiting and migration lock of the new database |
| a removal | `erp:db-create:<id>`, then rows of the platform database in short statements; its last transaction writes the row of a `retired` database, which no open move names |
| `db:migrate`, the generated phase, `repair-5984` | waiting lock, then migration lock, of one database at a time |
| a move | `erp:move:<id>`, `erp:online:meta`, the tool lock of the tenant, then the migration lock of both databases (shared, try-locks only), then the hosting lock of the tenant |

A ring needs a holder of a migration lock that waits for `erp:db-create`, or a move that waits for it. Neither exists, and this merge adds none: that is why F45 was not solved with that lock.
A move never waits for a migration lock while it holds another one, and opens no window while somebody waits for it.

## Second and third commit

### a. TS6B-F45: a move and the life of its databases

| Where | Guard |
| --- | --- |
| planning (`move-schedule.ts`) | the insert joins the target's row: `active`, no mark `removing`, no `removed_ref`; the row is locked `for share`. Otherwise no row is written and the answer is `target_not_active` |
| the bulk copy's begin, the window, the switch (`copy/rows.ts`, `writeState`) | the update into `copying`, `read_only` and `switching` has the same condition and the same lock; otherwise `database_not_active`, and nothing is written |
| each resumed run (`copy/preflight.ts`) | the look at the start of a run counts a marked row as `retired`; a copy of more than one run stands still with `database_state` |
| a run that copies just now (`copy/move.ts`, `askWhyToStop` in `copy/clean.ts`) | looks at the target with `abort_requested`, at each commit on the target and at each beat, and ends with `database_not_active` (third commit) |
| the route's update (`copy/switch.ts`) | as before: the trigger `tenants_route_guard` looks at the state in that update. A marked row is always `retired` (`databases_state_guard`) |
| the other direction (migration `3032`) | trigger `databases_state_move_guard`: a database that an open move names, as source or target, is not set to `retired` or `preparing`, whoever asks, from `disabled` either: `DATABASE_IN_MOVE`. `draining` and `disabled` are free |
| the removal (`create.ts`) | asks for an open move itself, for a row that was `retired` before `3032`: `database <id> belongs to the open move <move> (<state>); nothing was dropped` |

Between the look and the write nothing can slip through: a move locks the target's row `for share`, a change of its state locks it as well, so the second one waits and then sees what the first wrote.
A move that is refused in the statement puts itself off; a window is given up and the source opens again. `pnpm db:databases set` says the refusal in words that fit before and after the switch (N3). The staff
page offers neither `retired` nor `preparing`, so `databases.update` has no new answer and its contract is that of main.

"Drain to the end" has no command of its own in main: it is `draining`, which moves the tenants out, and then `retired`, which now waits for the cleaning of the last move.

**S1: a database that is `disabled` during a move** (third commit; the first version of `3032` refused it, and a lost database would have held up every command over all databases).

| When | What happens |
| --- | --- |
| target, a run is copying | at its next commit on the target the run ends with `database_not_active`; at most the batch on its way arrives |
| target, the next run | `database_state`, nothing copied, the cursor unchanged; a move that is only `scheduled` ends `failed` |
| target, the window | not opened (`database_not_active`), or given up before or at the switch: the source opens again |
| target, abort | a target that answers is emptied and the move ends `aborted`; one that does not: the source is opened first, the abort stays stored and the move stays open |
| source, before the switch | not possible: `DATABASE_IN_USE` |
| source, after the switch | the cleaning goes on when it answers; else the old copy and the move stay |

The tenant keeps its source in each of these cases but one, which is older than this merge: a target that is lost in the state `switching` keeps the tenant read-only until it answers. That, and that no command ends a
move whose database is lost for good, is in `docs/RUNBOOK.md` ("A database is lost while a workspace moves") and is finding TS6D-F5. What an open move blocks is wider than the removal: `pnpm db:online` refuses every new
step for the whole platform while a move is between `copying` and `switching`, so disabling alone does not free the online steps.

**The open question: a `lock_timeout` on the wait for the target's row.** There was none: the platform lane is opened by `openPlatformLane` (`packages/db/src/copy/open.ts`), by `connect` of `packages/db/src/migrate.ts`, which sets none, and
`writeState` ran into `switching` outside any transaction, with the tenant read-only. Only the change of the route had its 5 s (`copy/switch.ts`, `changeRoute`). Now `setState` (`copy/rows.ts`, `ROW_LOCK`) writes `copying`,
`read_only` and `switching` in a transaction with `lock_timeout` 5 s; past it the answer is `row_locked` and the window is given up. Still without a limit: the updates of the move's own row (`verifying`, the saved cursor,
the end of a window). They waited so before; only the staff procedures and the commands for a move lock that row, in short transactions.

### b. TS6B-F34: confirmed, no repair

`movedAway` (`generated/apply.ts`) reads the tenant's open move and its `database_id` again before each item, under the migration lock that keeps a window out. Test: "looks again under the lock whether a
tenant is being moved: its items wait, those of another tenant run" (`packages/db/test/generated/apply.test.ts`); for the parity tables `packages/db/test/generated/parity.test.ts`.

### c. TS6B-F33: confirmed, no repair

`purgeTenantBatch` is called by `lifecycle/delete.ts` (the deletion of a tenant) and by nothing else outside tests. `copy/purge.ts` is unchanged: one call of `tenant_fn.purge_tenant_batch`.

### d. Main's news beside a move

| Object or work | Rule |
| --- | --- |
| `tenant.personal_pages` (4730) | **new policy**: `append` by `id` and `updated_at`. A page put in another place moves its neighbours without a time, and a removed one is deleted: both are found by the check in the window |
| tenant migration 3011 (`queue_figures`) | a function on the queue of a database, no table |
| `platform.database_versions`, `database_checks` and the columns of `platform.databases` | platform, no tenant rows |
| `personal.pages.*` | through `commitChange`: in a window `TENANT_MOVING`, like every other write; `hosting-move.test.ts` calls every procedure |
| `automations/queue-results.ts` | a tenant that is refused is passed over, the others get their turn; the next pass brings it |
| `experiments/walk.ts`, `lifecycle/export.ts`, archive and reopen over databases of the registry | joined, with our refusals |
| `db:create`, `db:databases`, `db:versions`, the host adapters, the role check | open no tenant rows |
| `db:feed-reset`, `db:logs`, `db:storage` | walk over databases and ask for a move in each, as before in one |

Isolation entries of the new procedures, jobs and the table come from main. No new code needs a text in the staff app: it shows none for `DATABASE_IN_USE` either.

**What an operator has to know** (`docs/RUNBOOK.md`, "Retire and remove a database"): a database that a workspace has left is retired after the move is cleaned, seven days after its switch. Until then it stays `draining` or `disabled`.

### The two small ones

- N6: two cases in `archive-beside-move.test.ts`: a run that starts again lets go of the switched tenant it named, and the drop waits for it itself; a run that goes on counts the tenant anew, and its cleaning waits.
- N7: the comment in `reply/unsent.ts`: no code ends a window by the clock; five minutes are the target `KDB6`.

### New tests

| Test | Red without |
| --- | --- |
| `packages/db/test/copy/target-in-service.test.ts` (new): the schedule, the four changes of state and whole runs against a target that is draining, disabled, marked or removed; also against a change that is not committed yet | the condition in the statement |
| the same: later runs against each of these (N1); the schedule answers `target_not_active` for each (N2) | `stateForMoveSql` in the look |
| the same: "ends a copy that runs, and the move can still be given up" (disabled; nothing lost, nothing left in the target) | `askWhyToStop` |
| the same: "gives its window up after 5 s when somebody holds the row of the target" | `ROW_LOCK` |
| the same: "a source that is disabled after the switch" | none: it holds down what the code does |
| the same: every open state, both sides, two roles: not `retired` nor `preparing`; can be `disabled`, and is not retired from there; retired after `done`, `aborted`, `failed` | migration `3032` |
| `packages/db/test/hosts/remove.slow.test.ts`, "an open move …, also with the mark of an earlier run" (3) | the look in `removeDatabase` |
| `packages/server-admin/test/databases.test.ts`, "disables a database that an open move names, on either side" | red with `disabled` in the trigger's list |
| `archive-beside-move.test.ts`, N6 (2) | none: they hold down what the code does |

"Red without" was tried for each, see "Commands". No older test was changed in the second or third commit.

## Main 07ecfa14fa

Merged after TS6DS14L, in two commits: `fe7b5a9f46` the merge alone, then what it needs beside a move. Measured, see "Commands".

**Conflicts (5 files).** FINDINGS, DECISIONS and KPI_LOG: main's lines first, this track's last, no line lost on either side.
`lifecycle/alert-rules.test.ts`: 31 fleet rules (28 before; main adds `staff_not_enrolled`, this track its two). `inbox/ai/cannot-answer.test.ts`:
61 writers (56 before; main adds 4, this track 1). The 20 other files both sides changed were joined by git; each holds main's change unaltered on top of ours.

**Main's news beside a move.**

| News | Rule |
| --- | --- |
| `workflows/unconfirmed.ts`, the sender of an `email` step | **repaired**, see below |
| the rest of the `email` step | unchanged order: the claim is a write before the first mail, so in a window nothing is sent; a step cut off by one sends with the same keys |
| `InboxAiPausedError` in the reply job and the lead job | both begin with a write (the lease, the claim), so a window refuses them before the account is asked. `waitsForDatabase` and the new cause `account` stand side by side: a refusal is never told as `account` |
| sign-in of staff (`enrol_until`, migration `1290`), `staffUsers.openEnrolment`, the alert `staff_not_enrolled` | platform rows only: no move copies, closes or refuses them, and no new entry in the policies |
| `settlingTwoFactor`, for staff and for members | writes the person and their authenticator in the sign-in store, never in a tenant; neither model is one `assertRecorded` watches, and no change of a tenant is open on these routes. A session hook that is refused after the mark was written is now settled too |
| the advertising manager's payer (`billingId`) | checks before a call; no new call and no new writer. `sendManager` has no caller outside tests yet: whoever adds one asks `assertTenantWritable` first |
| `withNewSteps` in the builder, the builder help and the templates | reads before the write that is refused as before |
| `ai:eval:inbox`, `packages/server/test/inbox-eval` | the local test database only; opens no tenant as the migrator, so no entry in `migrator-writers.test.ts` |
| new jobs, new tenant tables | none |

**The repair.** With `sendToUnconfirmed: false` a step waits while the mail that proves an address is being taken in, and its last attempt leaves the address out. In a window no mail is taken in, but the step only reads up to there, so it
was not refused: it used its attempts, and the last one could leave the address out for good. Now it asks `assertTenantWritable` first, and the runner lets it wait without an attempt.
Still open: a step that had already come to its last attempt before the window can run again right after it, before the mail is taken in, and then leaves the address out, as it does without a move.

**New test.** "in the window of a move a mail that is being taken in is waited for, on the last attempt too" (`packages/server/test/workflows/email-unconfirmed.test.ts`). Red without the question (seen, M17): `SenderPendingError` and `done`
instead of two `TenantMovingError`.

## Commands

GitHub's run 53077208348 on 127ce7441a held the normal suite: static, browser, e2e, portal and second-factor green, and of the eight shards four green; the red cases of the other four (1, 3, 21 and 9) are repaired and green here. The whole suite was
not run again on the last commit: that is the coordinator's.

| Command | Result |
| --- | --- |
| `pnpm db:setup`, `pnpm db:migrate` | exit 0, 12 files applied |
| `packages/db`, `tools/db`, `tools/neon-mock`, `tools/standby` with the slow files (holds `target-in-service`, `archive-beside-move`, `hosts`, `migrate`, `regions`, `registry`, `generated`, `dated`, `lifecycle`, `dated-parts`, `purge-all`, `tenant-work`, `create.slow`, `migrate-all.slow`) | 344 files, 7,620 cases, 0 red |
| slow, one at a time: `delete-all` 1, `logs-switch` 5, `archive-drop` 13, `stack` 5, 3 and 14 cases | 0 red |
| slow: `dated`, `lifecycle`, `dated-parts`, `tenant-work`, `export-full`, `server-admin/test/lifecycle/archive.slow` | 24 files, 137 cases, 0 red |
| `server-admin/test/fleet/registry-rows.slow` | 3 red at first (our `databaseId` in the source of an export), green after the expectation names it |
| `server-admin/test/{auth,fleet,staff-roles,databases}`, `databases`, `moves`, `coverage`, `api-contract-admin`, `tools/seed/platform` | 21 red in `alert-rules`, green after the repair; the rest green at once |
| `server/test/{auth,hosting}`, `isolation/hosting-move`, `workflows/email-unconfirmed`, `inbox/ai/cannot-answer`, `inbox/leads/job`, `server-admin/test/lifecycle` | 85 files, 1,688 green, 1 red (`email-unconfirmed`), green after the repair |
| contract folders and `isolation/{inbox,hosting-move,tenant-restore}` (`ERP_CONTRACT=1`) | 46 files, 4,126 cases, 0 red |
| `packages/server`, the other packages, `apps/**`, browser suites | GitHub, as above; `e2e/a11y`, `e2e/admin` in its jobs `browser` and `e2e` |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks in 5,063 cases; 168 of 168 tenant tables, 375 of 375 procedures, 86 of 86 jobs |
| `pnpm kpi:move --gate --records 20000` | exit 0: KDB5 0 differing of 181,116 rows, 0 of 2,308 stored writes lost or wrong; KDB6 read-only for 1.2 s of at most 60 s; KDB7 0 failed of 5,080 requests of the other tenants; `autobuild/kpi.json` put back after it |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| `node tools/checks/frozen.mjs`, `--reviewed` | exit 0 each |

Red runs, one guard out at a time, each put back; "run, red" counts the cases of the names that were run:

| | Taken out | Cases run, red | The named case red |
| --- | --- | --- | --- |
| M01 | the join of the target and `for share of d` in `move-schedule.ts` | 6, 6 | yes |
| M02 | only `for share of d` | 6, 2 | yes |
| M03 | `whileActive` in `copy/rows.ts` | 20, 20 | yes |
| M04 | `targetAway` in `copy/move.ts` | 10, 1 | yes |
| M05 | `TARGET_NOT_ACTIVE` in `putOff` (`window.ts`) | 10, 1 | yes |
| M06 | `stateForMoveSql` in `preflight.ts` | 16, 2 | yes |
| M07 | `stateForMoveSql` in `move-schedule.ts` | 6, 2 | yes |
| M08 | `away` in `askWhyToStop` | 10, 2 | yes |
| M09 | `set_config('lock_timeout', …)` in `setState` | 1, 1 | yes |
| M10 | the mapping of `55P03` in `setState` | 1, 1 | yes |
| M11 | `closed` in `run` | 10, 2 | yes |
| M12 | the trigger of 3032 | 20, 16 | yes |
| M13 | `disabled` back in the list of 3032 | 20, 8 | yes |
| M14 | the same, staff procedure | 1, 1 | yes |
| M15 | the look for an open move in `removeDatabase` | 3, 3 | yes |
| M16 | the restart of an archive run keeps `cursor.tenant` (`archive.ts`) | 2, 1 | yes |
| M17 | `assertTenantWritable` in `unconfirmed.ts` | 13, 1 | yes |

`IN_MOVE` in the staff procedure is gone since the staff page offers neither state, so it has no red run of its own; M14 is its successor.

## Deviations

- `preparing` is refused beside `retired`, more than F45 asks: that state says nobody has used the database yet.
- A copy that runs is ended when its target is closed, for `draining` as for `disabled`: the next run would be refused anyway.
- The removal is refused and does not wait: a cleaning may be seven days away.

## Unproven

- The whole suite on the last commit: the coordinator's run.
- The part of F45 about a restore is for TS6E.
