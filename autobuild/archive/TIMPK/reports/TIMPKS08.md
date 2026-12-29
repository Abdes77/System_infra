STATUS: DONE

# TIMPKS08: applying a plan to a row, and 5,000 generated rows

`applyPlan` is in `packages/intake/src/apply.ts` and exported from `src/index.ts`.

## Done when

1. `pnpm verify` exits 0. Run in the background as the brief says; the log ends `verify: ok in 1534.5 s`, `exit 0`
   (`Test Files  1372 passed | 26 skipped`, `Tests  51940 passed | 46 skipped`).

Verify: exit 0
Verify time: 1535 s

2. `apply.test.ts`: the plan's reporter check for it printed `56 tests passed, every label counted`. Tests titled
   `A1:` 7, `A2:` 4, `A3:` 5, `A4:` 3, `A5:` 3, `A6:` 5, `A7:` 21 (one for each of the 19 codes of `PlanIssueCode`,
   each asserting `planSchema` accepts the plan and `planIssues` gives the code, then two more), `A8:` 5, and
   `good:` 3 (the whole `AppliedRow` written out, `toEqual`).

3. `generated-rows.test.ts`: the plan's reporter check printed `11 tests passed, every label counted` (ten
   `rows: seed <n>` tests of 500 and one for "the same seed gives the same rows"; the slowest took 119 ms).

KIMP9 rows: 5000, texts 32753, read 23635, exceptions 0, bad shapes 0

   The gate's own run, `runGeneratedRows(1000, 20261221)`, gave 1,000 rows, 6,793 texts, 4,735 read, no exception
   and no bad shape. Over 300 further seeds (250,000 rows, throwaway script) the lowest share read was 0.65.

4. Time (100,000 rows of `goodPlan()`, throwaway script with `tsx`, not committed):

Time: 1.8 s for 100,000 rows spread over the three objects; 100,000 rows each took 1.2 s (companies), 1.2 s (people) and 3.2 s (deals), against an aim of under 30 s.

The plan's other checks (typecheck, lint, check, `pnpm test packages/intake/` with 1,774 tests, the browser bundle
with esbuild, the file list) all returned 0.

## Fault found and repaired in `src/transforms.ts`

`planSchema` does not validate the value of an option map's own key `__proto__` (zod passes over it). A plan such as
`{"__proto__":5,"proto":{"optionId":"x"}}` passes the schema, and `applyTransform` then threw
`TypeError: Cannot use 'in' operator to search for 'optionId' in 5`, which breaks A7. `findOption` and its index now
take only an entry with a text `optionId` or `newOption` as an option, and copy just that member. New case in
`apply.test.ts`: `A7: a value of the key __proto__ that is no option counts as none`. The TIMPKS07 tests are
unchanged and pass.

## Deviations

- `isAppliedRow(x, object?)` has an optional second argument. From `x` alone a date cannot be told from a text; with the
  plan's object each value is held against the shape of the transform that writes its key (`YYYY-MM-DD` for a date,
  an ISO instant for a date with time). `runGeneratedRows` passes it, and TIMPKS09B can too.
- `apply.ts` has its own four-line `valueKey`: the one in `plan.ts` is not exported, and that file is frozen here.

## For later steps

- TIMPKS09B: `test/generate.ts` exports `createRandom`, `HOSTILE_TEXTS`, `LONG_TEXTS`, `CURRENCY_CELLS`,
  `ODD_NAMES`, `readableText`, `damagedText`, `cellText`, `randomTransform`, `generatePlan`, `generateRow`,
  `isAppliedRow`.
- TIMPKS10 (seen while reading, not changed): the `boolean` transform lowers and trims its two word lists on every
  cell. The only limit on their length is the plan's 512 KiB, so a plan with very long lists would be slow per row.
  A8's preparation here covers positions and keys; date readers and option maps are prepared in `transforms.ts`.

## Used (rule 14)

No search and no new package: the step is small glue over this package's own transforms and types, and the seeded
generator is the `mulberry32` pattern already in `packages/tax/test/calc-generate.ts`.

## Skipped

None. No screen belongs to this step.
