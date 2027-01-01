# TS6DS06b · Connections of a move, its rows, the hosting state under its lock, and the reporting copy

Group 2. Four small pieces that the runner, the window and the purge stand on, each proven alone.

## Outcome

- **Connections**, `packages/db/src/copy/open.ts`: `openCopySide(databaseId, env, lanes = 4)` as the migrator
  through `databaseUrl(id, 'migrator', env)` of `registry.ts` and `connect` of `migrate.ts` (which refuses a
  pooler URL), errors scrubbed with `url-scrub.ts`. The one file of `copy/` that opens a connection: its line
  with the reason in the list of `packages/db/test/write-path/exports.test.ts`.
  **A lane never reconnects.** `connect` gives a `postgres` client that opens a new connection by itself when the
  old one is lost. `writeTenant` checks before its `commit` that the transaction is still open, but `SqlRunner`
  answers no command tag: a connection lost between that check and the `commit` would send the `commit` on a new
  connection, where it succeeds and has written nothing. So a lane belongs to one backend for its whole life:
  once its connection is lost, every later statement of the lane, the `commit` included, is refused, and the
  caller opens new lanes. The other way round, a `commit` that fails may have been written: what follows must be
  right in both cases.
- **Rows**, `packages/db/src/copy/rows.ts`, on the migrator's platform connection: `loadMove`; `setState(id,
  from, to, fields)`, an update guarded by the expected state, which throws when another process moved it on;
  `saveCursor`, `saveStats`. Each writes only its own key (`cursor = jsonb_set(cursor, '{copy}', …)`), never the
  whole value, so an `abort_requested` that staff set meanwhile survives; `setState` into `read_only` and into
  `switching` has `and not cursor ? 'abort_requested'` in the same update.
- **The hosting state under its lock**, `packages/db/src/copy/hosting.ts`: `setHosting(lane, tenantId, state,
  movedTo?, { signal })` and `readHosting(lane, tenantId)`. `hosting.set_state` takes no lock, while the comment
  of `hosting.enter` promises that whoever flips the state takes `erp:hosting:<tenant>` exclusively first. So
  `setHosting` is one transaction: `pg_advisory_xact_lock(hashtextextended('erp:hosting:' || tenant, 0))`, then
  `hosting.set_state`, then `commit`. When it returns, every write that began before has ended and every later
  one reads the new state. A waiting exclusive lock also holds back new writers, so it waits at most 1 s at a
  time (`lock_timeout`), pauses 1 s, and gives up after 60 s in all (`window_lock`). It is the only place of
  this track that names `hosting.set_state`; a test scans `packages/db/src/copy` and `tools/db` for a second one.
- **What the reporting copy has seen**, `packages/db/src/copy/reporting-copy.ts`: `reportingCopySees(tenantId,
  databaseId, env)` → `'none'` (no `REPORTING_TENANT_DATABASE_URL…` for this database), `'yes'` or `'behind'`. A
  report may read a copy that is minutes behind. When a tenant is switched to a database whose copy has not yet
  replayed its hosting row, `hosting.enter` finds no row there and lets the read through: the report shows no
  rows, as if that were right. Once the copy has replayed `incoming`, `enter` refuses there and the read runs on
  the database itself (`inTenantTransaction`); once it has replayed `active`, it has all rows written before it.
  So the answer is `'yes'` only when `select hosting.enter(tenant, databaseId, false)` **on the copy**, through
  `reportingStatement` of `tenant-db.ts` (role `erp_client`, which may not read the table), is refused with
  `TENANT_NOT_HOSTED` or `TENANT_MOVED`. Every other answer or error, an unreachable copy included, is
  `'behind'`. It ends the pools it opened.

## Read

- `packages/db/src/registry.ts` (`databaseUrl`), `url-scrub.ts`, `migrate.ts` (`connect`), `copy/session.ts`
- `packages/db/migrations/tenant/3001_hosting.sql`, `packages/db/migrations/platform/3030_tenant_moves.sql`
- `packages/db/src/reporting.ts` (header, `reportingRoute`), `packages/db/src/tenant-db.ts` lines 380 to 440 and
  640 to 800
- `packages/db/test/multi.ts`, `packages/db/test/registry/scratch.ts` (its header), `packages/db/test/copy/kit.ts`,
  `packages/db/test/hosting/enter.test.ts` (a held transaction), `packages/db/test/reporting.replica.test.ts`

## Owns

- `packages/db/src/copy/{open,rows,hosting,reporting-copy,index}.ts`; `packages/db/test/copy/{open,rows,
  hosting-state,reporting-copy}.test.ts`; `kit.ts`: a move row and a tenant on target `multi`; `scratchMulti()`, a
  scratch platform and two scratch tenant databases with their own ids and an env object; both plant a fresh row
  in the target's `jobs.workers`; a case in `packages/db/test/reporting.replica.test.ts`; one line in
  `packages/db/test/write-path/exports.test.ts`

## Done when

- `pnpm test packages/db/test/copy packages/db/test/write-path packages/db/test/hosting` passes; no case over 5 s:
  - a lane whose backend is ended (`pg_terminate_backend`) inside `writeTenant`, once before its last check and
    once between that check and the `commit`: both reject and no statement runs on a new backend
  - `abort_requested` set between two saves is still there after the next one; the guarded states; a wrong
    password: no URL and no password in the error
  - `setHosting` while a client's `commitChange` is held open: it does not return before that transaction has
    ended, its row is there, a later write is refused; another tenant writes meanwhile; a writer that never ends
    gives `window_lock` (short limits given by the test) and leaves the state as it was. The report shows this
    case red with a plain `hosting.set_state`
  - `reportingCopySees`: no variable; a stand-in copy with `incoming`, `moved`, `active`, no row; an address
    where nothing answers
- `pnpm test:replica` exits 0 with the new case: replay paused on the real standby, `incoming` set on the primary:
  `'behind'`; replay resumed: `'yes'`
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The lock that keeps the owner tools apart from a move (TS6DS06d adds it to `setState`); the
  runner (TS6DS07a), when the window asks the reporting copy (TS6DS07b), deleting (TS6DS07c).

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
