# TS6DS06 · Verification and repair

Group 1 (before the merge of `main`): this step needs nothing of tracks TS6A or T11F.

## What the earlier steps found (added 23 December 2026; it changes no requirement)

- `writeRows` and `copyTable` take a `CatalogTable` from `copiedTables(...)` (`bulk.ts`), not a table name, so that no batch
  reads the catalog. `bulk.ts` also exports what a reader needs and must not be written twice: `readTable`,
  `cursorBatches`, `batchLimit`, `paceOf`, `textColumns`, `typedRows`, `keysetRead`, `tableSql`, `laneOf`. `kit.ts` has
  `copyPair`, `seedEveryTable`, `rowsByTable`, `sameRows`, `sameTenant`, `withOneCatalog`, `horizonPassed`.
- Changes the rounds cannot see are left to this step: "For the later steps" in `autobuild/reports/TS6DS02.md`, and an
  `append` row whose transaction stayed open for over two minutes across the start of a round.
- The target's statistics can be missing or older than the tenant; two statements of `bulk.ts` ran for minutes because of
  it ("Fixed" in `autobuild/reports/TS6DS04.review.md`, "Deviations" in `autobuild/reports/TS6DS05.md`). Check the
  statements of the repair for the same trap.
- Test files that kill or repeat work got near 30 s under the load of a full verify (`autobuild/reports/TS6DS05.md`,
  Findings). Plan the two files of this step well below it.

## Outcome

`packages/db/src/copy/verify.ts` proves that both databases hold the same rows of a tenant, every row, never a
sample, and copies again what differs (Q30.55, design 2.21 step 3). It is what makes a move right; the rounds
before it only make it fast. Production does not call it yet (TS6DS07b does).

- `verifyTable({ source, target, tenantId, table })`: per bucket on both sides at once, the row count and a sum
  of row hashes. Bucket: `hashtextextended(<primary key columns as one text>, 0) & (B - 1)`, `B` = 64, or 1,024
  above 1,000,000 rows of the table for the tenant (one `B` for both sides, from the larger count). Sum:
  `sum((('x' || left(md5(<row text>), 16))::bit(64)::bigint)::numeric)`. Answers `{ table, buckets, rows,
  differing: number[] }`.
- **The row text** is `row(<every column that is not generated, in name order>)::text`, not `row_to_json(t)` of
  the design: that depends on the column order of the table, which can differ between two databases whose
  migrations were applied in another order, and cannot tell a jsonb `null` from an SQL null. The settings of
  `session.ts` make the text the same on both sides.
- `verifyTenant({ source, target, tenantId, onTable, signal })`: every copied table, largest first, one table
  per lane pair, so at most four connections on each side.
- `repairBuckets({ source, target, tenantId, table, buckets, differing })`: for each differing bucket, on the
  target the bucket's rows are deleted and the source's written (`writeRows`), in transactions of the batch
  size, so a bucket of a big table does not become one huge transaction.
- `verifyAndRepair({ …, rounds = 3 })`: verify; repair what differs; check those tables again; at most three
  repair rounds. Answers `{ ok, rounds, repaired: [{ table, buckets }], differing: [{ table, buckets }] }`. It
  never throws for a difference: the caller abandons the window. `rounds = 1` is the online pass of TS6DS07a,
  while the tenant works: differences left over are normal there.
- **The engine as a whole**, on the scratch pair: `copyTenant`, writes, rounds, a `final` round, then
  `verifyAndRepair` finds nothing to repair. This is the walking skeleton of the track.

## Read

- `docs/design/part-30.md` 2.21 step 3
- `packages/db/src/copy/*.ts`, `packages/db/test/copy/kit.ts`, `packages/db/test/copy/catchup.test.ts` (TS6DS02
  to TS6DS05)

## Owns

- `packages/db/src/copy/verify.ts`, `packages/db/test/copy/verify.test.ts`,
  `packages/db/test/copy/engine.test.ts`, additions to `packages/db/test/copy/kit.ts`

## Interfaces

- Provides `verifyTable`, `verifyTenant`, `verifyAndRepair`, `bucketCount`, `bucketSql` to TS6DS07b and
  TS6DS08a, and to the tests of TS6DS12 and TS6DS13a (canaries: per-table counts and sums of one side:
  `tenantSums(side, tenantId)`).

## Done when

- `pnpm test packages/db/test/copy/verify.test.ts packages/db/test/copy/engine.test.ts` passes:
  - equal sides: no bucket differs, in every copied table, with rows in every table
  - planted on the target, for one table of each policy: a missing row, an extra row, one changed value, one
    microsecond, jsonb `null` for SQL null: found in exactly the right bucket and repaired
  - two rows that differ in opposite ways are found; a table with another column order on the target verifies
    equal
  - a difference that comes back after every repair (a trigger in the scratch database that does fire: `enable
    always`) ends `ok: false` after three rounds and names the table
  - both bucket counts (the limit is a parameter for the test); a neighbour's rows never enter a sum
- `verifyTenant` holds at most four connections per side; the two files take at most 30 s, no case over 5 s
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Abandoning the window, states, logs and alerts (TS6DS07b, TS6DS11c); how long a check takes (TS6DS08a,
  TS6DS13b).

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
