# TS6DS08a · What a move will cost: sizes and the expected window

Group 1 (before the merge of `main`): this step needs nothing of tracks TS6A or T11F.

## What the earlier steps found (added 23 December 2026; it changes no requirement)

- `verify.ts` as built: `verifyTable` reads each side once, **always with 1,024 buckets** (`MANY_ROWS`, `bucketCount` only
  decide how many are added up afterwards), so `B` of the sample is 1,024 for every table. `verifyTenant` takes the largest
  first by bytes on disk of the smaller side. `rowHashSql` is exported for the timed sample; use it, `bucketSql`,
  `copiedTables`, `textColumns` and `tableSql` (`bulk.ts`) instead of writing them again. They take a `CatalogTable`.
- Statistics can be missing or older than the tenant: check that the sample's statements stay one pass over the tenant's rows
  of a table (`autobuild/reports/TS6DS06.md`, Findings).
- `kit.ts` has `copyPair`, `registerTenant`, `seedEveryTable`, `rowsByTable`, `withOneCatalog`.

## Outcome

Before a move is announced, staff must be able to say how long the workspace will be read-only.
`packages/db/src/copy/plan.ts` measures it on the source alone, without writing anything (the measuring part of
Q30.59, design 2.23). The command `pnpm db:move plan` (TS6DS08b) prints it and stores the minutes.

- `measureTenant({ source, tenantId, clock?, signal })` answers `{ tables: [{ table, policy, rows, bytes }],
  rows, bytes, refusals }`: rows counted for the tenant; bytes as `sum(pg_column_size(t.*))` over at most 10,000
  of its rows, scaled to the count; `refusals` holds the `whole` tables above `WHOLE_MAX_ROWS`.
- `estimateWindow({ source, tenantId, tables, clock? })` answers `{ seconds, minutes }`: the time `verifyTenant`
  will need, plus a last round, from a timed sample of 1 % of the buckets of the largest tables:
  - one bucket is chosen by a condition on the key's hash, so PostgreSQL reads every row of the tenant whatever
    the share. Time the scan that only counts (`t0`) and the scan that also hashes the sample (`t1`): the
    estimate for a table is `t0 + (t1 - t0) * B / sampled`. Multiplying the whole sampled time by 100 would
    promise a window many times too long.
  - tables are spread over four lanes as `verifyTenant` does (the largest first), the target is taken to be as
    fast as the source, and `WINDOW_FLOOR_SECONDS = 30` is added for the last round and the switch.
  - `minutes` is rounded up, at least 1.
- Reads only through `readTenant` of `session.ts`; `bucketSql` and `bucketCount` of `verify.ts` make the same
  buckets as the real check. Clock injected, so the arithmetic is tested without waiting.

## Read

- `docs/design/part-30.md` 2.21 step 3 and 2.23 (second item)
- `packages/db/src/copy/policies.ts`, `session.ts`, `verify.ts`, and `packages/db/test/copy/kit.ts`

## Owns

- `packages/db/src/copy/plan.ts`, `packages/db/test/copy/plan.test.ts`

## Interfaces

- Provides `measureTenant`, `estimateWindow`, `TenantSize`, `WindowEstimate` to TS6DS08b.

## Done when

- `pnpm test packages/db/test/copy/plan.test.ts` passes: counts per table equal the rows planted for the tenant
  and not those of its neighbour; bytes within a factor of two for a table with known row sizes; the estimate's
  arithmetic for given `t0`, `t1`, `B` and table sizes over four lanes, with an injected clock; an empty tenant
  gives 1 minute; nothing is written (row counts and `pg_current_wal_lsn` are not needed: the statements run in
  `begin read only`)
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The command, writing `expected_minutes` (TS6DS08b); measuring a real move (TS6DS13b).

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
