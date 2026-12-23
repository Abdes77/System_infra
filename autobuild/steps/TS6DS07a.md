# TS6DS07a · The runner, from scheduled to ready

Group 2.

## Outcome

`runMove(moveId, deps)` (`packages/db/src/copy/move.ts`) takes a scheduled move through its checks, the bulk
copy and the catch-up rounds to state `ready`, with its whole state in `platform.tenant_moves`, so a run stopped
at any point goes on where it was (Q30.52, Q30.53, Q30.54; design 2.17 to 2.20). The window comes with TS6DS07b.

- **Connections**, `packages/db/src/copy/open.ts`: `openCopySide(databaseId, env, lanes = 4)` as the migrator
  through `databaseUrl(id, 'migrator', env)` of `registry.ts` and `connect` of `migrate.ts` (which refuses a
  pooler URL), errors scrubbed with `url-scrub.ts`. The one file of `copy/` that opens a connection: its line
  with the reason in the list of `packages/db/test/write-path/exports.test.ts`.
  **A lane never reconnects.** `connect` gives a `postgres` client that opens a new connection by itself when the old
  one is lost. `writeTenant` checks before its `commit` that the transaction is still open, but `SqlRunner` answers no
  command tag: a connection lost between that check and the `commit` would send the `commit` on a new connection,
  where it succeeds and has written nothing (remark of TS6DS03a's builder). So a lane belongs to one backend for its
  whole life: once its connection is lost, every later statement of the lane, the `commit` included, is refused, and
  the run opens new lanes and goes on from its cursor. The other way round, a `commit` that fails may have been
  written: going on from the cursor must give the right rows in both cases.
- **Rows**, `packages/db/src/copy/rows.ts`, on the migrator's platform connection: load a move; `setState(id,
  from, to, fields)`, an update guarded by the expected state, which throws when another process moved it on;
  `saveCursor`, `saveStats`. Each writes only its own key (`cursor = jsonb_set(cursor, '{copy}', …)`), never the
  whole value, so an `abort_requested` that staff set meanwhile survives; `setState` into `read_only` and into
  `switching` has `and not cursor ? 'abort_requested'` in the same update (refused there: give up the window,
  then abort). One runner per move: a session advisory lock `erp:move:<id>` on the platform database; a second
  runner ends at once with one line.
- **Preflight**, in `preflight.ts`, `movePreflight`: `databaseRefusals` of TS6DS03a and:

| Code | When |
| --- | --- |
| `database_state` | the target is not `active`, or the source is `disabled` or `retired` |
| `own_id_differs` | `hosting.settings` `database_id` of a side is missing or not its registry id |
| `route_differs` | `platform.tenants.database_id` is not the move's source, or the tenant is gone |
| `not_hosted` | the two hosting rows are not among those the state table of `autobuild/steps/TS6DS07b.md` allows for the move's state |
| `target_not_served` | no row of `jobs.workers` in the target was seen in the last 5 minutes: nobody would run the tenant's background work there. The worker serves only the databases of its environment until track TS6C |
| `online_step_running` | the lock `erp:online:meta` of the platform database is not free (try-lock), or a row of `meta.online_steps` is `running` and its step still has a file (`loadSteps`): old rows without a file stay for ever |
| `operation_open` | an open deletion (`platform.tenant_operations`, kind `delete`) or restore (`platform.tenant_restore_runs`) of the tenant; an export may run beside a move |
| `archived_month` | the tenant has audit rows in a month whose part has a row in `platform.archive_runs` on the target: the archive there would never see them. The source archives the same month soon |

  A refusal at the first run: state `failed`, `error` the codes, nothing written to a tenant database. Later
  refusals (a resumed run) leave the state and set `error`.
- **Copy**: `scheduled` → `copying`; this step is taken while holding `erp:online:meta`, which `db:online` holds
  for its whole run (TS6DS01b); the target's earlier hosting row (none, or `moved`) saved in
  `stats.targetHostingBefore`, then `incoming`, before any row is written; the target's dated parts from the
  tenant's oldest audit and outbox id on (`maintainDatedPartsOn(sql, { from })`, so rows do not land in the
  default part); the horizon `h0` saved before the first read; `copyTenant` with its progress in `cursor`;
  rounds until `enough`; then one online pass, `verifyAndRepair` with `rounds = 1`, repairs what the rounds
  cannot see (rows a daily clean-up deleted), so the window does not copy it; `ready`. Counts go to `stats`
  (`tables`, `tablesDone`, `rowsCopied`, `rounds`). In `ready`, a call does one more round, and one more online
  pass when the last is older than 6 hours or the window opens within the hour; with `deps.wait` it repeats that
  every 10 minutes until 2 minutes before the window. With `wait: false` (what `--watch` uses) it does one unit
  of work and returns what is next and when; the bulk copy too yields after `deps.sliceMs`.
- A cursor older than 12 days starts the bulk copy anew: the source's change log keeps 13 days.
- `deps`: `env`, `clock`, `sleep`, `log`, `throttle`, `wait`, `signal`, and the functions of TS6DS07b. Log lines
  hold the move id, the tenant id, database ids, table names and counts, nothing else.

## Read

- `docs/design/part-30.md` 2.17 to 2.20 and 3.5
- `packages/db/src/copy/*.ts`; `packages/db/src/registry.ts` (`databaseUrl`), `url-scrub.ts`, `migrate.ts`
  (`connect`, `withAdvisoryLock`), `online.ts` (`loadSteps`), `dated-parts.ts` (`maintainDatedPartsOn`)
- `packages/db/migrations/tenant/3001_hosting.sql` (`set_state`),
  `packages/db/migrations/platform/{1130,3002,3030,3800}*.sql`
- `packages/db/test/multi.ts`, `packages/db/test/registry/scratch.ts` (its header: why it has a platform of its
  own), `packages/db/test/copy/kit.ts`
- `autobuild/steps/TS6DS07b.md`, only its table "What a run finds, and what it does"

## Owns

- `packages/db/src/copy/{move,open,rows}.ts`, additions to `preflight.ts` and `index.ts`;
  `packages/db/test/copy/runner.test.ts`, additions to `kit.ts`: a move row and a tenant on target `multi`;
  `scratchMulti()`, a scratch platform and two scratch tenant databases with their own ids and an env object;
  both plant a fresh row in the target's `jobs.workers`; one line in
  `packages/db/test/write-path/exports.test.ts`

## Interfaces

- Provides `runMove`, `MoveDeps`, `Move`, `loadMove`, `setState`, `openCopySide`, `movePreflight` to TS6DS07b,
  TS6DS07c, TS6DS08b, TS6DS09.

## Done when

- `pnpm test packages/db/test/copy/runner.test.ts` passes, on `scratchMulti()` where a case changes
  `platform.databases` or `hosting.settings` (never on `multi`, which other files use at the same time), else on
  `multi`: from `scheduled` to `ready` while the tenant writes, both sides equal after a final round; each code
  of the table with one planted cause; a run killed in the preflight, the bulk copy and a round, and started
  again; two runners at once: one works, one ends; `abort_requested` set between two batches is still there
  after the next save; a `db:online` that holds its lock, and one that starts during the copy; an app-role
  transaction for the tenant on the target is refused while `incoming`; a dated row of last month lands in its
  month's part on the target; a lane whose backend is ended (`pg_terminate_backend`) inside `writeTenant`, once
  before its last check and once between that check and the `commit`: both reject, no cursor or count moves on, no
  statement runs on a new backend, and the next run copies the batch
- no error, log line or `error` column holds a URL or a password (a case with a wrong password)
- `pnpm test packages/db/test/copy packages/db/test/write-path` passes; no case over 5 s
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The window, the switch (TS6DS07b); abort, cleaning (TS6DS07c); hooks and regions (TS6DS09); the command
  (TS6DS08b).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s
  (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests
  fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
