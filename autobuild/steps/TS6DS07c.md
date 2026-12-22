# TS6DS07c · Abort, cleaning, and jobs that meet the window

Group 2.

## Outcome

A move can be given up before its switch, the old copy goes away seven days after it, and background jobs wait
out the window (Q30.57; design 2.21 "Cleaning" and "Abort"). `packages/db/src/copy/clean.ts`.

- **Emptying names its database.** `emptyTenant(side, tenantId, { limit = 1000, signal })` calls the owner
  functions `tenant_fn.purge_order()` and `tenant_fn.purge_tenant_batch(tenant, table, limit)` **on the
  connection of the side it is given**, until every table answers 0. Never `purgeTenantBatch` or
  `purgeTenantData` of `@erp/db`: both look up the tenant's **current** database, so after the switch they would
  delete the live data of the tenant, and during an abort the source. Before the first batch and before each
  table, `emptyTenant` reads the platform's route and the side's hosting row and refuses (`MoveSafetyError`)
  unless the route names another database and the row is `incoming` (abort) or `moved` (cleaning).
- It never calls `tenant_fn.purge_tenant`. The tenant's rows in `jobs.due` and `jobs.failures` stay: a pointer
  is a hint and a failure is evidence.
- **Abort** `abortMove(id, deps)`, in every state before `switching`: `scheduled` → `aborted` at once; later, in
  this order: `abort_requested` stored in the cursor (committed: the intent survives a kill), source `active` if
  it was `read_only`, the target emptied, its hosting row put back to `stats.targetHostingBefore` (a `moved` row
  of an earlier stay returns; removed only when there was none, because without a row the lazy rule of
  `hosting.enter` would serve the tenant there), state `aborted`. A running runner sees `abort_requested` (also
  set by staff, TS6DS11a) between batches and rounds and aborts itself; `runMove` finishes an abort it finds and
  never copies on; the command waits for the runner's lock. From `switching` on it is refused with the state.
  The states: the table in `autobuild/steps/TS6DS07b.md`.
- **Cleaning** in `runMove`, from `cleanup_after` on: `cleaning`, `emptyTenant` on the source, `done`. The
  `moved` row stays for ever. Resumable; `failed` never: a stopped cleaning stays `cleaning` and goes on.
- **Jobs.** A queue job of the tenant whose handler or commit meets `TenantMovingError`, or `TenantMovedError`
  or `TenantNotHostedError` that outlived the retry, is tried again after 30 s without using an attempt, exactly
  as `TenantBusyError` is in `packages/jobs/src/run.ts`. Otherwise ten retries could run out in a long window
  and an event would count as failed for good. And in `runJob`, a job with a `ref` whose `queue.databaseId` is
  not the database the tenant's runtime names now ends `skipped`: the pointer written on the target owns the
  event, and the queue's exclusive key works inside one database only, so its outside calls could otherwise
  happen twice. A job without a `ref` goes on.

## Read

- `docs/design/part-30.md` 2.21 (from step 5), 5.4 case 6
- `packages/db/src/copy/*.ts`; `packages/db/migrations/tenant/1135_purge_batch.sql`; `packages/db/src/purge.ts`
  (why it is not used)
- `packages/jobs/src/run.ts` from `runJob` on, and the test of `TenantBusyError` (`grep -rl TenantBusyError
  packages/jobs/test`)

## Owns

- `packages/db/src/copy/{clean,move,index}.ts`, `packages/db/test/copy/clean.test.ts`,
  `packages/db/test/copy/kit.ts`; the few lines in `packages/jobs/src/run.ts` with a case in
  `packages/jobs/test`

## Interfaces

- Provides `abortMove`, `emptyTenant`, `MoveSafetyError` to TS6DS08b, TS6DS11a, TS6DS12.

## Done when

- `pnpm test packages/db/test/copy/clean.test.ts` passes on target `multi`:
  - an abort from `scheduled`, `copying`, `ready`, `read_only` and `verifying`: the tenant writes on the source,
    no row of it in a copied table of the target, no hosting row there, the neighbour in the target unchanged
    (`tenantSums`); refused from `switching`, `switched` and `cleaning`
  - `abort_requested` set while the runner copies: it stops within one batch; an abort killed after each part
    and a `runMove` after it: `aborted`, never a copy that goes on over emptied tables; a move back that is
    aborted leaves the old `moved` row and an app role is refused there
  - cleaning before `cleanup_after` does nothing; after it, the source is empty, the `moved` row stays, a stale
    route is still refused, the live copy on the target is unchanged (sums before and after) and the source's
    neighbour too; killed after each table and started again
  - `emptyTenant` pointed at the database the platform routes to deletes nothing and throws, for each hosting
    state
  - a move back after the cleaning passes the preflight
- the job cases: a job during `read_only` is `again`, no attempt used; an event that waits on both queues after
  the switch runs once, on the target; a job without a `ref` on the old queue runs
- `pnpm test packages/db/test/copy packages/jobs` passes; no case over 5 s
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The staff "Cancel" (TS6DS11a); a deletion of the tenant while the old copy exists (TS6DS11b).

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

The danger is deleting the live copy. Trace, for the abort and for the cleaning, which connection each delete
runs on and what stops it if the platform's route is not what the runner believes. The Fable review of TS6DS14
reads this file again.
