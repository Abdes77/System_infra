# TS6DS07b · The window, the verification and the switch

## Outcome

At the announced time the workspace becomes read-only, the last changes are copied, every row is checked, and
the tenant is served from the new database; or, if anything is wrong, it goes on working from the old one as
before (Q30.55, Q30.56; design 2.21): `packages/db/src/copy/window.ts` and `switch.ts`, called by `runMove`,
which then runs from `scheduled` to `switched`; `MoveDeps` gains `now`, `keepDays`, `rebuildPointers`, `hooks`.

**When.** At `window_at`, by the injected clock. `now: true` only for a move with `notice_hours = 0`. The window
does not open, state stays `ready` and `error` is set, when it is more than 60 minutes late (`window_missed`:
nobody was told of that time) or when `notice_hours > 0` and `notice_sent_at` is empty (`notice_missing`). First
`movePreflight` is repeated (`resuming`): a migration, a policy, a worker or a registry row may have changed
since the copy.

**Window**, holding `erp:online:meta` of the platform database from before the flip to the end (try-lock; busy:
later, state `ready`; busy for a run found in `read_only`: give up, the tenant must not wait for an online
step), and touching `updated_at` at least every 30 s, so that a dead runner is seen:
1. State `read_only` and `read_only_started_at`, only while no `abort_requested` is stored (same update). Source
   `hosting.set_state(tenant, 'read_only')`, committed. Then `pg_advisory_lock(hashtextextended('erp:hosting:'
   || tenant, 0))` on a source connection of its own, and release: every write transaction holds the shared form
   from its first statement, so then no older write is open and every later one is refused. At most 60 s
   (`window_lock`).
2. A `final` round.
3. State `verifying`; `verifyAndRepair`; then the hooks' `beforeSwitch`.
4. **Giving up**, on any failure so far: source `active`, committed first; state `ready`, `read_only_ended_at`,
   `error` one code; log `db.move_verify_failed` or `db.move_window_failed` (ids, table names, bucket counts).
   It is tried again until it works.

**Switch**, state `switching` first, each part safe to repeat:
1. the target still `active` in the registry, the route unchanged; the target's sequences of copied tables past
   the copied maximum (no table has one today; a scratch table proves it);
2. `tenant.change_feed_epoch` on the target = the source's epoch (1 without a row) plus one, written as that
   value. Not `bumpFeedEpoch`: it writes in the tenant's current database, still the source;
3. target `hosting.set_state(tenant, 'active')`;
4. platform, one transaction: `tenants.database_id` **and** `tenants.region`, move `switched`, `switched_at`,
   `read_only_ended_at`, `cleanup_after = switched_at + keepDays` (7);
5. source `hosting.set_state(tenant, 'moved', <target id>)`, then `stats.sourceMoved = true`;
6. `deps.rebuildPointers(tenantId, role)` for `client` and `admin` (`rebuildPointers` of `@erp/jobs`, passed in:
   `packages/db` may not import it), then `stats.queueRebuilt = true`; then the hooks' `afterSwitch`.

**From `switching` on, only this leads back**: part 1 finds the target not `active`, or part 4 answers
`DATABASE_NOT_ACTIVE` or `DATABASE_IN_USE` (trigger `tenants_route_guard`). Then target `incoming` again,
committed, and give up as above. After **any** other error the outcome is unknown (the commit may have
happened): read `tenants.database_id` and the move's state on a new connection. Switched: go on with part 5. Not
switched: repeat the part. Not readable: keep trying, and touch neither hosting row.

**What a run finds, and what it does** (TS6DS07a, TS6DS07c and TS6DS08b use this table; `-` is no row):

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
| `cleaning` | `moved` | `active` | go on emptying the source (TS6DS07c) |
| any before `switching`, with `abort_requested` | -, `active`, `read_only` | `incoming`, `moved`, - | finish the abort (TS6DS07c) |
| `done`, `aborted`, `failed` | | | nothing |

Any other pair is refused with `not_hosted` and changes nothing.

**Call points for hooks.** `packages/db/src/copy/hooks.ts` with the types `MoveHook` and `MoveHookContext` of
design 10.1 and `moveHooks()`, an empty list that TS6DS09 fills; `runMove` takes `deps.hooks ?? moveHooks()`.
Called one after the other: `preflight` after the engine's own checks and `beforeSwitch` as above, where a throw
refuses or gives up with the error's `code` when it matches `^[a-z_]+$`, else `hook_failed`; `afterSwitch`,
where a throw is logged (`db.move_hook_failed`, name and move id), kept in `stats.hooks` and repeated by the
next run, never undone.

## Read

- `docs/design/part-30.md` 2.4, 2.21, 5.4 cases 3 to 5, 10.1 "Moves across regions"
- `packages/db/src/copy/*.ts`; `packages/db/migrations/tenant/3001_hosting.sql`;
  `packages/db/migrations/platform/3002_database_placement.sql` (`tenants_route_guard`)
- `packages/db/src/tenant-db.ts` (`inTenantTransaction`, `databaseIdOf`), `packages/db/src/change-feed.ts`
  (`readChanges`, `BUMP`)
- `packages/db/test/hosting/{enter,retry}.test.ts` (two connections, a held transaction);
  `packages/db/test/copy/kit.ts`

## Owns

- `packages/db/src/copy/{window,switch,hooks}.ts`, `move.ts`, `index.ts`;
  `packages/db/test/copy/{window,switch}.test.ts`, `kit.ts`

## Done when

- `pnpm test packages/db/test/copy packages/db/test/hosting` passes, with `window.test.ts` and `switch.test.ts`
  (`scratchMulti()` for a case that changes a registry row, else `multi`); no case over 5 s:
  - a client write held open across the flip ends and its rows are on the target; a later one is refused with
    `TenantMovingError`; reads and a neighbour's writes go on
  - each way of giving up: the tenant writes again on the source, state `ready`, the code; a window without its
    notice or an hour late never opens
  - a case per row of the table; the runner killed between any two parts of the window and the switch and
    started again: `switched`, or, before `switching`, working on the source; never both rows `active` with a
    write accepted on both, never the epoch raised twice
  - the connection cut after the server committed part 4: the run goes forward; cut before: the part is
    repeated; the platform unreachable: no hosting row changes
  - a handle that cached the old route reads and writes on the target afterwards; an old feed cursor gets a new
    epoch; `tenants.region` follows; a target set to `draining` meanwhile: given up
  - `rebuildPointers` after the switch only, for both roles, again on the next run after a throw; the three hook
    points: order, arguments, and a throw at each
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Abort by staff, cleaning, jobs that meet the window (TS6DS07c); registering hooks, the region rule (TS6DS09);
  alerts (TS6DS11c).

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

## For the reviewer

Fable, high: this step changes which database serves a tenant. Read `session.ts` first, then the lock protocol
against `hosting.enter`, the order of the switch, the table above row by row, every exit that could leave a
tenant read-only or two databases active, and what a process with a stale route sees at each moment. **If the
account's Fable usage is 70 % or more**, an Opus high review covers exactly these points and names for each pair
of switch parts the test that kills the runner there; the orchestrator then adds the line to
`autobuild/FABLE_OWED.md`.
