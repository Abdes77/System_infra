# TS9BS03 · Upkeep from the change log, rebuild and the daily comparison

## Outcome

Stored totals follow the records: a pass over the change log makes them hold every change committed up to a known
moment, and that moment is stored and never claimed too early. A rollup that can no longer be trusted is replaced by a new one, and
a comparison finds rows or members that are wrong. Fields whose value can change without the change log knowing (computed fields) can
never be part of stored totals.

## Read

- autobuild/steps/TS9B-common.md (all of it; section 2 items 3 to 8 decide this step)
- `sed -n '/^### 2.7/,/^### 2.12/p' docs/design/part-32.md`
- packages/records/src/store/rollup/maintain.ts, packages/records/test/rollup/maintain.test.ts and its support file
- packages/db/src/change-feed.ts, packages/db/migrations/tenant/0600_change_feed.sql, `RECORD_KINDS` in packages/db/src/write-path.ts
- packages/records/src/rollup/match.ts (`definitionAdvice`), constraints.ts, plan.ts, index.ts; packages/server/src/totals/shapes.ts; `writeComputed` in packages/records/src/store/computed.ts (its comment)
- packages/db/test/change-feed-read.test.ts and packages/db/test/held-conn.ts (a transaction held open; `waitForHorizonPast` of `@erp/db/testing`)

## Owns

- packages/records/src/store/rollup/sync.ts, its exports in index.ts, packages/records/test/rollup/sync.test.ts
- the refusal of computed fields in packages/records/src/rollup/{constraints,match,plan,index}.ts and packages/server/src/totals/shapes.ts, with added tests in their test files

## Do not change

- packages/db/src, packages/records/src/store/totals.ts, contract tests, any existing expectation of TS9M's tests

## Interfaces

Provide the functions of common section 3, `sync.ts`, exactly. In detail:

- **`readPass`**: one statement gives `pg_snapshot_xmin(pg_current_snapshot())`, `clock_timestamp()` and the tenant's epoch (no row: 1). It runs before the first row is read.
- **`syncBatch`**: at most `TOTALS_BATCH` change-log rows of the rollup's type with `txid >= cursor_txid`, after the position `after`, by `(txid, id)`; their record ids once each
  through `applyRecords`. Rows at or above the horizon are applied too. While rows are left it moves `cursor_txid` to the smaller of the last row's `txid` and `pass.horizon` and
  answers `next`; when none is left it sets `cursor_txid = pass.horizon`, `synced_at = pass.at` and answers `next: null`. The caller passes the rollup as re-read under the lock;
  one not `building` or `live` changes nothing. Neither `cursor_txid` nor `synced_at` ever goes back (another run may have finished a later pass).
- **`syncNeeded`**: a change-log row of the type with `txid >= cursor_txid` exists, or `synced_at` is null or older than 10 minutes. So an idle tenant writes about six small changes an hour.
- **`rebuildReasonOf`**: `epoch` when the epochs differ; `horizon` when `coalesce(synced_at, created_at)` is older than `TOTALS_REBUILD_AFTER_DAYS`; `config` when the type is gone or `defHash` differs; else null.
- **`rebuildRollups`**: in the caller's change: each named `building` or `live` rollup becomes `disabled` with the reason, and a new row with the same definition and source, a new id, state `building`, the current
  horizon and epoch is inserted. With `schema`: the hash is computed anew, and a definition the type no longer allows (type gone, or `definitionAllowed` false) gets no replacement. An `ids` entry in `disabled` is rebuilt as well (staff switch one on); an unknown id is skipped. A rollup is never brought back under its old id.
- **`checkSlice`**: reads only. First that `n` and `v` of the stored rows equal the sums over the members (rows on one side only count as wrong), then that the members of the next `TOTALS_CHECK_RECORDS` records after
  `check_after` (live records and members, wrapping at the end) equal `contributionSql` of the records. A record with a pending change-log row, or changed since the snapshot, is left out: a difference is
  reported only when upkeep cannot explain it. Both comparisons run on one snapshot (one statement each, rollup cursor re-read in it).
- **Computed fields**: a helper in `constraints.ts` says whether a field ref may be in stored totals: a system field, or a field without `computed`. `definitionAdvice` of the matcher (dimensions, date field, measured fields), `scopeFieldsOf`, `planRollups` and the extractors use it (advice `group` or `measure`; `unmappable`; `unplannable`), so a read
  rule or filter on a computed field goes the live way. `definitionAllowed(def, type): boolean` (no advice from `definitionAdvice`) is exported by `@erp/records/rollup-plan` for this step and for the staff procedures of TS9BS10.

## Tests: `sync.test.ts` and the test files of TS9M, names with these tags

- `sync-writers:` writers create, update and delete through the record store while a rollup is built and passes run in between, in any order; the end equals a fresh build
- `sync-above-horizon:` a transaction is held open, a later one commits, a pass runs: its change is in the rows, and `synced_at` is not before its commit; after the held one commits the next pass has both
- `sync-every-write:` each way the store writes a record reaches the rollup: create, update, remove, delete rules `clear` and `cascade` (`applyDeleteRules`), `fillNumbers`, an import; and
  `writeComputed` leaves no change-log row (the reason computed fields are refused)
- `sync-idle:` nothing pending and synced a minute ago: no write
- `rebuild-epoch:`, `rebuild-old:`, `rebuild-config:` (a field's type changed) give a new id with its reason and the old one is purged; `field-gone:` no replacement
- `computed-refused:` as dimension, date field, measured field and scope field: in match.test.ts, plan.test.ts and packages/server/test/totals/shapes.test.ts
- `check-row:`, `check-member:` a changed stored row, a changed member and a missing member are each found; a healthy rollup under writes never reports one

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s03` and `... cases s03 legacy` pass, twice in a row
- `pnpm test packages/records/test/rollup packages/server/test/totals` passes
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- Jobs, schedules and time budgets (TS9BS07); use at answer time (TS9BS05).
