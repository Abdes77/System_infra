# TS9BS04 · Upkeep from the change log, rebuild and the daily comparison

## Outcome

Stored totals follow the records: a pass over the change log makes them hold every change committed up to a known
moment, and that moment is stored and never claimed too early. A rollup that can no longer be trusted is replaced by a new one, and
a comparison finds rows or members that are wrong.

## Read

- autobuild/steps/TS9B-common.md (all of it; section 2 items 3 to 8 decide this step)
- `sed -n '/^### 2.7/,/^### 2.12/p' docs/design/part-32.md`
- packages/records/src/store/rollup/maintain.ts, packages/records/test/rollup/maintain.test.ts and its support file
- packages/db/src/change-feed.ts, packages/db/migrations/tenant/0600_change_feed.sql, `RECORD_KINDS` in packages/db/src/write-path.ts
- packages/records/src/rollup/match.ts (`definitionAllowed`, `defHash`)
- packages/db/test/change-feed-read.test.ts and packages/db/test/held-conn.ts (a transaction held open; `waitForHorizonPast` of `@erp/db/testing`)

## Owns

- packages/records/src/store/rollup/sync.ts, its exports in index.ts, packages/records/test/rollup/sync.test.ts
- packages/db/src/change-feed.ts and index.ts: only the export of its two SQL expressions (names `FEED_HORIZON_SQL`, `FEED_EPOCH_SQL`), and the list in packages/db/test/write-path/exports.test.ts

## Do not change

- the rest of packages/db/src, packages/records/src/rollup, packages/records/src/store/totals.ts, contract tests

## Interfaces

Provide the functions of common section 3, `sync.ts`, exactly. In detail:

- **`readPass`**: one statement gives the horizon, the tenant's epoch and `clock_timestamp()`, from the expressions `change-feed.ts` uses itself (export them; no second copy). It runs before the first row is read.
- **`syncBatch`**: at most `TOTALS_BATCH` change-log rows of the rollup's type with `txid >= cursor_txid`, after the position `after`, by `(txid, id)`; their record ids once each
  through `applyRecords`. Rows at or above the horizon are applied too. While rows are left it moves `cursor_txid` to the smaller of the last row's `txid` and `pass.horizon` and
  answers `next`; when none is left it sets `cursor_txid = pass.horizon`, `synced_at = pass.at` and answers `next: null`. The caller passes the rollup as re-read under the lock;
  one not `building` or `live` changes nothing. Neither `cursor_txid` nor `synced_at` ever goes back (another run may have finished a later pass).
- **`syncNeeded`**: a change-log row of the type with `txid >= cursor_txid` exists, or `synced_at` is null or older than 10 minutes. So an idle tenant writes about six small changes an hour.
- **`rebuildReasonOf`**: `epoch` when the epochs differ or `cursor_txid` is above `pass.horizon`; `horizon` when `coalesce(synced_at, created_at)` is older than `TOTALS_REBUILD_AFTER_DAYS`; `config` when the type is gone, `definitionAllowed` is false or `defHash` differs; else null.
- **`rebuildRollups`**: in the caller's change: each named `building` or `live` rollup becomes `disabled` with the reason, and a new row with the same definition and source, a new id, state `building`, the current
  horizon and epoch is inserted. With `schema`: the hash is computed anew, and a definition the type no longer allows (type gone, or `definitionAllowed` false) gets no replacement. An `ids` entry in `disabled` is rebuilt as well (staff switch one on); an unknown id is skipped. A rollup is never brought back under its old id.
- **`checkRows`**: the next keys after `checkRow` in the order `(bucket, kh)`: as many as hold at most 50,000 members together (their `n`), at least one and at most 500. In one statement (rows and members change in one commit, so one snapshot is always consistent) the stored `n` and `v` of the range
  equal the sums over the members of the range; a key that only one side has counts as wrong. The members are found through the index of the key, and summed with native `sum` per field and currency, not with `totals_sum`. A rollup without date and dimensions has one key with every member: it must
  still answer within a few seconds at 2,000,000 members (TS9BS15 times it). Never all rows against all members in one statement.
- **`checkMembers`**: the members of the next `TOTALS_CHECK_RECORDS` records after `checkAfter` (live records and members, wrapping at the end) equal `contributionSql` of the records. A record with a change-log row from the cursor on is left out: a difference is reported only when upkeep cannot explain it.

## Tests: `sync.test.ts`, names with these tags

- `sync-writers:` writers create, update and delete through the record store while a rollup is built and passes run in between, in any order; the end equals a fresh build
- `sync-above-horizon:` a transaction is held open, a later one commits, a pass runs: its change is in the rows, and `synced_at` is not before its commit; after the held one commits the next pass has both
- `sync-every-write:` each way the store writes a record reaches the rollup: create, update, remove, delete rules `clear` and `cascade` (`applyDeleteRules`), `fillNumbers`, an import; and
  `writeComputed` leaves no change-log row (the reason computed fields are refused)
- `sync-idle:` nothing pending and synced a minute ago: no write
- `rebuild-epoch:`, `rebuild-old:`, `rebuild-config:` (a field's type changed) give a new id with its reason and the old one is purged; `field-gone:` no replacement
- `cursor-ahead:` a cursor above the horizon is a rebuild, reason `epoch`
- `check-row:`, `check-member:` a changed stored row, a changed member and a missing member are each found; a healthy rollup under writes never reports one;
  `check-slices:` with a small limit the comparison of a rollup with many keys, and of one with a single key, ends after several slices and finds a wrong row in the last one

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s04` and `... cases s04 legacy` pass, twice in a row
- `pnpm test packages/records/test/rollup packages/db/test/write-path packages/db/test/change-feed-read.test.ts` passes
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- Jobs, schedules and time budgets (TS9BS08); use at answer time (TS9BS06).
