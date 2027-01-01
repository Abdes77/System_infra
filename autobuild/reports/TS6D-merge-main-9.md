STATUS: DONE

Merge of `origin/main` 2efc83bb8f into the track at 7003c29280, on 31 December 2026 (UTC).
Two commits: `TS6D: merge main 2efc83bb8f` (04d7400f1d) holds only the merge; `TS6D: what main 2efc83bb8f needs beside a move` holds the rest and this report.
Every test, typecheck, lint, check and K1 ran on the second one (commands below). `KDB5` to `KDB7` are still the readings of TS6DS14: the full `pnpm kpi:move` comes after this.

## First commit: conflicts

| File | Resolved |
| --- | --- |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FINDINGS.md` | both sides, main's lines first, this track's last |
| `autobuild/kpi.json` | main's readings; K1 is measured again in the second commit |
| `tools/contract-frozen.json` | made again by `pnpm contract:record`; `docs/contracts/tenancy.md` has the clauses of both, with its `CONTRACT` line in `docs/DECISIONS.md` |
| `packages/server/src/inbox/ai/reply/job.ts` | both, see below |
| `packages/server/src/inbox/send/job.ts`, `packages/server/src/inbox/sweep.ts` | the imports of both; the bodies joined by themselves and were read |
| `packages/db/src/archive-drop.ts` | both, see below |
| `packages/server-admin/src/lifecycle/archive.ts` | our `name()` and main's `writeFile()` and `lookAtFiles()`, all kept |
| `packages/db/src/index.ts` | the exports of both |
| `tools/db/parts.mjs` | the head comment of both; the code prints the outcomes of both |

`autobuild/archive` equals `origin/main`; `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` are unchanged.

### What each side guards, and why the joined order is right

- **The answer of the AI (`reply/job.ts`).** Main: a run that fails gives its lease back; the last attempt tells staff, settles the meetings it booked and leaves its lease where
  nobody could be told, so that the sweep finds it. Ours: a run the database lets wait has not failed. So `giveUp` asks `waitsForDatabase` first: then the lease goes back and nothing
  else is written. The run comes again within half a minute as a new job; what the cut-off one booked is found by the next run, or by the sweep. An emergency, or a meeting the customer
  cancelled, is still told at once: both are true whatever the database does.
- **The send job and the sweep.** Main: claims, sent parts and messages that name a meeting. Ours: the id of a part that went out is kept and stored after the window, and whoever takes
  over a claim waits 2.5 seconds for it first. The sweep of main takes a claim over after 15 minutes; it now waits in the same way, and only when there is a message to take over.
- **The drop of an archived month (`archive-drop.ts`).** Main: no month is dropped before each of its files was found. Ours: no month is dropped while a move copies from or to its
  database. The order is deletions, moves, files, moves again (second commit), mark, drop. A run that meets rows it did not count asks for both again before it calls that a fault.
- **The copy of a month (`archive.ts`).** Main numbers the copies and starts one again that older code had begun. Ours names a tenant with a move in the row of the run before its first
  row is read. `name()` keeps main's `attempt` and `look`. A run that starts again gives up the name in its cursor, but what it has counted stays, so a move still waits for it.

## Second commit

### New tables, columns and functions

| Object | Rule for a move |
| --- | --- |
| `tenant.inbox_lead_assessments` (3630, 3633 to 3635) | `append` by `updated_at`, and every row with an unproven mark on either side: the marks are set and taken away without a time |
| `tenant.inbox_merge_suggestions` (3630) | `append` by `updated_at`; a row a merge takes away or gives a new id is found by the check in the window |
| `tenant.inbox_identity_confirmations` (3632) | `append` by `confirmed_at`; written once; a new decision deletes the old rows, which the check finds |
| `tenant.inbox_identities`, `tenant.inbox_identity_keys` (3631 `source`), `tenant.schedule_holds` (3734 `visitor_keys`) | policy unchanged; the comments name what a merge of two leads now changes without a time, for the check in the window |
| `tenant.inbox_messages` (3636 to 3638), `tenant.inbox_settings` (3630) | new columns, written with the row or with its `updated_at`; the copy takes every column of the catalog |
| 3639 | an index only |
| 3811 to 3815 | functions of the owner only (`rule_of_restore`, `restore_stage_put`, `restore_swap`), no table: each database has its own by its migrations |

### Jobs, hooks, senders and tools

| Work | In a window |
| --- | --- |
| `inbox.leads.assess` | **changed** (`leads/job.ts`): on the last attempt it noted a failed turn for a refusal; now it only throws on |
| `inbox.leads.merge` | right as it was: it goes on from its stored cursor with stored command ids |
| `inbox.media.fetch` | **changed** (`media.ts`): on the last attempt a refusal while it asked for the room counted as "no room", and the customer's file was lost |
| `inbox.reply`, after hours | **changed** (`reply/generate.ts`): on the last attempt a refusal counted as a model out of reach |
| Meetings whose message never left (`reply/unsent.ts`) | **changed**: a message taken up to send within the last ten minutes may still arrive, however long it had waited. Before, staff could be told right after a window that a customer never heard of a meeting, while the message was out and its id kept |
| `inbox.sweep` | right as it was: its errors go on. Its bounds (10 minutes for a dead lease or a conversation left alone, 15 for a claim) are longer than a window (KDB6: at most 5 minutes) and the 30 seconds after it |
| `pnpm db:parts` (`archive-drop.ts`) | **changed**: it asks for a move again after the look for the files |
| `inbox.leads.*` procedures, the visitor's booking, the chat of the website | a refusal is `TENANT_MOVING`, like every other write |
| The look at a reporting copy (`reporting.ts`) | reads only, on a connection of its own |
| Tenant restore | its lock and its refusals beside a move are those of before; a table it only compares is never written, and `guardTableRewound` leaves it out |
| The files of an archive or a deletion (`retained.ts`, `ops-store.ts`) | a file is registered only by the holder of the run's lease; a deletion passes no holder and behaves as before |
| `connection-failure.ts` | a database that gives no answer in time is now "try later" too; it is no refusal of a move, and nothing was stored |
| `tools/modules/catalogue.ts`, `tools/checks/*` | no database |
| Users of `withTryLock` and `onWait` | main brings none beside `repair-5984.ts`, which HEAD already had moved |

New procedures, jobs and tables have their isolation entries from main; K1 covers all of them.

**What an operator has to know** (`docs/RUNBOOK.md`): main leaves a month in the database while `pnpm db:parts` has no ops store to look in. The cleaning or the abort of a move whose tenant that run has
counted waits as long (`archive_run_open`). Nothing is lost.

### New tests

- `last-attempt-moving.test.ts` with `inbox-refused-worlds.ts`: the assessment of a lead, the merge of two leads, a customer's picture, each refused once at every database step of a last attempt.
- `archive-beside-move.test.ts`, "are not dropped when a move begins to copy while their files are looked for".
- `cannot-answer.test.ts`, "a last attempt the database lets wait is no model out of reach"; `unsent-meeting.test.ts`, "a message that waited long and that a run took up to send a moment ago"; three rows in `policies.test.ts`.

Tried without the repair, each is red: the assessment (4 cases), the picture (1), the drop (1), the answer after hours (1) and the message on its way (1). The merge of leads is green without any repair.

### Changed older tests

| Test | Change | Reason |
| --- | --- | --- |
| `packages/db/test/copy/archive-beside-move.test.ts` | the drop gets main's look for the files (`archiveLook`); tenants whose counts were planted are left out of it, for no slice wrote their files | since main no month is dropped without a look |
| the same, "an abort leaves the target to a running run …" | the planted count has a registered file whose years are over, taken away before the last comparison | since main a copy ends `failed` when a counted tenant has no file |
| the same, "neither names nor counts a tenant whose cleaning began …" | the planted run has its copy number (`attempt: 1`) | without one main takes it for a run of older code and starts it again |
| `packages/server-admin/test/moves.test.ts`, "… whose open move ends while the schedule waits …" | compares the count of audit rows, the moves and the answer, not the text of all moves | new with the repairs of 14b and never run until now: the case itself ends a move while it waits, which the helper took for a write of the call |

What they assert is unchanged. No limit or timeout was changed.

## Commands

| Command | Result |
| --- | --- |
| `pnpm db:setup`, `pnpm db:migrate` | exit 0 |
| `vitest run packages/db` | exit 0, 258 files, 6,158 tests |
| `vitest run packages/server-admin packages/api-contract-admin packages/jobs` | exit 1, 1 failed of 4,379 (11 skipped): the case of `moves.test.ts` above; that file after its correction: exit 0, 34 tests |
| `vitest run packages/server/test/{inbox,schedule,hosting,portal,scim,sso,images,online,limits,jobs,assistant,notifications,share,csv,billing-stage}` | exit 0, 286 files, 6,102 tests |
| `vitest run packages/server/test/isolation` | exit 0, 92 files, 5,024 tests |
| `vitest run packages/server/test/{procedures,files,request-path,workflows,workspace,ai,export,advertising}` | exit 0, 268 files, 7,902 tests, 2 skipped |
| `vitest run` on every other folder of `packages/server/test` | exit 0, 698 files (35 skipped), 18,524 tests, 71 skipped |
| `vitest run tools apps/admin packages/{i18n,module-registry,permissions,config,scheduling}` | exit 0, 485 files, 31,602 tests |
| `vitest run packages/{records,blocks,ui,runtime} apps/client` | exit 0, 555 files (1 skipped), 13,357 tests, 4 skipped |
| `vitest run` on every other package | exit 0, 1,012 files (2 skipped), 84,585 tests, 4 skipped |
| slow, one at a time (`ERP_SLOW_TESTS=1`): `delete-all`, `logs-switch`, `archive-drop`, `stack` | exit 0 each: 1, 5, 13 and 14 tests |
| slow: `packages/db/test/dated`, `dated-parts`, `purge-all`, `tenant-work`, `export-full` | exit 0, 12 files, 58 tests |
| slow: `packages/server-admin/test/lifecycle/archive.slow.test.ts` | in the last hour of December: exit 1, 2 of 5 failed (`too_recent` for November 2025): the known fault of the test's own clock at a month's end, as TS6DS14a reports it. Again after midnight UTC, unchanged: exit 0, 5 tests |
| slow, after the turn of the month: `packages/db/test/{lifecycle,dated}`, `dated-parts`, `archive-beside-move` and `packages/server-admin/test/lifecycle` | exit 1, 1 failed of 727: "creates the months from p_from …" of `dated-parts.slow.test.ts` (main's, the same there). The scratch template was made in December, so that month was there already. With a template of January: exit 0, 9 files, 55 tests (`dated-parts` and `dated`) |
| `ERP_CONTRACT=1 vitest run` on the contract folders of `db`, `records`, `permissions` and `server`, and `isolation/{inbox,hosting-move,tenant-restore}` | exit 0, 28 files, 3,498 tests |
| `playwright test e2e/a11y/{client,scan}.spec.ts`; `e2e/admin/tenants.spec.ts` | exit 0, 26 passed; exit 0, 4 passed |
| `pnpm kpi:k1 --gate` | exit 0, 0 leaks in 5,024 cases; 167 of 167 tables, 370 of 370 procedures, 86 of 86 jobs |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each (one call after another: the command takes one phase) |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 54 frozen files |

The skipped tests are the suites' own (slow, live or measured ones); this merge adds none.

## Deviations

- The three phases of `tools/verify.mjs` ran in one shell call but as three commands: `--only` may be given once.
- The merge commit was made with `--no-verify`. The repository has no active git hook, so nothing was left out; the second commit was made without it.

## Unproven

- `KDB5` to `KDB7` on this tree.
- The merge and its repairs were not reviewed independently.
- A window far beyond KDB6 (over about ten minutes) outlasts the bounds of main's sweep: staff may then get a notice about a conversation whose run comes back a moment later. Nothing is sent twice.
