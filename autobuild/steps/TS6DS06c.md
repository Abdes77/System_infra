# TS6DS06c · An export and a deletion whose tenant moves

Group 2. From the independent review of merge d675b8be1.

## Outcome

An export of a tenant that is moved while it runs never ends `done` with rows missing, and a deletion never
works on a tenant with an open move (Q30.56, Q30.57). The preflight lets an export run beside a move because of
this step.

- **An export from a branch reads its own database.** `branch.ts` keeps `state.databaseId` in its cursor, but
  `snapshotTenantDb` (`packages/db/src/snapshot.ts`) takes the address from the tenant's **current** route, and a
  snapshot read never calls `hosting.enter`. Moved between two slices, the later pages are read in the
  destination's database on a branch made before the switch: none or some rows, and the export ends `done`.
  `snapshotTenantDb(tenantId, databaseId, override)` takes the database id, required, so that no caller forgets
  it; `branch.ts` passes `state.databaseId` and the restore engine its own `databaseId`. The branch is then a
  complete copy of the moment it was made, wherever the tenant lives meanwhile.
- **An export from the live database starts again.** Its pages go through `getTenantDb`, so after the switch they
  come from the target; but the list of tables was read in the source (it can name a generated table the target
  lacks), and pages of two databases in one file are nothing anybody can check. The state of kind `live` keeps
  the database id too. At the start of every slice, and before the manifest is written, it is compared with
  `platform.tenants.database_id`: if it differs, the partial file is given up as `cleanup` does and the export
  begins again from `source` on the new database, with a line in `progress` (`restarted: 'moved'`). A move takes
  at least its notice, so this happens once.
- **A deletion waits in every phase.** `hasOpenMove(tenantId, runner)` in `lifecycle/delete.ts`, beside
  `hasOpenRestoreRun`: a row of `platform.tenant_moves` that is not `done`, `aborted` or `failed`. The runner asks
  it in `check` and again at the start of every later slice (`retain`, `objects`, `purge`, `platform`): while one
  is open the operation is `queued` again for an hour and nothing is read, retained or deleted. It also waits
  until 2 minutes after the tenant's newest `switched_at`: a process may still hold the old route for 60 s
  (`DATABASE_CACHE_MS`), and `purgeTenantBatch` would then empty the old database and leave the live rows.
  `progress` says `waiting: 'move_open'`. What ends the wait comes with TS6DS11b.

## Read

- `packages/db/src/snapshot.ts` (from `snapshotTenantDb` on); `packages/server-admin/src/lifecycle/branch.ts`
- `packages/server-admin/src/lifecycle/export.ts` (header, `run`, `cleanup`), `lifecycle/delete.ts` (header,
  `hasOpenRestoreRun`, the phases); `packages/server-admin/src/restore/engine.ts` around line 802
- `packages/server-admin/test/lifecycle/{branch,export,delete}.test.ts`, `packages/db/test/multi.ts`,
  `packages/server-admin/test/tenant-access/logged.test.ts` lines 1 to 270 (its list names the changed lines)

## Owns

- the four source files named above; their tests; `packages/db/test/snapshot.test.ts` and the other callers in
  tests; the changed expressions in `logged.test.ts`; `packages/server-admin/test/lifecycle/beside-move.test.ts`

## Done when

- `pnpm test packages/db/test/snapshot.test.ts packages/db/test/snapshot-fake.test.ts
  packages/server-admin/test/lifecycle packages/server-admin/test/export-delete packages/server-admin/test/restore
  packages/server-admin/test/tenant-access packages/server/test/isolation/tenant-restore.test.ts` passes; the new
  cases on target `multi`, the route changed by the test between two slices; no case over 5 s:
  - a `branch` export: every row of the source's moment is in the file, none of the target's. **The report shows
    this case red before the repair**
  - a `live` export: begins again, and the file has exactly the rows of the target, each once, with right counts;
    the first partial file is gone; the same when the route changes after the last table, before the manifest
  - a deletion in `retain` and in `purge` that meets an open move: it waits, no file and no row changes, and goes
    on once the move is closed; a move switched a minute ago: it still waits
- no assertion of an existing test was removed or weakened
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Refusing `tenants.delete`, ending a move for a deletion, restores (TS6DS11b); the four findings left to T11F
  (`exportSourceFor` for a registry-only database, the tenant's log of export links, and two guards).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (1,450 to 2,000 s), in the background with a timeout
  of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed,
  run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and
  below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there.
  If tests fail that this change cannot touch, run it once more and put both runs and the tests under
  `Findings:`; red twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.

## For the reviewer

The danger is an export that says `done` and is not whole. Look for any other place where a cursor outlives the
route it was made with: `grep -rn "databaseId" packages/server-admin/src/lifecycle packages/server-admin/src/restore`.
