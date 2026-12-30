# TS6DS11b · A move beside a deletion and a restore

Group 2.

## Outcome

A tenant is never deleted or restored while a move of it is open, no copy of a deleted tenant stays behind in
the old database, and a restore never reaches back across a move (Q30.57).

- **Deletion.** Built, to be kept and tested as before: the runner waits in every phase while a move is open
  (`hasOpenMove`, `moveWait`, TS6DS06c), and `beginRemoval` asks for one under the lock on the tenant's row, so no
  deletion passes its line beside an open move; past the line (`removalBegunSql`, a failed one too) no move is
  scheduled or started (`openOperations`). This step makes the wait end, in `lifecycle/delete.ts` and
  `procedures/delete.ts`:
  - `tenants.delete` answers `CONFLICT` `move_open` while the move is not `switched` or `cleaning`;
  - the runner's `check` phase: a move before `switching` of a closed tenant gets `abort_requested` (a `scheduled` one is
    `aborted` by the same update, as `requestAbort` of `copy/clean.ts` does); one that is `switched` gets
    `cleanup_after = now()`. The abort and the cleaning are the operator's `pnpm db:move run
    --watch`; a deletion that waits shows it in its `progress` (`waiting: 'move_open'`, built). For seven days after a
    switch the source still holds every row of the tenant, and the deletion empties only the current database;
  - main's other exits stay before it: in `check` first every no of `mayDelete` (`not_closed`, `other_region`, the notice,
    posted documents, `restore_open`), then `no_store`, and only then the move is asked to end; the export and the refunds are
    asked for after the move, as today; `mayDelete` also ends `retain`
    and `documents`, and `beginRemoval` `objects`, as they do today; a tenant opened again while its deletion waits in
    `check` ends `cancelled`, its move aborted or cleaned, nothing else;
  - **"Begun" means "past the line"** for a deletion that waits (`queued`), whatever it waits for: main decided it for refunds,
    and nothing is removed before the line. So `lifecycle.cancel`, `lifecycle.setRetention`, `deletionRunning` (shared with
    `staffTenantDb` and `tenants.export`) and with them `deletionBegunSql` treat one that waits for a move in `check`, `retain`,
    `documents` or before the line in `objects` as not begun: staff can cancel it and open the tenant. One ended past `check`
    keeps its `lease_until` (`pastCheckSql`), so that the tick cleans up. Past the line nothing changes, and a `running` one
    counts as begun, as today. `keyLostSql` stays as it is for a wait for a move: the deletion's own look ends it `switched_off`
    (case in `line.test.ts`). The decision goes to `docs/DECISIONS.md` and into the comments that say otherwise (`operations.ts`,
    `refunds.test.ts`). It turns two answers of the case "waits in %s for an open move" of `beside-move.test.ts` round, for
    `retain` only: while it waits `deletionRunning` is false and a cancel is accepted. For `purge` they stay. And in `tenant-access/logged.test.ts`
    "is refused, unlogged and unopened, while a deletion that has begun waits in %s" keeps `purge` and `platform`; `retain`, and
    `objects` without the mark of the line, go to a case that expects the tenant opened and the row logged, and `objects` with
    the mark stays refused. Its reason (the tail of the log is kept already) holds past the line only: the tail is written in
    `purge`. Prove that a row staff leave during such a wait is in a retained file at the end;
  - both waits at once: one sent back from its line for refunds keeps `cursor.waiting`; when it then waits for a move, its
    progress has `waiting: 'move_open'` beside `waitingFor: 'refunds'`. Keep both, for both are true; it has not begun;
  - **a closed tenant whose deletion and move wait for each other.** The preflight refuses a move beside a `queued` deletion
    (`operation_open`): a `scheduled` one ends `failed`, but one that is `copying` or `ready` stays open and tries again for ever,
    while the deletion waits for its end. So the runner of a move gives up one whose tenant is closed before its window
    opens, with or without a deletion: `aborted`, `tenant_closed`, asked before the preflight and before a wait it would answer.
    It needs nobody who opens the tenant, and no `staffTenantDb`. An abort asked for by the deletion goes on already
    (`isGivenUp` comes before every check).
- **Restore** (`packages/server-admin/src/restore/`): a restore run is not started while a move is open (`move_open`)
  or in the 2 minutes after a `switched_at` (`switchSettlesAt` of `lifecycle/move-settle.ts`; its stage takes the cached
  route without `hosting.enter`, as in TS6DS06c), and its swap does not begin either; the other way round
  `operation_open` of the preflight and of `scheduleTenantMove` exists already. Each side makes its check in the
  transaction that opens its own row, so two that start at once cannot both pass: a lock on the tenant's row in
  `platform.tenants`, taken before any row that names the tenant. `requestRun` in `restore/engine.ts` has it
  (`lockTenant`, line 499) and asks `lifecycleOperationGuard` under it for a real run only: ask for the move there, for
  a dry run too. `packages/db/src/move-schedule.ts` may not import `lockTenant` and has its own statement.
- **A restore to before a move is refused** (`moved_since`). The past of the present database holds no rows of a
  tenant that lived elsewhere then, and the swap would delete the live ones. **Reproduce it first with a test**: a
  moved tenant, restored in place to a moment before the move. Then the refusal in `checkRestoreGuards`
  (`packages/server-admin/src/restore/replay.ts`), so before anything is staged, and once more in the swap, in
  `restore/swap.ts` before `lockBeforeSwap` is called (no row of the tenant is locked yet, nothing is changed; once the
  rows are replaced a run always goes on, F12-4). It is judged by
  both: a row of `platform.tenant_moves` of the tenant with `switched_at` after the restore point (this covers A to B
  to A), and `tenants.database_id` in the snapshot's platform database being another than the present one (this covers
  a move whose row is gone). A dry run is refused too. If the loss does not reproduce, keep the refusal out, say so in
  the report with the test's output, and put `Plan changes needed:`.
- **Done in the merges of main, to be kept and tested as before** (`packages/server-admin/src/lifecycle/auto.ts`, the
  hourly part): an automatic deletion of a reopened tenant that has begun and waits `queued` for a move is cancelled
  only before its line, with a lease, so that the tick runs its cleanup; past the line never. Its cases are in
  `packages/server-admin/test/lifecycle/line.test.ts`.
- **From TS6DS08b and its review** (autobuild/reports/TS6DS08b.md, .review.md). The restore and deletion check of the preflight and of `scheduleTenantMove` is one function,
  `openOperations` in `packages/db/src/move-schedule.ts`; the lock on the tenant's row belongs before `moveProblems` in
  `scheduleTenantMove`. Only its insert locks the row today, and `tools/db/move.mjs` calls it outside a transaction,
  where such a lock ends at once.

**From the reviews of the last two merges** (`autobuild/reports/TS6D-merge-main-5.review.md`, finding 1; `-6.review.md`, findings 1, 5
and 6). Repaired in the merges, to be kept: the clock of a deletion that waited for a move (`lifecycle/delete.ts`), and the
`lease_until` of a paused deletion past its `check` that is replaced (`lifecycle/auto.ts`, step 3).

## Read

- `docs/design/part-30.md` 2.27 (the pattern for restores); `docs/design/part-38.md` 2.10 (the guards)
- `packages/server-admin/src/lifecycle/delete.ts` (header, `hasOpenMove`, `moveWait`, `mayDelete`, `beginRemoval`, the
  `check` phase), `procedures/delete.ts`, `lifecycle/operations.ts` (`deletionBegunSql`, `deletionRunning`), `lifecycle/move-settle.ts`
- `packages/server-admin/src/restore/replay.ts` (header; `checkRestoreGuards` at line 395), `engine.ts` (`requestRun`,
  from line 419; the guards, line 639), `swap.ts` (header; `lockBeforeSwap` at line 459, called at 636), `explain.ts` (the
  texts of refusals) and `procedures/tenant-restore.ts`; `packages/server-admin/test/restore/swap-support.ts`
- `packages/db/src/copy/{move,rows,clean}.ts`, `packages/db/src/move-schedule.ts`

## Owns

- the files named above; `packages/server-admin/test/databases/move-exclusion.test.ts`; cases in
  `packages/server-admin/test/lifecycle/delete.test.ts` and in
  `packages/server-admin/test/restore/guards.test.ts`; in `packages/server-admin/test/lifecycle/` the two answers of
  `beside-move.test.ts` named above and new cases in `line.test.ts`; the case named above in
  `packages/server-admin/test/tenant-access/logged.test.ts`; `packages/db/src/copy/move.ts` (`tenant_closed`) with its case in
  `packages/db/test/copy/runner.test.ts`; `packages/db/src/move-schedule.ts` and `tools/db/move.mjs` (the lock);
  `LIFECYCLE_ERROR_CODES` and the restore's codes and texts if one is added

## Done when

- `pnpm test packages/server-admin/test/databases packages/server-admin/test/restore packages/db/test/copy
  packages/server-admin/test/lifecycle/{delete,line,beside-move,refunds,auto}.test.ts packages/server-admin/test/tenant-access`
  passes; no case over 5 s:
  - a deletion asked in each open state; a closed tenant with a scheduled move and with a switched one: deleted
    only after the abort or the cleaning, and then no row of it in either database
  - a deletion that waits for a move and whose tenant is opened again: `cancelled`; one without a store: `no_store`,
    and one that ends `posted_documents`: no abort was asked for either
  - a closed tenant with a `queued` deletion and a move that is `copying`, and one that is `ready`: the move ends `aborted`, not
    `operation_open` again, and the deletion goes on, with no act of staff; the same without a deletion
  - a deletion that waits for a move in `retain`: `lifecycle.cancel` ends it with a lease and the tick runs its cleanup, staff open
    the tenant; one that waits in `purge`: `not_cancellable`, and the tenant stays shut; one with both waits: as in `retain`
  - `lifecycle/line.test.ts` and `lifecycle/beside-move.test.ts` pass with every assertion they have, but for the two answers
    named above
  - a restore refused while a move is open; one that was started before keeps the move from starting; a schedule
    and a restore, and a schedule and a deletion, at the same moment: one wins, and no deadlock (`40P01`)
  - `moved_since`: a restore point before the switch refused, after it allowed; A to B to A with a point between
    and before; no move row but another `database_id` in the snapshot; a move that ends between the check and the
    swap; nothing is staged and no live row changes in any refused case
- typecheck, lint and check pass, and the report has the line `Verify: exit 0` (added by the coordinator)

## Out of scope

- Archive runs (TS6DS11d), alerts (TS6DS11c), restored copies side by side (TS6E).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records' | 'settles'` of `defineJob` (check `job-account`).
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server/test/assistant-files/readers.test.ts` (2 s), `server-admin/test/restore/import-schedules.test.ts` (A10),
  `server/test/isolation/schedule.test.ts` (TSCH2 attack 13).
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- **Builder**: after your last change run typecheck, lint, check and the step's own tests, each exit 0, and report each with its
  exit code. The full verify is NOT run or awaited by you: the coordinator runs it once on your final tree (all parts of
  `tools/verify.mjs` with the eight test shards here, or every job green on GitHub on the track's draft pull request) and adds the
  line `Verify: exit 0` to your report. So write `STATUS: DONE` with your own results, and never the line `Verify: exit 0`. No
  test, check, limit or timeout is loosened, skipped or retried to get there.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** never runs or awaits a full verify. Who changed nothing outside `autobuild/` writes the line `No changes needed.`
  alone on its line, then what was checked. Who changed something runs typecheck, lint, check and the tests of what changed, and
  says that the coordinator runs the full verify and adds `Verify: exit 0`. The gate looks for one of the two lines.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24), as configured pages made of blocks (`autobuild/RULES.md`, rule 17).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.

## For the reviewer

Fable, high: this changes when a tenant's rows are deleted from two databases, and keeps a restore from replacing live
rows with those of a database it did not live in. Check that no path deletes a tenant while rows of it are left in
another database, that a deletion cannot wait for ever without showing why, that "begun" opens nothing past the
line, that every transaction takes the tenant's
row first, and that no restore path goes around `moved_since` (`needs_command`, a resumed run). **If the account's
Fable usage is 70 % or more**, an Opus high review that saw none of the work covers exactly these points; the
orchestrator then adds the line to `autobuild/FABLE_OWED.md`.
