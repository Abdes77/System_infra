# TS6DS07b · The window, the verification and the switch

## Outcome

At the announced time the workspace becomes read-only, the last changes are copied, every row is checked, and
the tenant is served from the new database; or, if anything is wrong, it goes on working from the old one as
before (Q30.55, Q30.56; design 2.21): `window.ts` and `switch.ts` in `packages/db/src/copy`, called by `runMove`,
which then runs to `switched`; `MoveDeps` gains `now`, `keepDays`, `rebuildPointers`, `hooks`,
`reportingCopySees`. Every hosting state is set with `setHosting` (TS6DS06b: the exclusive lock first).

**When.** At `window_at`, by the injected clock. `now: true` only for a move with `notice_hours = 0`. The window
does not open, state stays `ready` and `error` is set, when
- it is more than 60 minutes late (`window_missed`: nobody was told of that time), or `notice_hours > 0` and
  `notice_sent_at` is empty (`notice_missing`);
- `movePreflight`, repeated as `resuming`, refuses: a migration, a policy, a worker, a registry row or a type move
  (`type_move_running`) may have changed since the copy;
- the target's reporting copy has not replayed the tenant's `incoming` row: `reportingCopySees` answers `behind`
  for 60 s, asked every 2 s (`reporting_behind`; with `wait: false` one question a turn). Otherwise a report
  after the switch could show no rows as if that were right. Who gave a copy up takes its address out.

**Window**, holding `erp:online:meta` of the platform database, shared (`keepOnlineOut`, `letOnlineIn` in
`move.ts`: exclusive would shut out other moves), from before the flip to the end (try-lock; busy:
later, state `ready`; busy for a run found in `read_only`: give up, the tenant must not wait for an online
step), with four lanes a side (`openCopySide`; TS6DS07a opens one), and touching `updated_at` at least every 30 s,
so that a dead runner is seen. TS6DS07a looks at the runner's own lock before each commit on the target; here each
`setHosting` on the source needs the same look. The check of the client's URLs never stops a run that finds the
tenant read-only:
1. State `read_only` and `read_only_started_at`, only while no `abort_requested` is stored (same update;
   `tool_running`, TS6DS06d: state `ready`, later). Then `setHosting(source, 'read_only')`: it waits for every open
   write of the tenant and returns when each later one is refused; `window_lock` gives up.
2. Placements read once more (`type_move_running` gives up), then a `final` round.
3. State `verifying`; `verifyAndRepair` on four lanes with a throttle of its own, 100,000 rows a second and no
   pause for busy neighbours (the default would hold the tenant read-only behind them); then the hooks'
   `beforeSwitch`.
4. **Giving up**, on any failure so far: source `active`, committed first; state `ready`, `read_only_ended_at`,
   `error` one code; log `db.move_verify_failed` or `db.move_window_failed` (ids, table names, bucket counts).
   It is tried again until it works.

**Switch**, state `switching` first, each part safe to repeat:
1. the target still `active` in the registry, the route unchanged; each declared sequence of a copied table on the
   target past the copied maximum, only ever raised (`record_type_move_dirty.seq` is the one today);
2. `tenant.change_feed_epoch` on the target = the source's epoch (1 without a row) plus one, written as that
   value. Not `bumpFeedEpoch`: it writes in the tenant's current database, still the source;
3. target `active`;
4. platform, one transaction: `tenants.database_id` **and** `tenants.region`, move `switched`, `switched_at`,
   `read_only_ended_at`, `cleanup_after = switched_at + keepDays` (7);
5. source `moved` to `<target id>`, then `stats.sourceMoved = true`;
6. `deps.rebuildPointers({ tenantId, role })` for `client` and `admin` (`rebuildPointers(options: { tenantId?,
   tenantIds?, role?, onTenant? })`, `packages/jobs/src/rebuild.ts:100`, passed in: `packages/db` may not import
   it), then `stats.queueRebuilt = true`; then the hooks' `afterSwitch`.

**From `switching` on, only this leads back**: part 1 finds the target not `active`, or part 4 answers
`DATABASE_NOT_ACTIVE` or `DATABASE_IN_USE` (trigger `tenants_route_guard`). Then target `incoming` again,
committed, and give up as above. After **any** other error the outcome is unknown (the commit may have
happened): read `tenants.database_id` and the move's state on a new connection. Switched: go on with part 5. Not
switched: repeat the part. Not readable: keep trying, and touch neither hosting row.

**What a run finds, and what it does** (the steps after this one use this table; `-` is no row):

| Move state | Source row | Target row | Next action |
| --- | --- | --- | --- |
| `scheduled` | -, `active` | -, `moved` | preflight, then `copying` |
| `copying` | -, `active` | -, `moved`, `incoming` | set `incoming` if missing; go on from the cursor (upserts, a batch may repeat) |
| `ready` | -, `active` | `incoming` | rounds, online pass; the window when it is due |
| `read_only`, `verifying` | `read_only` | `incoming` | the window again from its lock on: the tenant cannot save, so at once, whatever the clock says |
| `read_only`, `verifying` | -, `active` | `incoming` | stopped before the flip or while giving up: finish giving up (`interrupted`) |
| `switching` | `read_only` | `incoming`, `active` | the parts from 1 on |
| `switching` | `active` | `incoming` | stopped while giving up: finish giving up |
| `switched` | `read_only`, `moved` | `active` | parts 5 and 6 until both marks are set; then nothing until `cleanup_after` |
| `cleaning` | `moved` | `active` | go on emptying the source (TS6DS07d) |
| any before `switching`, with `abort_requested` | -, `active`, `read_only` | `incoming`, `moved`, - | finish the abort (TS6DS07d) |
| `done`, `aborted`, `failed` | | | nothing |

Any other pair is refused with `not_hosted` and changes nothing.

**A correction to TS6DS07a.** In `scheduled`, a preflight whose only refusal is `online_step_running` no longer ends
the move as `failed`: that cause goes away by itself, and a new schedule needs a new notice. The move stays
`scheduled` with that `error` and is tried again (`later`). Its two cases in `runner.test.ts` change with it.

**Call points for hooks.** `packages/db/src/copy/hooks.ts` with the types `MoveHook` and `MoveHookContext` of
design 10.1 and `moveHooks()`, an empty list that TS6DS09 fills; `runMove` takes `deps.hooks ?? moveHooks()`.
One after the other: `preflight` after the engine's own checks and `beforeSwitch` as above, where a throw refuses
or gives up with the error's `code` when it matches `^[a-z_]+$`, else `hook_failed`; `afterSwitch`, where a throw
is logged (`db.move_hook_failed`), kept in `stats.hooks` and repeated by the next run, never undone.

## Read

- `docs/design/part-30.md` 2.4, 2.21, 5.4 cases 3 to 5, 10.1 "Moves across regions"; `packages/db/src/copy/*.ts`;
  migrations tenant `3001`, platform `3002` (`tenants_route_guard`); `packages/db/src/tenant-db.ts`
  (`routedTransaction`), `change-feed.ts` (`BUMP`); `packages/db/test/hosting/{enter,retry}.test.ts`, `kit.ts`

## Owns

- `packages/db/src/copy/{window,switch,hooks}.ts`, `move.ts`, `index.ts`;
  `packages/db/test/copy/{window,switch}.test.ts`, `kit.ts`, the cases named above in `runner.test.ts`

## Done when

- `pnpm test packages/db/test/copy packages/db/test/hosting` passes, with `window.test.ts` and `switch.test.ts`
  (`scratchMulti()` for a case that changes a registry row, else `multi`); no case over 5 s:
  - a client write held open across the flip is waited for and its rows are on the target; a later one is refused
    with `TenantMovingError`; reads and a neighbour's writes go on
  - each way of giving up: the tenant writes again on the source, state `ready`, the code; a window without its
    notice, an hour late, or with a reporting copy that stays behind never opens; once the copy sees the row it does
  - a case per row of the table; the runner killed between any two parts of the window and the switch and
    started again: `switched`, or, before `switching`, working on the source; never both rows `active` with a
    write accepted on both, never the epoch raised twice
  - the connection cut after the server committed part 4: the run goes forward; cut before: the part is
    repeated; the platform unreachable: no hosting row changes
  - a handle that cached the old route works on the target afterwards; an old feed cursor gets a new epoch; region
    and sequence follow; a target set to `draining`: given up
  - `rebuildPointers` after the switch only, for both roles, again on the next run after a throw; the three hook
    points: order, arguments, and a throw at each
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Abort by staff, cleaning (TS6DS07d); jobs (TS6DS07e); registering hooks (TS6DS09); alerts (TS6DS11c).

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

Fable, high: this step changes which database serves a tenant. Read `session.ts` and `hosting.ts` first, then the
lock protocol against `hosting.enter`, the order of the switch, the table above row by row, every exit that could
leave a tenant read-only or two databases active, and what a process with a stale route, or a report on a copy,
sees at each moment. **If the account's Fable usage is 70 % or more**, an Opus high review covers exactly these
points and names for each pair of switch parts the test that kills the runner there; the orchestrator then adds
the line to `autobuild/FABLE_OWED.md`.
