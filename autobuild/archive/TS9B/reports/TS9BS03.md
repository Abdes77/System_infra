STATUS: DONE

# TS9BS03 · Applying records, building and deleting stored totals

`@erp/records/rollup-maintenance` (`packages/records/src/store/rollup/maintain.ts`) applies records to stored totals, builds
a rollup in batches that may stop anywhere, and deletes a switched-off one. The check `rollup-importers` limits who may import it.

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s03` and `... cases s03 legacy`: `ts9b-checks cases s03: ok`, both.
- `pnpm check` and `pnpm check:selftest`, both inside the full verify: `check ok: ... log-tables, rollup-importers, ...`,
  `rollup-importers ok: 1578 files, 0 allowed importers`, `selftest ok: 206 fixtures of 38 checks`. The three fixtures of
  `rollup-importers` (`product-file`, `relative-import`, `allowed-beside-refused`) fail as expected.
- `pnpm test packages/records/test/rollup`: 9 files passed, 440 tests passed. The tests of TS9M are unchanged.
- Full `pnpm verify`, first run: `verify: ok in 1653.3 s`, `TS9B-EXIT 0`; 57,662 tests passed, 48 skipped (none of this step), 0 failed.

Verify: exit 0

**A switched-off rollup never comes back** (the coordinator's note on TS9BS02). `setRollupState(..., 'live')` moves `building`
only, and `buildBatch` finishes through it. The `switched-off-while-built:` tests prove it: a switch-off between two batches,
at three points during a batch, one that waits for the batch, and a direct attempt on `live`, `disabled` and `failed`.

## What later steps use

- The functions of common section 3. Exported as well: `contributionSql(rollup, type)` (select list `bucket, k1, k2, k3, k4, v`
  over the alias `r`), `isDataError`, `TOTALS_SAVING_FROM` (10,000), `TOTALS_PURGE_BATCH` (5,000).
- **TS9BS04:** `updateRollups` in `maintain.ts` (not in the entry) is the one way to change a rollup row under the lock. It names the
  expected states and throws `TotalsBusy`; use it for `cursor_txid` and `synced_at`.
- **TS9BS04, TS9BS08:** `setRollupState`, `markUnneeded` and `saveCheck` throw `TotalsBusy` when none of the ids is in an expected state,
  so pass active ids only. An empty list does nothing. `rebuildRollups` must leave `disabled` ids out of its state change.
- **TS9BS08:** the message of a data error quotes the record's value. Log its code, never its message.
- **TS9BS08:** `buildBatch` answers `live` or `disabled` in a call of its own, after the last records, with `built: 0`. It reads its
  position itself, so several batches can run in one change.
- `packages/records/test/rollup/support.ts`: tenants, bulk records, building, `expectedRows` (calculated in JavaScript), `faults` (rows against members), `trace`.

Reused:
- `readChanges` (epoch and horizon), `newId`, `commitChange`, `tableOf`, `fieldSql`, `definitionAllowed`, `defHash`, `TOTALS_*`,
  `tenant.totals_key`, `tenant.totals_add`, `tenant.totals_sum`; the delete by `ctid` as in `workflows-cleanup.ts`.
- In the check: `sourceFiles`, `isTestPath`, `finish`, `lineOf` of `lib.mjs`, and Node's `matchesGlob`.
- In the tests: `sampleType`, `idOf`, `byId` of `test/totals/support.ts`, `createTestTenant`, `purgeTenant`, `createRecordStore`, `switchOffRollupsOf`.
- No package was searched for: the step is platform-specific.

Deviations:
- **Rows with `n` 0 are deleted in the same statement** as the other writes, not in a second one. The result is the same.
- **The upsert writes the finished value.** `stored + added - taken` is calculated with `tenant.totals_add` from the row read in that
  statement, and `on conflict` sets it. A difference passed to `totals_add` would lose a changed amount, because it leaves out a
  currency whose count is 0. This relies on the lock, as the brief does.
- **Lookups go one key at a time.** The first version with plain joins read the whole rollup for every batch while the tables had no
  statistics: 2.7 s per 1,000 records at about 30,000 members, against the 5 s transaction limit. The final version takes about
  0.17 s per batch and stays flat; I timed the final statement up to 9,000 members, and the version before its last
  simplification up to 60,000. TS9BS15 measures 2,000,000.
- A stored row that is missing for a member to be taken away also counts as a broken invariant, besides a negative `n`.
- `contributionSql` and `buildBatch` throw for a definition the type does not allow, so a skipped rebuild check cannot store wrong totals.
- `purgeBatch` throws for an unknown id too.
- `tools/checks/lib.mjs`, outside "Owns": `sourceFiles` got an optional `folders`, default as before, so the check also reads `tools/` and `templates/`.
- The check judges every quoted path, so a comment that quotes the entry in a file off the list is refused too. It does not scan `tools/checks/`.
- `bad-data:` and the state tests run on the json sample type only; the applying, build and tenant tests run on both.

Skipped: none
