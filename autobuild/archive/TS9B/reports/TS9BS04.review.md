# Review of TS9BS04 · Upkeep from the change log, rebuild and the daily comparison

One serious problem found and repaired. It lies in `applyRecords` (TS9BS03), which every pass of this step runs.

## 1. A pass over a rollup the table statistics do not know did not end (serious, repaired)

- **What happened.** PostgreSQL counted such a rollup as one member. For each record of a batch it then read all members of the
  rollup and sorted them, instead of using the primary key. `applyRecords` was written to avoid that plan, but the order it relied on did not prevent it.
- **When.** After every new rollup, until the next automatic analyze of `tenant.totals_rollup_members`. On a large shared table that
  comes only after about a tenth of the table has changed, so a new rollup could have stayed in this state and failed on every attempt.
- **Measured before the repair**, in a table that had just been analyzed:
  - `syncBatch` on a rollup of 60,000 members with nothing changed ran into the 10 s limit, with 1, 50 and 20,000 keys.
  - Building 150,000 records through `buildBatch` with 50 keys rose from 0.2 s to 8.9 s per batch in 20 batches, until an automatic analyze came.
- **Repair.** `packages/records/src/store/rollup/maintain.ts`: the statement runs with `enable_sort` off, and the transaction's setting is put back after it.
- **Measured after:** the same `syncBatch` takes 83 to 95 ms. The 50-key build stays between about 0.1 and 0.2 s per batch to its end. The build with one key went from about 1.4 s to 0.1 s per batch.
- **Test.** `maintain.test.ts`, "a rollup the statistics do not know": it counts the members read, not the time. Without the repair it reads
  400,000 members for 200 records and fails; with it at most two per record. Both storages.
- One line in `docs/DECISIONS.md`.

`maintain.ts` and `maintain.test.ts` are outside this step's "Owns". They were changed because this step's passes could not finish without it.

## 2. Known limits, no change made (low)

1. `checkMembers` can meet the same missing statistics, but then reads the rollup once per call, not once per record. At 60,000 members a call
   took 41 to 121 ms. At 2,000,000 it was not measured; TS9BS15 should time it on a rollup that was not analyzed.
2. `syncBatch` answers `next: null` for a rollup of another epoch than the pass, the same as for a finished pass. TS9BS08 must ask `rebuildReasonOf` first, as the builder's report says.

## What was checked without a finding

- **The pass.** Horizon, epoch and time come from one statement before the first row. Rows at or above the horizon are applied and read again.
  The cursor and the time are claimed no further than is true and never go back, also when two passes overlap.
- **`syncNeeded`, `rebuildReasonOf`, `rebuildRollups`.** Compared with the brief clause by clause, including a rollup switched off without the lock in between.
- **`checkRows`.** Keys only one side has (before, between and after the rows), missing and surplus fields and currencies, the limits, and the end. Not affected by problem 1:
  20 to 99 ms per slice on rollups that were not analyzed.
- **`checkMembers`.** Records, members, change log and cursor are of one moment, so a write in progress is not reported.
- **Write paths.** The record updates in `packages/records/src/store` that raise a version were listed; the ways the brief names are each tested.
- **`packages/db`.** Only the two expressions are exported; `readChanges` uses the same ones.
- **The tests.** Read in full; each tagged test proves its sentence. The builder's nine faults were not repeated.
- **Deviations** of the builder's report: all reasonable.
- **Rules.** Frozen contract files changed: none. Nothing copied from elsewhere, so no `THIRD_PARTY.md` row is due. No duplicate of existing code, no stub, no value in an error text.

## Commands run after the repair

- `node autobuild/steps/ts9b-checks.mjs cases s04` and `... cases s04 legacy`: ok, twice each in turn; `cases s03` and `cases s03 legacy`: ok.
- `pnpm test packages/records/test/rollup packages/db/test/write-path packages/db/test/change-feed-read.test.ts`: 15 files, 511 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again: `TS9B-common.md`, "Reviewers", asks for it only when product code outside the folders of its section 3 changed. The builder's green run was before this repair.
- The measurements came from three temporary test files, which are removed again.
