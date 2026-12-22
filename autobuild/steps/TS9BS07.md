# TS9BS07 · Proof: every totals case and generated queries, stored against live

## Outcome

Two independent proofs that a stored answer equals the live one: every totals case of the frozen store tests, and thousands of generated
combinations of records, roles and queries. The isolation guarantees proven for live totals hold for stored ones.

## Read

- autobuild/steps/TS9B-common.md (all of it)
- autobuild/SPEC.md, requirements Q32.33 and Q32.34 and the note of 11 December at its end
- packages/records/test/contract/store-totals.test.ts, store-cases.json (read only), support.ts
- packages/records/test/rollup/gen.ts (the seeded generator of types, records, expressions), match-generated.test.ts, and the support file of the maintenance tests
- packages/permissions/test/contract/matrix.test.ts (only its role sets), packages/records/test/totals-k3-repair.test.ts and totals-parallel.test.ts (plans and workers)
- docs/HOWTO.md "Write a test that runs beside the whole suite"

## Owns

- packages/records/test/rollup/store-rollups.test.ts, oracle.test.ts, oracle.slow.test.ts, isolation.test.ts (and a shared helper file beside them)
- the script `test:rollups` in package.json

## Do not change

- packages/*/test/contract, packages/records/src except to repair a fault a proof finds (with a named test in the step's files)

## Tests

- `every-case:` (store-rollups.test.ts) for each of the 25 totals cases, on both storages: a rollup with the fields the case needs is inserted, built with `buildBatch` and synced; a store with `rollups` answers. Read while planning: 5 cases are refusals (the same refusal), 2 stay live
  ("sum and average of a number under a filter": a range on a number; "a money average is rounded ...": a condition on money), and the other 18 must carry `computedAt` and equal the expected result. Assert the list by name, so a case that silently goes live fails.
- `oracle:` (oracle.test.ts, in `pnpm test`, under 20 s) and `oracle-5000:` (oracle.slow.test.ts): fixed seeds; generated records (`gen.ts`: missing values, several currencies, long texts, choice options removed since), roles of the shapes none, all, hidden field, own records, a choice condition with a hidden
  field, unions of two, a rule with a role variable already expanded; queries over count, sum, average, group by dimension or period, filters `eq`, `in`, ranges on and off bucket boundaries; writes, soft deletes and undeletes between the comparisons, followed by a pass. Compared: the stored
  answer and the live answer of the same caller, in the same state of the data. 0 differences. The slow file makes at least 5,000 comparisons **answered from stored totals** and prints `TS9B-KT2: <n> comparisons, <d> differences, <l> live`.
- `QT12D-TK3.1:` (isolation.test.ts) grouped and by-period stored totals with parallel workers really launched (`Workers Launched >= 1` in EXPLAIN ANALYZE, plan forced) while the shared tables hold rows and members of another tenant with the same type id, rollup definition and values: sums and
  counts equal those over the caller's tenant only.
- `QT12D-TK3.2:` grouped and by-period stored totals under a read condition (own records) and with a hidden field: the hidden field is refused as measure and as grouping, and groups and sums equal those over the rows the caller may read.

Script: `"test:rollups": "ERP_SLOW_TESTS=1 vitest run packages/records/test/rollup && RECORDS_TEST_LAYOUT=legacy ERP_SLOW_TESTS=1 vitest run packages/records/test/rollup"`.

A difference is a fault of the code, never of the comparison: repair it where it is, or report BLOCKED if the matcher of TS9M is wrong in a way this step cannot repair.

**Cost.** The rollup folder runs in `pnpm verify` and in `pnpm test:legacy`, both near their limits (`test:legacy`: 250 s allowed, up to 210 s on record). Without the slow file the whole folder takes at most 40 s in one layout: one shared set-up per file, small data. `pnpm test:rollups` aims at 150 s for both layouts; use more comparisons per data set before more data sets.

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s07 slow` and `... cases s07 legacy slow` pass
- `pnpm test:rollups` passes; its wall time, and that of the folder without the slow file, are in the report
- the report says how many of the 25 cases were answered from stored totals (18), and holds the line `TS9B-KT2:` of the slow test
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- The permission matrix counted by K2 (TS9BS13); speed (TS9BS15).
