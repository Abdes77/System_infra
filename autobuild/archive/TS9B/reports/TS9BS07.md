STATUS: DONE

# TS9BS07 · Proof: every totals case and generated queries, stored against live

The proofs found no difference between a stored and a live answer. No product code changed.

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s07 slow` and `... cases s07 legacy slow`: `ts9b-checks cases s07: ok`, both.
- `pnpm test:rollups`: exit 0, 16 files and 632 tests passed in each layout. Wall time for both layouts: 85 s and 94 s in two runs (aim 150 s).
- The rollup folder without the slow file: 24.8 s (split) and 24.7 s (legacy), of 40 s allowed. 15 files, 631 tests. `oracle.test.ts` takes 6.8 s inside the full verify (limit 20 s).
- **18 of the 25 totals cases were answered from stored totals**, on both storages and in both layouts. 2 stay live with the advice `filter`; 5 are refused exactly as by a store without
  stored totals. The three lists stand by name in `store-rollups.test.ts`, so a case that changes list fails.
- The slow test, the same in both layouts:

TS9B-KT2: 5243 comparisons, 0 differences, 1297 live

  The 5,243 are answers from stored totals only. The 1,297 live answers and 960 refusals were compared too. 4,385 of the stored answers were not empty, 2,692 had several groups, 1,776 several currencies.
- Full `pnpm verify`: the first run ended with 1, the second with 0 (`verify: ok in 1380.4 s`, `TS9B-EXIT 0`; 57,853 passed, 48 skipped). The one failure of the first was
  `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff ..." (its 120 s timeout). It passes alone (40 tests, 25 s), and was red in full runs of TS9BS02 and TS9BS05 too. Recorded as TS9B-07-1 in `autobuild/FINDINGS.md`.

Verify: exit 0

## How far the proof reaches

- **Numbers have at most 10 decimals; the known limit of averages lies outside the generated comparison.** The comparison is exact, nothing is rounded or allowed for. The limit
  (the last digit of an average, after a number with many decimals was changed or deleted) begins earlier than recorded: at 13 decimals for averages from 10,000 on, at 17 only for
  small ones. Measured in SQL; a new line in `docs/DECISIONS.md` says so.
- **Do the tests catch faults?** 12 faults were put into the code one at a time and taken out again (rule, filter or one dimension dropped, hidden fields ignored, wrong range ends, a pass that skips a record, and so on).
  11 were caught, all of them by the small oracle. The one not caught here is an amount without a currency put into a money list: the generator makes no such amount. `answer-money:` of TS9BS05 has a test for that case; it was not run against this fault.
- **Isolation (`QT12D-TK3.1:`):** both tenants have the same type, definition, record ids, values and rollup id. Workers are really launched and the leader takes no part. The statement's own tenant condition and row-level security both
  protect here; neither was switched off to see the other work alone.
- **A fault in my own test, repaired:** the parallel plan was at first not forced when the statistics said the table was nearly empty, so the test waited for workers until its time limit. A row is now priced high; it passed three runs, two of them with such statistics.

## For the orchestrator

- **`pnpm test:legacy` passes but takes 280 to 285 s here, over its 250 s limit.** It is not this step: without the three new files it took 281 s. TS9BS14 (room in the time budget) should know; its brief does not name this suite.

Reused:
- `gen.ts`: `Rng`, `genTypes`, `genRecord`, `genScope`, `genExpr`, `storedValueOf`, `POOLS`, `fieldsOf`. `definitionAllowed`, `fieldTypeIn`, `fits`, `pollUntil`; `ref` and `withIds` of the frozen `support.ts`.
- `test/rollup/support.ts`: `putRecords`, `startRollup`, `buildAll`, `definition`, `rollupOf`, `rowsOf`, `testTenants`.
- No package was searched for: the step is platform-specific.

Deviations:
- **Outside "Owns":** `test/rollup/support.ts`, `sync.test.ts` and `store-answer.test.ts`. Helpers they had for themselves (`runPass`, `announce`, `storeOf`, `served` and others) moved to `support.ts` and the new
  `store-support.ts`, to avoid second copies. `putRecords` can now set further columns, and `aroundStored` hands over the statement. No expectation changed.
- **Two shared helper files**, not one: `store-support.ts` (a store with a policy) and `oracle-support.ts` (the generator of the comparison).
- **Roles** are written in the form `buildAccessPolicy` gives them, not made by it: `@erp/records` may not import `@erp/permissions`.
- **Undeletes** are an SQL update with a new version and a change-log row: the store has no undelete.

Skipped: none
