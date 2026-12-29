STATUS: DONE

# TS9BS04 · Upkeep from the change log, rebuild and the daily comparison

`packages/records/src/store/rollup/sync.ts`, exported from `@erp/records/rollup-maintenance`: a pass over the change log,
the rebuild, and the comparison of rows and of members, with the signatures of common section 3.

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s04` and `... cases s04 legacy`, each twice, in turn: `ts9b-checks cases s04: ok`, four times.
- `pnpm test packages/records/test/rollup packages/db/test/write-path packages/db/test/change-feed-read.test.ts`:
  15 files passed, 509 tests passed.
- Full `pnpm verify`, first run: `verify: ok in 1809.5 s`, `TS9B-EXIT 0`; 57,685 tests passed, 48 skipped (none of this step), 0 failed.

Verify: exit 0

**The tests catch faults.** Nine faults were put into `sync.ts` one at a time and taken out again (reading only below the horizon, claiming the
last row's number above it, a cursor or a time that goes back, no exception for pending changes, no check for keys without a row between or
after the rows, no check for a missing field, no exception for a switched-off rollup). Each made at least one test fail.

**Speed of `checkRows`**, 2,000,000 members, two measured fields, one of them in two currencies, in a scratch database that is deleted again:

| Rollup | Time per slice |
|---|---|
| one key (no date, no dimensions) | 3.9 s |
| 50 keys | 0.55 s |
| 500,000 keys | about 30 ms |

Each further field or currency adds about 1 s to the single key. `checkMembers` and `syncBatch` were not timed at that size.

## What later steps use

- **TS9BS08:** read the pass **after** the rollup, or under the same lock, before `rebuildReasonOf`. If another run finished a later pass in
  between, the cursor lies above an older horizon, and that reads as `epoch`: a needless rebuild.
- **TS9BS08:** `syncBatch` always writes the rollup row. Ask `syncNeeded` first; that is what keeps an idle tenant quiet.
- **TS9BS08:** a single key of 2,000,000 members takes most of a 4 s slice, and more than 5 s with more fields. That fits a worker's limit of 30 s, not the 5 s of an API process.
- **TS9BS08:** `checkRows` and `checkMembers` answer `ok: true, next: null` for a rollup that is not active (`checkMembers`: not `live`), because its data
  is being deleted. `saveCheck` then throws `TotalsBusy`. `checkMembers` can throw a data error (`isDataError`); log its code only.
- **TS9BS05:** `FEED_HORIZON_SQL` and `FEED_EPOCH_SQL` are expressions for a select list. The epoch needs the tenant's id as `$1`.
- **TS9BS11:** `rebuildRollups` reports `inserted: 0` when an active rollup has the definition already.
- An old rollup that holds no data is deleted by `insertRollup` during its own rebuild, so its reason is then gone too.

Reused:
- `applyRecords`, `contributionSql`, `insertRollup`, `setRollupState`, `storedRollups`, `updateRollups`, `lockTotals`, `purgeBatch`, `tableOf`,
  `definitionAllowed`, `defHash`, the `TOTALS_*` constants, `tenant.totals_key`; the feed's horizon and epoch expressions, now used by `readChanges` and `readPass` alike.
- In the tests: `test/rollup/support.ts`, `ruleSchema` and `drainRules` of `test/links/delete-rules-fixture.ts`, `fillNumbers`, `writeComputed`, `bumpFeedEpoch`, `pollUntil`.
- No package was searched for: the step is platform-specific.

Deviations:
- **A rollup of another epoch than the pass** is left alone by `syncBatch`, as a switched-off one is. Otherwise it would claim a cursor of other transaction numbers.
- **A named `failed` rollup is rebuilt too**, like a `disabled` one; the brief names only `disabled`. Only staff would name one, after repairing the data.
- **`checkMembers` compares the version as well** as the contribution: a wrong version could hide a later change from `applyRecords`.
- **`checkRows` and `checkMembers` take an optional last argument**, their limits, for `check-slices:`. Without it the limits of the brief hold.
- **"Wrapping at the end"** means `next: null`, and the next call starts at the first record. One call does not run on into the start.
- **A rollup with a single key has one slice of rows**, since a slice holds at least one key. Its "several slices" in `check-slices:` are those of `checkMembers`; the wrong row is found in its only row slice.
- **The import in `sync-every-write:`** makes the store calls that `writeRow` makes (create with id and command id, update with command id), not the server's import job: `packages/records` does not depend on `@erp/server`.
- **`maintain.ts`**, outside "Owns": `ACTIVE` and `FIRST_ID` are exported for `sync.ts`. Nothing else changed there, and neither is in the entry.
- `synced_at` is rounded down to whole milliseconds, so it is never later than the time that was read.

Skipped: none
