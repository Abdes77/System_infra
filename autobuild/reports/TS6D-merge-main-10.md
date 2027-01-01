STATUS: BLOCKED

Merge of `origin/main` 20ffb91152 (bundle 22, with track TS6B) into the track at 56ce363388, on 1 January 2027 (UTC).
Three commits: `TS6D: merge main 20ffb91152` (fa70be6e80) holds only the merge; `TS6D: what main 20ffb91152 needs beside a move` (3bfb9825a9) holds the rest; `TS6D: what the review of the merge asked for` holds the
repairs of the independent reading (approved without a MUST: S1, N1 to N4 and its open question) and this report.

**Blocked only by the machine.** Everything is written and nothing has run: no test, typecheck, lint, check, migration or KPI of the three commits, because another run on this machine counts. Where this report
says that something holds, it was read, not measured. The status becomes DONE when the commands at the end have passed.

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

"Red without" is by reading; to be tried when the machine is free. No older test was changed in the second or third commit.

## Main 07ecfa14fa

Merged after TS6DS14L, in two commits: `fe7b5a9f46` the merge alone, then what it needs beside a move. Nothing has run.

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

**New test.** "in the window of a move a mail that is being taken in is waited for, on the last attempt too" (`packages/server/test/workflows/email-unconfirmed.test.ts`). Red without the question (by reading): `SenderPendingError` and `done`
instead of two `TenantMovingError`.

**To run in addition** (not run yet):

- `vitest run packages/server/test/workflows/email-unconfirmed.test.ts packages/server/test/inbox/ai/cannot-answer.test.ts packages/server/test/inbox/leads/job.test.ts packages/server/test/auth packages/server/test/hosting`
- `vitest run packages/server-admin/test/{auth,fleet,lifecycle,staff-roles,databases}`
- `vitest run packages/server/test/inbox-eval packages/server/test/advertising/transport packages/ai-evals packages/config packages/workflow tools/staff`
- `playwright test e2e/admin/signin.spec.ts`
- red, the line with `assertTenantWritable` taken out of `unconfirmed.ts`: the new case
- `pnpm install` first: `packages/server` has three new workspace packages (dev)
- a scratch template or a database made before this merge lacks `1290`: `pnpm db:migrate` or make it anew

## Commands

None has run yet. To run, in this order:

| Command | Result |
| --- | --- |
| `pnpm db:setup`, `pnpm db:migrate` | not run yet |
| `vitest run packages/db/test/copy/target-in-service.test.ts packages/db/test/copy/archive-beside-move.test.ts packages/server-admin/test/databases.test.ts`; `ERP_SLOW_TESTS=1` `packages/db/test/hosts/remove.slow.test.ts` | not run yet |
| red, `join platform.databases d ... takesTenantSql` and `for share of d` taken out of `move-schedule.ts`: "the schedule of a move" | not run yet |
| red, only `for share of d` taken out: "that is not committed yet holds a retiring of the target back" | not run yet |
| red, `whileActive` taken out of `copy/rows.ts`: "a change of state" (16 refusals, 4 waits) | not run yet |
| red, `targetAway` taken out of `copy/move.ts`: "begins no copy …"; `putOff` without `TARGET_NOT_ACTIVE` in `copy/window.ts`: "opens no window" | not run yet |
| red, `stateForMoveSql` replaced by the bare state in `preflight.ts` and in `move-schedule.ts`: the marked and the removed target of "copies nothing in a later run" and of "writes no move" | not run yet |
| red, `askWhyToStop` without its `away`: "ends a copy that runs" | not run yet |
| red, `set_config('lock_timeout', …)` taken out of `setState`: "gives its window up after 5 s" | not run yet |
| red, the trigger of `3032` taken out: "a database that a move names"; `disabled` put back into its list: "can leave the work", and the case of `databases.test.ts` | not run yet |
| red, the look for an open move taken out of `removeDatabase`: the 3 cases of `remove.slow.test.ts` | not run yet |
| red, the restart of an archive run keeps `cursor.tenant`: the first case of N6 | not run yet |
| `vitest run packages/db` | not run yet |
| `vitest run packages/server-admin packages/api-contract-admin packages/jobs` | not run yet |
| `vitest run packages/server/test/{inbox,schedule,hosting,portal,scim,sso,images,online,limits,jobs,assistant,notifications,share,csv,billing-stage}` | not run yet |
| `vitest run packages/server/test/isolation` | not run yet |
| `vitest run packages/server/test/{procedures,files,request-path,workflows,workspace,ai,export,advertising}` | not run yet |
| `vitest run` on every other folder of `packages/server/test` (with `personal`, `print`, `reports`) | not run yet |
| `vitest run tools apps/admin packages/{i18n,module-registry,permissions,config,scheduling}` | not run yet |
| `vitest run packages/{records,blocks,ui,runtime} apps/client` | not run yet |
| `vitest run` on every other package | not run yet |
| slow, one at a time: `delete-all`, `logs-switch`, `archive-drop`, `stack` | not run yet |
| slow: `packages/db/test/{dated,lifecycle}`, `dated-parts`, `purge-all`, `tenant-work`, `export-full`, `packages/server-admin/test/lifecycle/archive.slow.test.ts` | not run yet |
| slow, new from main: `packages/db/test/hosts`, `packages/db/test/migrate`, `packages/db/test/regions`, `packages/db/test/registry`, `packages/db/test/generated/registry.slow.test.ts`, `packages/server-admin/test/fleet/registry-rows.slow.test.ts`, `tools/db/create.slow.test.ts`, `tools/neon-mock`, `tools/standby/test/migrate-all.slow.test.ts` | not run yet |
| `ERP_CONTRACT=1 vitest run` on the contract folders of `db`, `records`, `permissions`, `server`, `api-contract-admin`, and `isolation/{inbox,hosting-move,tenant-restore}` | not run yet |
| `playwright test e2e/a11y/{client,scan}.spec.ts`; `e2e/admin/tenants.spec.ts` | not run yet |
| `pnpm kpi:k1 --gate` | not run yet |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | not run yet |
| `node tools/checks/frozen.mjs --reviewed`; `node tools/checks/findings.mjs --report --write` | not run yet |
| `pnpm kpi:move` (`KDB5` to `KDB7`) | not run yet |

Done by reading or a small script, without the project's tools: no conflict marker, `git diff --check` clean, both locale files are the union of the two sides, each frozen hash equals its file, every named import of a changed file exists, the edited files parse.

## Deviations

- The status line is `BLOCKED`, not `DONE`: no command has run.
- `preparing` is refused beside `retired`, more than F45 asks: that state says nobody has used the database yet.
- A copy that runs is ended when its target is closed, for `draining` as for `disabled`: the next run would be refused anyway.
- The removal is refused and does not wait: a cleaning may be seven days away.

## Unproven

- All of the above until the commands have run.
- The third commit was not reviewed. `setState` and `askWhyToStop` should be read first.
- Why no command ends the move of a lost database: TS6D-F5, open.
- The part of F45 about a restore is for TS6E.
