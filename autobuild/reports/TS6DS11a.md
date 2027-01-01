STATUS: DONE

Verify: exit 0

Verify time: 8277 s

The full verify ran in parts on commit 315e9cbbc (the last code of this step), 29 December 22:15 UTC to 30 December 00:34 UTC, run by
the coordinator; the time above is the first pass (7,452 s) and the repeat of shard 1 (825 s).

| Part | Exit | Time | Tests |
| --- | --- | --- | --- |
| typecheck, lint, check | 0, 0, 0 | 1 s (cache), 34 s, 112 s | |
| shard 1/8, first run | **1** | 878 s | 26,516 passed, 1 failed |
| shard 1/8, second run, same tree | 0 | 825 s | 26,517 passed |
| shard 2/8 | 0 | 981 s | 16,778 passed |
| shard 3/8 | 0 | 966 s | 16,355 passed |
| shard 4/8 | 0 | 636 s | 17,790 passed |
| shard 5/8 | 0 | 817 s | 15,116 passed |
| shard 6/8 | 0 | 882 s | 16,227 passed |
| shard 7/8 | 0 | 1,038 s | 20,137 passed |
| shard 8/8 | 0 | 1,254 s | 14,579 passed |

Red in the first run: `packages/jobs/test/sleep.test.ts`, "sleep-product-schedules: every schedule that may wait runs once ...", 5,036 ms
against its limit of 5,000 ms. The test is main's and runs no code of this step; it took 4,204 and 4,312 ms in earlier runs here and 3,672 ms
in the second. The brief allows one repeat for such a test. Written into `autobuild/FINDINGS.md` (TS6D-F1). An earlier full run of this step
(20:15 UTC) was red on `purge.test.ts`; its repair is the last section.

Attempt 2. The code is that of attempt 1 (commit `a964020c6`), read again against the brief; nothing in it had to be
changed. Attempt 2 itself changed no file but this report; the repair described in the last section came after it.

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

## Repair: copy tests near their limit

**Cause, measured.** Each pass of the engine went to each of the 150 copied tables one by one, also to those without a row of the
tenant. One round trip costs 0.25 to 0.4 ms here, so each new table made every case and every move longer.

| For a tenant without rows | Before | After |
|---|---|---|
| the bulk copy (`copyTenant`) | 1,210 statements, 376 to 558 ms | 16 statements, 69 ms |
| one unit of work of a `ready` move | 1,749 statements, 1,092 ms | 137 statements, 380 ms |
| the purge | 14 statements per table and pass, 959 to 1,088 ms | 14 per batch and 15 per look, 186 to 244 ms |

A purge of a tenant with a row in every table went from 1.7 to 1.9 s to 1.1 to 1.4 s: only its second, empty pass is saved.
The rest was in the tests: the sums of the untouched tenants (`tenantSums`, 760 statements, 200 to 490 ms, up to six times a case),
two or three new connections at every point of a run, and cases that move every table.

**Product (`packages/db/src/copy`).**
- `tablesWithRows` (bulk.ts) names the tables with a row of the tenant in one statement. The copy, the `whole` and `append` part of a
  round and the purge go only to those. The copy and the round ask after the horizon was read, so a row that comes later belongs to a
  later round, as before. A round skips a table only when neither side has a row in it.
- Purge: the look runs as a batch does (platform row locked, tenant's lock, own id and state read again, replica mode, both proofs before
  the commits). Batches are unchanged, statement by statement. The end is now one look that finds every table empty at one moment, in
  place of an empty batch per table. `beforeTable` is still awaited for each table in each pass, and the signal is looked at there.
- The look holds the locks of all tables at once, so it waits 500 ms at most for one. Then the purge tries again, and a copy or a round
  reads each table by itself.
- `readBoth` (session.ts): the preflight, `copiedTables` and the look of a round read source and target at the same time.
- The verification still reads every table on both sides. I tried the look there and took it out: the check must not rest on the same
  look as the copy. `tenantSums`, which only tests call, is one statement now.

**Tests.**
- Cases over every table are split into shares of the table list (`sharesOfTables` in kit.ts, which checks that the shares are the whole list):
  the copy beside writes and the cut copy (4 each), the abort from each of 5 states (2 each), the move back (3), the cleaning (2), the
  window beside an open write (3).
- `keeping` compares the rows themselves in place of their sums. The watch for "active on both sides" keeps two connections per file.
- psql: `runuser` is looked up once per process, and three calls of one purge case are one.
- The abort beside an open transaction on the target plants two tables, not all: it is about the lock.
- Eight new cases: the look (bulk.test.ts, 3), a round (catchup.test.ts, 1), the looks of a purge and a lost connection in the last one, and
  a refusal for a tenant without rows (purge.test.ts, 4 with their variants).

Assertions that read differently now; no limit was raised and no case removed or skipped:
- `runner`, copy beside writes: the roles are exactly those written plus the planted one (was: more than written), because only one share
  plants a role; `rowsCopied` is compared with the tables of the share, each of which must have rows.
- `runner`, cut in the bulk copy: a table has rows on the target when it is done and was planted; the cut is at the middle of the share.
- `runner`, cut in a round: the runner is cut at the third reading of the clock, not the fifth. A round of one record reads it less often now.
- `window`: "every table has rows" is asked of the tables of the share.

**Times** (slowest case of the file run alone, its own hooks counted; the machine's speed changed by about a quarter between runs):

| File | Before | After | Cases over 2.5 s |
|---|---|---|---|
| purge.test.ts | over 5 s, failed | 1.7 to 2.6 s | about 36, now 0 or 1 |
| clean.test.ts | 6.4 s, 6 failed | 2.7 s | 40, now 7 |
| runner.test.ts | 5.3 s | 3.2 s | 7, now 8 of more cases |
| window.test.ts | 4.7 s | 1.7 s | 17, now 0 |
| switch.test.ts | 4.3 s | 2.1 s | 12, now 0 |
| tools/db/test/move.test.ts | 5.3 s | 3.5 to 3.7 s | 14, now 5 |

Not at the aim of 2.5 s:
- `runner`: the copy beside writes (2.5 to 3.2 s) and the cut copy (2.6 to 2.8 s) are five to six units of work each; the case that reads
  the files of the online steps (2.9 s) did not get faster.
- `move`: the online pass that ends for another window (3.5 s) waits 1.5 s of real time for that window.
- `clean`: seven cases between 2.5 and 2.7 s.

**Commands.**
- `pnpm test packages/db/test/copy packages/db/test/write-path packages/db/test/lifecycle/purge packages/server-admin/test/lifecycle
  packages/server-admin/test/export-delete tools/db/test/move.test.ts packages/server/test/hosting
  packages/server/test/isolation/hosting-move.test.ts`: exit 0, 60 files, 1,332 tests.
- `pnpm typecheck`, `pnpm lint`, `pnpm check` at the same time after the last change: exit 0 each.
- No full verify was run, as told, so the times beside another worker are not known.

**Of TS6DS13c** done: the split of the tight cases of `packages/db/test/copy`. Open there: their times in a full verify (at most 4 s each),
`pnpm accept:moves` with its test, `docs/acceptance/moves.json`, and its decision line.

For the reviewer: the end of the purge and what a round leaves out are changed product code of the move; no independent review has seen it.
