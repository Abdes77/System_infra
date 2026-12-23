# TS6DS07c · The purge of the copy a move leaves behind

Group 2. A step of its own because a mistake here deletes a customer's live data.

## Outcome

`emptyTenant({ databaseId, tenantId, expect, env, limit = 1000, signal, beforeTable })` in
`packages/db/src/copy/purge.ts` deletes every row of one tenant in **one named database**, and only while the
tenant lives in another one (Q30.57; design 2.21 "Cleaning"). TS6DS07d uses it for the cleaning (`expect:
'moved'`, the source) and for the abort (`expect: 'incoming'`, the target). Both callers must name `expect`;
there is no default.

- **It never looks the database up.** It opens `databaseId` itself (`openCopySide(databaseId, env, 1)`) and calls
  the owner functions `tenant_fn.purge_order()` and `tenant_fn.purge_tenant_batch(tenant, table, limit)` on that
  connection. Never `purgeTenantBatch`, `purgeOrder` or `purgeTenantData` of `@erp/db`: they act in the tenant's
  **current** database, after the switch the one with the live rows (the warning is in the review of TS6B). A test
  scans `packages/db/src/copy` and `tools/db/move.mjs` for the three names. Never `tenant_fn.purge_tenant`.
- **Two conditions, both read again in every batch, so that they hold for the rows that batch deletes:**
  1. the registry: `platform.tenants.database_id` is not `databaseId`, and the tenant's row exists;
  2. the emptied database itself: its `hosting.settings` `database_id` is `databaseId`, and its own hosting row of
     the tenant is `expect`.
- **How they hold.** One batch is:
  1. on the platform connection `begin`, then `select database_id … for share` on the tenant's row, kept open: the
     switch of any move updates that row and has to wait, so the route stays as it was read;
  2. on the database's connection `begin`, `pg_advisory_xact_lock(hashtextextended('erp:hosting:' || tenant, 0))`,
     the exclusive lock every change of the hosting state takes first (`setHosting`): the state stays as it is
     read next, and no write of the tenant is open there;
  3. only now, in a statement after the lock, the hosting row and the own id are read;
  4. `purge_tenant_batch`, in the same transaction;
  5. a statement in the platform transaction proves that it is still open; then `commit` on the database, then on
     the platform. A lost connection on either side rolls the batch back or, at the last `commit`, leaves it done:
     both are right.
  Both locks wait at most 5 s (`lock_timeout`), then the batch is tried again; the share lock is held for one
  batch at most.
- **Refusing is loud.** A condition that does not hold throws `MoveSafetyError` with `code` (`lives_here`,
  `tenant_unknown`, `state_differs`, `own_id_differs`), the ids and the state found; nothing of that batch is
  deleted. It never answers 0 as if the work were done. The caller stores the code in `error`.
- It ends when a whole pass over `purge_order()` found every table empty, and answers the rows per table. It can
  be stopped between batches and started again; `beforeTable(name)` is awaited before each table, and a throw
  stops the purge there (TS6DS11d waits for an archive run with it). Generated tables (`rt_m_…`) are emptied like the others and stay.
  The tenant's rows in `jobs.due` and `jobs.failures`, its ledger in `meta` and its hosting row are not touched: a
  pointer is a hint, a failure is evidence, and the `moved` row refuses a stale route for ever.
- **Guards.** `emptyTenant` is an opener of a tenant database. `packages/db/test/write-path/exports.test.ts`:
  `purge.ts` on the list of files that open a transaction, if its scan names it, and neither `emptyTenant` nor
  `openCopySide` among the functions of the entry. `packages/server-admin/test/tenant-access/logged.test.ts`:
  `emptyTenant` in `DIRECT` and `OPENER`, so that staff code that ever names it is caught.
- `docs/design/part-11.md` (sections "Moving a tenant" and "Later tracks", lines 882 and 948) and
  `docs/ARCHITECTURE.md` (line 7218) still tell a move to use `purgeTenantBatch`: correct those sentences.

## Read

- `packages/db/migrations/tenant/1135_purge_batch.sql`, `3001_hosting.sql`; `packages/db/src/purge.ts` (why it is
  not used); `packages/db/migrations/platform/3002_database_placement.sql`
- `packages/db/src/copy/{open,hosting,rows,switch}.ts`; `packages/db/test/copy/kit.ts`

## Owns

- `packages/db/src/copy/{purge,index}.ts`, `packages/db/test/copy/purge.test.ts`, `kit.ts`; the two guard tests;
  the three sentences in `docs/`

## Interfaces

- Provides `emptyTenant` and `MoveSafetyError` to TS6DS07d, TS6DS11d and TS6DS12.

## Done when

- The tests were written first and **seen red** against a version that calls `purgeTenantBatch` for each table:
  the report quotes the failing cases. That version is not committed.
- `pnpm test packages/db/test/copy/purge.test.ts` passes on `scratchMulti()`; every case compares the sums of the
  live copy and of a neighbour in both databases before and after (`tenantSums`); no case over 5 s:
  - pointed at the database the tenant lives in now, for each hosting state and both values of `expect`: throws
    `lives_here`, 0 rows gone. The registry elsewhere but the state `active`, `read_only`, `incoming` or none with
    `expect: 'moved'`: throws, 0 rows gone. The registry here and the state `moved` (the two disagree): the same
  - **a move rolled back** between the switch and the cleaning (route and states put back to the source): throws,
    nothing live is deleted. **A to B to A**: after the second switch a purge of A for the first move throws; a
    purge of B empties B only
  - the state or the route changes **between two batches**: the next batch throws, and exactly the rows of the
    batches before are gone. A change that comes **during** a batch, held open by the test between its check and
    its delete: `setHosting` and the switch's update both wait until the batch has committed
  - each connection lost at each point of a batch; stopped and started again; a tenant with a generated table;
    the normal case ends with every table of schema `tenant` empty for the tenant
- `pnpm test packages/db/test/write-path packages/server-admin/test/tenant-access` passes
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- When a cleaning or an abort runs, and the states of the move (TS6DS07d); archive runs (TS6DS11d).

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

Fable, high: the review this step owes before the merge. Ask of every delete: on which connection does it run, what
did it read in the same transaction, and which lock keeps that true until the commit? Try to delete one live row:
a move back, two runners, a purge that was stopped for a week, a database reached under a second id, a registry
row edited by hand, a connection that comes back as another backend. **If the account's Fable usage is 70 % or
more**, an Opus high review that did not see the work covers exactly these points and writes for each condition
the test that removes it; the orchestrator then adds the line to `autobuild/FABLE_OWED.md`.
