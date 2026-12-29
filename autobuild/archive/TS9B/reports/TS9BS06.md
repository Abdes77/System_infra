STATUS: DONE

# TS9BS06 · The record store answers from stored totals

`store.totals` of a store created with `rollups` answers from stored totals when the caller's own read rule and filter reduce exactly to what is stored; else
today's `totals` answers, unchanged. The function is `totalsWithRollups` in `packages/records/src/store/rollup/store-totals.ts`. Nobody switches the option on yet (TS9BS10).

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s06` and `... cases s06 legacy`: `ts9b-checks cases s06: ok`, both. 37 tests.
- `pnpm test packages/records/test`: 94 files passed, 1 skipped; 2,963 tests passed, 4 skipped. No existing test changed.
- `pnpm test:contract packages/records/test/contract packages/permissions/test/contract`: 13 files, 1,810 tests passed, unchanged.
- `pnpm test:contract:indexed packages/records/test/contract`: 7 files, 979 tests passed.
- `node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files match the manifest`, with the record lines at the end of `docs/DECISIONS.md`.
- Full `pnpm verify`, first run: `verify: ok in 1346.3 s`, `TS9B-EXIT 0`; 57,791 tests passed, 48 skipped, 0 failed. After it only this report was written.

Verify: exit 0

**The tests catch faults.** 20 faults were put into the code one at a time and taken out again: `via` ignored, the rule or the filter dropped, `trusted` not asked, 122 instead of
120 seconds, `fresh` ignored, `computedAt` always now, a stored answer kept in the memory, stored totals given to `systemReader` or to `readComputed`, and so on. 19 made a test
fail. One did not: a rollup with changes pending and no completed pass taken as not behind. Its answer was still live, because it has no time to give; only the advice was wrong.
`stale-live:` now checks that advice (`behind`); that one fault was not put in again.

## For the reviewer and later steps

- **The notes of TS9BS05** are followed: `readSettings(tx, { hashGroups: true })` runs first; `measures`, `key` and `key2` are those of `totalsParts` for the same query as the plan;
  `trusted` is asked before `pending`.
- **Public entry:** `rollup-importers` lets any file in `packages/records/src/store` import the rollup folder. `packages/records/src/index.ts` exports by name and passes nothing of it on.
  A test compares the functions of the entries `.` and `./formula/server` with those of `rollup-maintenance`. The other entries are not in that test.
- **TS9BS10:** `advice` needs both options, `rollups` and `explainTotals`. With `explainTotals` alone the statements are those of today.
- **`expired-log-live:`** changes a record without a change-log row, instead of deleting rows from the log.
- **Known limit, from the review of TS9BS05:** the average of a `number` can differ from the live one in the last digit. records.md §6.7 now says so.

Reused:
- `totals`, `totalsParts`, `matchRollup`, `toConstraints`, `storedTypeIn`, `rollupsOf`, `answerFromRollup`, `readSettings`, `readAccess`, `withReadiness`, `readinessOf`, `scopeOf`, `runGuarded`,
  `guardLevel`, `liveCountOf`, `totalsNeedsGuard`.
- In the tests: `test/rollup/support.ts` and `test/totals/support.ts` (`recordingDb`, `textsOf`).
- No package was searched for: the step is platform-specific.

Deviations:
- **Computed fields in a rule or filter:** the reduction uses `storedTypeIn`, not `fieldTypeIn`. The rule is still reduced over all fields, hidden ones included, but a computed field
  reads as unknown, so a condition that names one always goes the live way. This is stricter than the brief.
- **Guard:** the stored statement runs in `runGuarded` exactly when the live one would (a filter or grouping, on a type from 25,000 live records on), not always.
- **Outside "Owns":** `packages/records/src/store/condition.ts` got `ruleScope`, the scope of a permission condition, used by the SQL and by the reduction, so the two cannot drift apart.
- **`docs/contracts/tenancy.md` has three record lines**, one per clause as the last section of the brief asks; the other two contract files have one each.
- **`docs/contracts/permissions.md` §6:** the sentence is a clause of its own, §6.3.

Frozen files:
- `docs/contracts/permissions.md`: §3.2, §5.2, §6.3
- `docs/contracts/records.md`: §6.7
- `docs/contracts/tenancy.md`: §1.4, §1.7, §2.1
- No file under `packages/*/test/contract/` changed. `tools/contract-frozen.json` was written by `pnpm contract:record`.

Skipped: none
