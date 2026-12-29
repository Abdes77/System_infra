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
  - the runner's `check` phase: a move before `switching` of a closed tenant gets `abort_requested`; one that is
    `switched` gets `cleanup_after = now()`. The abort and the cleaning are the operator's `pnpm db:move run
    --watch`; a deletion that waits shows it in its `progress` (`waiting: 'move_open'`, built). For seven days after a
    switch the source still holds every row of the tenant, and the deletion empties only the current database;
  - main's other exits stay before it: in `check` first every no of `mayDelete` (`not_closed`, the notice, posted
    documents, `restore_open`), then `no_store`, and only then the move is asked to end; `mayDelete` also ends `retain`
    and `documents`, and `beginRemoval` `objects`, as they do today; a tenant opened again while its deletion waits in
    `check` ends `cancelled`, its move aborted or cleaned, nothing else;
  - `deletionRunning` (`lifecycle/operations.ts`) is shared with `staffTenantDb` and `tenants.export`: a deletion that
    waits in `check` has not begun (`deletionBegunSql(alias)`), so staff can still cancel the move;
  - the runner of a move aborts one whose tenant is closed before its window opens (`tenant_closed`).
- **Restore** (`packages/server-admin/src/restore/`): a restore run is not started while a move is open (`move_open`)
  or in the 2 minutes after a `switched_at` (`switchSettlesAt` of `lifecycle/move-settle.ts`; its stage takes the cached
  route without `hosting.enter`, as in TS6DS06c), and its swap does not begin either; the other way round
  `operation_open` of the preflight and of `scheduleTenantMove` exists already. Each side makes its check in the
  transaction that opens its own row, so two that start at once cannot both pass: a lock on the tenant's row in
  `platform.tenants`, taken before any row that names the tenant. `requestRun` in `restore/engine.ts` has it
  (`lockTenant`, line 489) and asks `lifecycleOperationGuard` under it for a real run only: ask for the move there, for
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

**From the review of the last merge** (`autobuild/reports/TS6D-merge-main-5.review.md`, findings 1 and 3). The clock fault of a deletion that waited for a move is repaired in
`lifecycle/delete.ts`; keep it. A begun deletion that waits for a move before its line is refused `not_cancellable` by
`lifecycle.cancel` (`deletionBegunSql`), though nothing is removed yet: decide whether "begun" means "past the line" there, write
the decision in `docs/DECISIONS.md` and cover it with a case.

## Read

- `docs/design/part-30.md` 2.27 (the pattern for restores); `docs/design/part-38.md` 2.10 (the guards)
- `packages/server-admin/src/lifecycle/delete.ts` (header, `hasOpenMove`, `moveWait`, `mayDelete`, `beginRemoval`, the
  `check` phase), `procedures/delete.ts`, `lifecycle/operations.ts` (`deletionRunning`), `lifecycle/move-settle.ts`
- `packages/server-admin/src/restore/replay.ts` (header; `checkRestoreGuards` at line 395), `engine.ts` (`requestRun`,
  from line 480; the guards, line 629), `swap.ts` (header; `lockBeforeSwap` at line 459, called at 636), `explain.ts` (the
  texts of refusals) and `procedures/tenant-restore.ts`; `packages/server-admin/test/restore/swap-support.ts`
- `packages/db/src/copy/{move,rows,clean}.ts`, `packages/db/src/move-schedule.ts`

## Owns

- the files named above; `packages/server-admin/test/databases/move-exclusion.test.ts`; cases in
  `packages/server-admin/test/lifecycle/delete.test.ts` and in
  `packages/server-admin/test/restore/guards.test.ts`; `packages/db/src/copy/move.ts` (`tenant_closed`) with its case in
  `packages/db/test/copy/runner.test.ts`; `packages/db/src/move-schedule.ts` and `tools/db/move.mjs` (the lock);
  `LIFECYCLE_ERROR_CODES` and the restore's codes and texts if one is added

## Done when

- `pnpm test packages/server-admin/test/databases packages/server-admin/test/lifecycle/delete.test.ts
  packages/server-admin/test/restore packages/db/test/copy` passes; no case over 5 s:
  - a deletion asked in each open state; a closed tenant with a scheduled move and with a switched one: deleted
    only after the abort or the cleaning, and then no row of it in either database
  - a deletion that waits for a move and whose tenant is opened again: `cancelled`; one without a store: `no_store`,
    and one that ends `posted_documents`: no abort was asked for either
  - `lifecycle/line.test.ts` and `lifecycle/beside-move.test.ts` pass with every assertion they have
  - a restore refused while a move is open; one that was started before keeps the move from starting; a schedule
    and a restore, and a schedule and a deletion, at the same moment: one wins, and no deadlock (`40P01`)
  - `moved_since`: a restore point before the switch refused, after it allowed; A to B to A with a point between
    and before; no move row but another `database_id` in the snapshot; a move that ends between the check and the
    swap; nothing is staged and no live row changes in any refused case
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Archive runs (TS6DS11d), alerts (TS6DS11c), restored copies side by side (TS6E).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records'` of `defineJob` (check `job-account`).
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
- After your last change, one full verify, **in parts**: as one command it needs more than the 7,200 s a command may run here (29
  December 2026). The parts are `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `--only test --shard
  <n>/8` for n = 1 to 8, as on GitHub: the shards one after the other in the background, at most four in one command, each with its
  own log and exit code; the three static parts at the same time as the first shards. All eleven exit 0 on the same tree, or the
  verify has not passed; any change afterwards starts it over. Report each part with its exit code and time. It contains typecheck, lint, check and all tests: after it
  passed, run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line,
  and below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If
  tests fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full verify in parts, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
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
another database, that a deletion cannot wait for ever without showing why, that every transaction takes the tenant's
row first, and that no restore path goes around `moved_since` (`needs_command`, a resumed run). **If the account's
Fable usage is 70 % or more**, an Opus high review that saw none of the work covers exactly these points; the
orchestrator then adds the line to `autobuild/FABLE_OWED.md`.
