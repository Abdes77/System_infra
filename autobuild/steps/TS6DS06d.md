# TS6DS06d · The owner tools and a move keep apart

Group 2. A small step before the runner. It closes the gap TS6DS01b left open (its report, "Remaining gap").

## Outcome

`db:logs switch`, `db:storage revert` and `feed:reset` ask once per tenant whether it is being moved, then write,
and hold nothing in between: a copy or a window can begin while they write (Q30.50, Q30.55). After this step a move
cannot reach `copying` or `read_only` while such a tool writes the tenant, and a tool cannot begin to write while
the move is taking that state.

- **One advisory lock per tenant on the platform database**, `erp:tenant-tools:<tenant id>` (through
  `hashtextextended(…, 0)`): **shared** for the tools, so two tools never wait for each other, as today;
  **exclusive** for a move. Not `erp:online:meta`: a window holds that one for minutes and `db:online` for hours,
  so `feed:reset -- --all` after a switch to the standby would wait for one tenant, and one tenant's
  `db:logs switch` would keep every other move from its window.
- **The tools**, in `packages/db/src/move-guard.ts`: a function that takes the place of `withMoveLookup` (which
  looks without a lock: it is removed). Per tenant, on one platform connection of the migrator (`connect` opens
  exactly one): take the shared session lock, look for the move **after** it, and only then call the write; let go
  when the write has ended, also after a throw. Which states refuse stays as it is: `MOVING_STATES` for `db:logs`
  and `db:storage`, `WINDOW_STATES` for `feed:reset`; so do the lines, the exit codes, and a database without the
  table. `db:logs switch` holds it for one tenant at a time, never for the whole walk or the wait after the flag.
- **A lost lock is noticed.** The driver opens a new connection by itself when one is lost, and the lock is gone
  then. The function gives the write a check that the backend is still the one that took the lock
  (`assertLockHolder` of `migrate.ts`): `db:logs switch` calls it before each batch (its `at` points do that; the
  engine is not changed), and all three once after the last write. A lost lock is a failure of that tenant with
  its reason and exit 1; each of the three is safe to run again.
- **The move**, in `setState` of `packages/db/src/copy/rows.ts` (TS6DS06b), so that no caller can forget it: when
  the new state is `copying` or `read_only`, the update runs in one transaction that first takes the exclusive
  form (`pg_try_advisory_xact_lock`) and reads and writes the row in a statement after it. It lets go at the
  `commit`: from then on every tool sees the state, so nothing is held during a copy or a window. If the lock is
  not free within 10 s: `MoveBusyError` with code `tool_running`, the row as it was. No other state takes it.
- **No deadlock.** The order is `erp:move:<id>`, `erp:online:meta`, `erp:tenant-tools:<tenant>` (let go at the
  commit), then `erp:hosting:<tenant>` on the tenant database. A tool takes only the third, before any lock on
  the tenant database, and never one of the first two. Both sides use a try-lock in a loop of short statements with
  a limit (10 s, set by the tests), never a waiting lock statement. A tool whose limit ends treats the tenant as
  one that is being moved. `db:online` is as before: it holds `erp:online:meta`, and its step `1150_logs_switch`
  uses the engine without this lock.
- One sentence in the paragraph of `docs/ARCHITECTURE.md` on `platform.tenant_moves` (section 3), one line in
  `docs/DECISIONS.md`, and the header comments of `move-guard.ts` and of the three tools.

## Read

- `autobuild/reports/TS6DS01b.md` (Findings); `packages/db/src/move-guard.ts`; `packages/db/src/migrate.ts`
  (`connect`, `withTryLock`, `assertLockHolder`); `packages/db/src/copy/rows.ts`
- `tools/db/{logs,storage,feed-reset}.mjs`; `packages/db/src/logs-switch.ts` (`commandLogsSwitchOptions`,
  `LogsSwitchPoint`, `switchTenant`); `revertTenantRecords` in `records-split.ts`; `bumpFeedEpoch` in
  `change-feed.ts`; `packages/db/test/copy/moves-table.test.ts` (its scratch database, `run`, `plant`)

## Owns

- `packages/db/src/move-guard.ts`, `packages/db/src/copy/rows.ts`, `commandLogsSwitchOptions` in
  `packages/db/src/logs-switch.ts`, `tools/db/{logs,storage,feed-reset}.mjs`;
  `packages/db/test/copy/tools-lock.test.ts` (new), additions to `rows.test.ts` and `kit.ts`; the lines in `docs/`

## Interfaces

- Provides `setState` into `copying` and `read_only` with `MoveBusyError` (`tool_running`) to TS6DS07a, TS6DS07b.

## Done when

- `tools-lock.test.ts` was written first and **seen red** against the code before this step: the report quotes one
  failing case per tool and direction (six). It runs on a scratch database, without a sleep that hopes for the right
  moment: the test holds a row or a lock the other side needs, and reads `pg_locks` to see that it waits.
  - **the tool first**, for each of the three: the tool is held in the middle of its write (for `db:logs switch`
    between two batches as well); `setState` into `copying` and into `read_only` does not return and the row keeps
    its state; with a short limit it throws `tool_running`; when the tool has ended, the same call succeeds and
    the tool's rows are there
  - **the move first**, for each of the three: the test holds the exclusive lock with the new state not yet
    committed (`copying` and `read_only`; for `feed:reset` `read_only`) and starts the tool: nothing is written;
    after the commit the tool refuses or leaves the tenant out with its line and exits 1, and the tenant's rows are
    unchanged; after a rollback instead it does its work and exits 0
  - `feed:reset -- --all` while another tenant is in `read_only` and while a stand-in holds `erp:online:meta`: every
    tenant outside a window is raised and nothing waits; `feed:reset` while `db:logs switch` writes the same tenant
    is not held back; a tenant in `copying` is raised
  - the backend that holds a tool's lock is ended (`pg_terminate_backend`) between two batches of `db:logs switch`:
    no further batch, exit 1; run again, it finishes. After each tool, a refusal and a throw included, `pg_locks`
    has no lock of the key left
- `pnpm test packages/db/test/copy packages/db/test/write-path packages/db/test/migrate/online.test.ts
  tools/db/feed-reset.test.ts tools/db/logs.test.ts tools/db/storage.test.ts` passes, `moves-table.test.ts` without
  a changed assertion; no case over 5 s
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The runner that calls `setState` (TS6DS07a, TS6DS07b); `db:online`; the daily `db:parts` (TS6DS14 looks at it);
  the switch to the standby (`tools/standby/**` is not changed: TS6DS14, TS6DS16).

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
