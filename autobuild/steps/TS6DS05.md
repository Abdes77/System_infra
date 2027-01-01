# TS6DS05 · Catch-up rounds

Group 1 (before the merge of `main`): this step needs nothing of tracks TS6A or T11F.

## Outcome

`packages/db/src/copy/catchup.ts` brings the target up to date with what the tenant changed while the bulk copy
ran, in rounds, while the tenant goes on working (Q30.54, design 2.20). Production does not call it yet
(TS6DS07a does).

- `readHorizon(lane)`: `pg_snapshot_xmin(pg_current_snapshot())` as text, a 64-bit number (`bigint` in
  JavaScript, never a number), as `packages/db/src/change-feed.ts` reads it.
- `catchUpRound({ source, target, tenantId, from, roundStart?, final, throttle, signal })` answers `{ next,
  recordIds, rows: Record<table, n>, startedAt, ms }`:
  1. The new horizon is read before the rows. The distinct `(type_id, record_id)` pairs of `tenant.change_log`
     with `txid >= from` and below that horizon (index `change_log_txid`), read in pages; a tenant with a
     million changed ids must not be held in one array of rows.
  2. `record` tables: for each page of ids, on the target the rows of those ids are deleted and the source's
     rows of those ids written, so a deleted or erased record and a removed link go too. A table with a second
     unique index first loses the rows of all ids of the page.
  3. `append` tables: rows with any `since` column at or after the round's start of the round before minus
     `OVERLAP_MS = 120_000` (a UUID version 7 id gives its time; `packages/db/src/id.ts`), and the `open` rows
     of both sides: a row open on the target is read again from the source by its key. A `parent` table follows
     its parent's rows of the round.
  4. `whole` tables: read in full, rows the source no longer has deleted, changed ones written; one transaction
     per table on the target.
  5. `next` is the horizon of step 1.
- `final: true` (the window: the tenant's writes have stopped): no upper bound on `txid`. The horizon is the
  lowest transaction still running in the whole cluster, so another tenant's long transaction would otherwise
  hide committed changes of this one.
- `enough(result)`: true when a round named fewer than 1,000 record ids or took under 30 s.
- A round killed half-way and run again with the same `from` gives the same result.

What a round may miss (background fills; daily clean-ups that delete old rows of `append` tables: `command_log`,
`jobs_done`, `outbox`, `connector_calls`, step runs, receipts, `notifications`) is found and repaired by
TS6DS06, once online before the window (TS6DS07a) and once in it. The rounds only make the window short.

## Read

- `docs/design/part-30.md` 2.20; `docs/design/part-06.md` 10.4
- `packages/db/src/copy/*.ts` and `packages/db/test/copy/kit.ts` (TS6DS02 to TS6DS04)
- `packages/db/src/change-feed.ts` (the header and `readChanges`),
  `packages/db/migrations/tenant/0600_change_feed.sql` (`tenant.change_log`), `packages/db/src/write-path.ts`
  `writeFeed`
- `packages/db/src/testing.ts`: `waitForHorizonPast` (why a first poll is never asserted; it knows only the
  run's own databases, so `kit.ts` gets a bounded wait of its own on a lane)
- `packages/records/test/records-split-store.test.ts` (how a test drives the record store; import it here by
  relative path, `../../../records/src/index.ts`, and add no dependency to `packages/db/package.json`),
  `packages/db/src/tenant-db.ts` `tenantDbFor`

## Owns

- `packages/db/src/copy/catchup.ts`, `packages/db/test/copy/catchup.test.ts`, additions to
  `packages/db/test/copy/kit.ts`

## Interfaces

- Consumes `writeRows`, `copyTenant`, `readTenant`, `writeTenant`, `MOVE_POLICIES`.
- Provides `readHorizon`, `catchUpRound`, `enough`, `RoundResult` to TS6DS07a and TS6DS07b.

## Done when

- `pnpm test packages/db/test/copy/catchup.test.ts` passes. The scratch database holds the platform tables too,
  so the test inserts its tenant there and writes through the product's own paths with `tenantDbFor(…, 'client',
  env)`. Between the bulk copy and the rounds, and between rounds:
  - records created, updated, deleted and restored through the record store (index, search, links, versions and
    counters included) and `commitChange` for roles and settings
  - outbox rows processed and failed on the source, `jobs_done` rows for old events, audit rows
  - a transaction held open across the horizon of a round: its rows come with a later round
  - then a `final` round with another tenant's transaction still open: every copied table is equal on both sides
    (`sameRows`), the neighbours unchanged
- a round killed after each of its parts and run again ends equal
- the lookups by record id use an index for `records_v2`, `record_index_v2`, `record_versions`, `record_links`
  and `search_index` (`EXPLAIN` cases); one that cannot is named in the report with its effect
- no test waits on a wall clock except for the horizon (bounded wait); the file at most 30 s, no case over 5 s
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Deciding when to run rounds, states, the window (TS6DS07a, TS6DS07b); verification (TS6DS06).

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
- **Files the unmerged tracks change** are not touched, by the builder or the reviewer (the gate compares them):
  `package.json`, `pnpm-lock.yaml`, `.env.example`,
  `packages/db/src/{index,contract,env,migrate,platform-api,tenant-db,testing,dated-parts,logs,storage}.ts`,
  `packages/db/package.json`, `packages/db/migrations/**`, `packages/db/test/write-path/exports.test.ts`,
  `packages/db/test/client-role.extras.json`, `tools/db/lib.mjs`, `tools/db/global-setup.mjs`,
  `tools/contract-frozen.json`, `docs/**`, `packages/i18n/locales/**`. Do not copy or imitate code of those
  tracks. A decision goes into your report as a line starting `DECISIONS:` (not into `docs/DECISIONS.md`,
  whatever the general rules say: TS6DS01a writes them there).
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
