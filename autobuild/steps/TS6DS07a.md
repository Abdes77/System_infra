# TS6DS07a · The runner, from scheduled to ready

Group 2.

## Outcome

`runMove(moveId, deps)` (`packages/db/src/copy/move.ts`) takes a scheduled move through its checks, the bulk
copy and the catch-up rounds to state `ready`, with its whole state in `platform.tenant_moves`, so a run stopped
at any point goes on where it was (Q30.52, Q30.53, Q30.54; design 2.17 to 2.20). It stands on TS6DS06b (lanes,
rows, `setHosting`), TS6DS06d (`setState` waits for the owner tools) and TS6DS01c (`replayGenerated`). The window
comes with TS6DS07b.

- **What the run starts with** (reports of TS6DS06b): the platform connection that holds `erp:move:<id>` is a
  `reserve()`d one, since a pooled one reconnects by itself and loses the lock without a word; when it is lost the
  run ends, writes nothing more, and the next run takes the lock and loads the move again (`setState` may have been
  written). `reportingCopySees` needs the client's platform and tenant URLs in `env` and answers `behind` for ever
  without them: where a reporting copy is configured and they are missing, the run refuses at its start with a line
  that names the variables, never their values. `openCopySide` keeps a sealed credential for 5 minutes: on `28P01`
  read it again once, as `openTenantPool` does.
- **One runner per move**: a session advisory lock `erp:move:<id>` on the platform database; a second runner
  ends at once with one line. A lane whose connection was lost is not used again: the run opens new lanes and
  goes on from its cursor.
- **Preflight**, in `preflight.ts`, `movePreflight`: `databaseRefusals` and:

| Code | When |
| --- | --- |
| `not_migrated` | a side has no `meta.schema_migrations` or no schema `tenant`: today `databaseRefusals` throws there |
| `database_state` | the target is not `active`, or the source is `disabled` or `retired` |
| `own_id_differs` | `hosting.settings` `database_id` of a side is missing or not its registry id |
| `route_differs` | `platform.tenants.database_id` is not the move's source, or the tenant is gone |
| `not_hosted` | the two hosting rows are not among those the state table of `autobuild/steps/TS6DS07b.md` allows for the move's state |
| `target_not_served` | no row of `jobs.workers` in the target was seen in the last 5 minutes: nobody would run the tenant's background work there. The worker serves only the databases of its environment until track TS6C |
| `online_step_running` | the lock `erp:online:meta` of the platform database is not free (try-lock), or a row of `meta.online_steps` is `running` and its step still has a file (`loadSteps`): old rows without a file stay for ever |
| `operation_open` | an open deletion (`platform.tenant_operations`, kind `delete`) or restore (`platform.tenant_restore_runs`) of the tenant. An export may run beside a move only because TS6DS06c made it keep its own database, or begin again |
| `archived_month` | the tenant has audit rows in a month whose part has a row in `platform.archive_runs` on the target: the archive there would never see them. The source archives the same month soon |

  A refusal at the first run: state `failed`, `error` the codes, nothing written to a tenant database. Later
  refusals (a resumed run) leave the state and set `error`.
- **Start**: `scheduled` → `copying`; this step is taken while holding `erp:online:meta`, which `db:online` holds
  for its whole run (TS6DS01b). `setState` waits here for an owner tool that is writing the tenant (TS6DS06d); its
  `tool_running` is no refusal: the move stays `scheduled` with that `error`, never `failed`, and the next run or
  turn tries again. `setState` opens a transaction of its own, so the connection has none open; a `MoveStateError`
  whose `found` is the expected state means the connection was replaced and nothing was stored: the run ends as for
  a lost lock, never `failed`. Nothing of the target is touched before the state is stored. Then, in this order: the target's
  earlier hosting row (none, or `moved`) saved in `stats.targetHostingBefore` and `setHosting(…, 'incoming')`,
  before any row is written; `replayGenerated`; the target's dated parts from the tenant's oldest audit and outbox
  id on (`maintainDatedPartsOn(sql, { from })`, so rows do not land in the default part). Every later run calls
  `replayGenerated` again before it copies. It is called only after `copying` is committed (TS6DS01c relies on it).
  `generated_failed` with detail `lock_busy` (the hourly phase holds its lock for longer than 60 s) means nothing
  has run: the move stays `copying` with that `error`, never `failed`, and the next run or turn tries again.
- **Copy**: the horizon `h0` saved before the first read; `copyTenant` with its progress in `cursor`; rounds until
  `enough`; then one online pass, `verifyAndRepair` with `rounds = 1`, repairs what the rounds cannot see (rows a
  daily clean-up deleted), so the window does not copy it; `ready`. Counts go to `stats` (`tables`, `tablesDone`,
  `rowsCopied`, `rounds`). In `ready`, a call does one more round, and one more online pass when the last is
  older than 6 hours or the window opens within the hour; with `deps.wait` it repeats that every 10 minutes until
  2 minutes before the window. With `wait: false` (what `--watch` uses) it does one unit of work and returns what
  is next and when; the bulk copy too yields after `deps.sliceMs`.
- **An online pass must not press on the neighbours, and must end.** The check itself has no throttle, so online
  it gets one lane per side, and waits before it starts while the source has more than `maxActive` busy backends;
  its repair keeps `deps.throttle`. A repair of small batches on a tenant that writes without pause may not end:
  the pass is stopped after 30 minutes by its `signal`, counts as not done, and is tried again; the window does
  what is left. `deps` takes no `batchRows`.
- **The bulk copy starts anew** when the saved horizon can no longer be trusted: it is older than 12 days (the
  change log keeps 13), or the source's `tenant.change_feed_epoch` is not the one saved with `h0` (after a restore
  or a switch to the standby, transaction numbers mean something else; `pnpm feed:reset` raises the epoch then).
- `deps`: `env`, `clock`, `sleep`, `log`, `throttle`, `wait`, `sliceMs`, `signal`, and the functions of TS6DS07b.
  Log lines hold the move id, the tenant id, database ids, table names and counts, nothing else.

## Read

- `docs/design/part-30.md` 2.17 to 2.20 and 3.5; `packages/db/src/copy/*.ts`
- `packages/db/src/migrate.ts` (`withAdvisoryLock`), `online.ts` (`loadSteps`), `dated-parts.ts`
  (`maintainDatedPartsOn`); `packages/db/migrations/platform/{1130,3002,3030,3800}*.sql`
- `packages/db/test/copy/kit.ts`; `autobuild/steps/TS6DS07b.md`, only its table "What a run finds, and what it
  does"

## Owns

- `packages/db/src/copy/move.ts`, additions to `preflight.ts` and `index.ts`;
  `packages/db/test/copy/runner.test.ts`, additions to `kit.ts`

## Interfaces

- Provides `runMove`, `MoveDeps`, `Move`, `movePreflight` to TS6DS07b to TS6DS07d, TS6DS08b, TS6DS09.

## Done when

- `pnpm test packages/db/test/copy/runner.test.ts` passes, on `scratchMulti()` where a case changes
  `platform.databases` or `hosting.settings` (never on `multi`, which other files use at the same time), else on
  `multi`: from `scheduled` to `ready` while the tenant writes, both sides equal after a final round; each code of
  the table with one planted cause; a run killed in the preflight, the bulk copy and a round, and started again;
  two runners at once: one works, one ends; a `db:online` that holds its lock, and one that starts during the copy;
  a `db:logs switch` that is writing the tenant when the run begins: `scheduled` with `tool_running`, and after it
  has ended the next run copies; an app-role transaction for the tenant on the target is refused while `incoming`;
  a dated row of last month lands in its month's part on the target; a lane lost in the middle of a batch: no
  cursor or count moves on, and the next run copies the batch; a raised epoch and an old horizon start the bulk
  copy anew; an online pass past its limit; a tenant with a generated table reaches `ready` with it;
  the phase's lock held by another session: `copying` with `lock_busy`, and after its release the next run copies
  (the wait shortened through a parameter of the test, not by changing the limit)
- the platform connection cut during a copy: this run writes nothing more, a second runner takes over; a copy
  configured without the client's URLs: refused at the start; a password rotated while its old credential is cached:
  the lanes open
- no error, log line or `error` column holds a URL or a password (a case with a wrong password)
- `pnpm test packages/db/test/copy packages/db/test/write-path` passes; no case over 5 s
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The window, the switch (TS6DS07b); deleting, abort, cleaning (TS6DS07c, TS6DS07d); hooks and regions (TS6DS09);
  the command (TS6DS08b).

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
