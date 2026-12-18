STATUS: DONE

# TS9MS01 · Types, constants, the entry point and the exact reduction

## Done when

- `pg_ctlcluster 16 main start` ran first: "Cluster is already running."
- `pnpm verify` exits 0: `verify: pnpm test ok in 880.8 s`, `verify: ok in 880.9 s`,
  `Test Files 889 passed | 17 skipped (906)`, `Tests 32625 passed | 30 skipped`, `EXIT=0`
  (run in the background and waited for).
- `pnpm test packages/records/test/rollup/constraints.test.ts` passes: `Tests 211 passed (211)`.
- `node -e "require('esbuild').buildSync({entryPoints:['packages/records/src/rollup/index.ts'],bundle:true,platform:'browser',format:'esm',write:false,logLevel:'error'})"`
  exits 0. `grep -n import packages/records/src/rollup/*.ts` shows only `../contract.ts`,
  `../expr/check.ts`, `../expr/evaluate.ts` and `./types.ts` (no `@erp/db`, Node built-in,
  server package, `src/store`, `src/sql`, `src/formula` or `src/testing.ts`).
- `packages/records/package.json` has `"./rollup-plan": "./src/rollup/index.ts"`;
  `grep -c "^export const TOTALS_[A-Z_]* = [0-9]*;" packages/records/src/rollup/constants.ts`
  gives 12, with the values of design 2.16 (`TOTALS_PLAN_FROM = 40000` … `TOTALS_CHECK_RECORDS = 2000`),
  and a test asserts all twelve values.
- `git diff --stat -- packages/records/test/contract docs/contracts` is empty.

## What was built

- `packages/records/src/rollup/constants.ts`: the twelve constants.
- `packages/records/src/rollup/types.ts`: `SetValue`, `RangeBound`, `FieldConstraint`,
  `Constraints`, `RollupDef`, `GroupKey`, `Advice`, `RollupPlan` (with `empty?: true` and the
  bucket doc comment), `PlannedRollup`, `ExistingRollup`, `PlanRole`, `TotalsShape`.
- `packages/records/src/rollup/constraints.ts`: `fieldTypeIn`, `toConstraints`,
  `constrainedFields`, `intersect`, `holds` (one walk over the plan of `checkExpr`; `ExprError`
  gives null, other errors rethrown).
- `packages/records/src/rollup/index.ts`: the entry `@erp/records/rollup-plan`.
- `packages/records/src/expr/evaluate.ts`: `export` on `typeOfRecord`, `fieldValue`, `equal`,
  `order` only.
- `packages/records/test/rollup/constraints.test.ts`: the node table on both sample types and
  every accepting field (custom and system), 43 null cases, `constrainedFields` with variables,
  the frozen `expr-cases.json` comparison (52 of 117 cases with a record reduce on each sample
  type; `holds` equals `expected` on all of them; every error case with a record gives null),
  `holds` and `intersect` (each inclusive/exclusive mix, `'empty'` cases, no mutation).

## Existing code

Reused as the brief and the TS9M DECISIONS lines say: `checkExpr` (operators, typing, literal
fit, variable binding), `typeOfRecord`/`fieldValue`/`equal`/`order` of `evaluate.ts`,
`FIELD_TYPES`, `sampleType`/`withIds`/`valuesById`/`ref` of `support.ts`. No npm or GitHub
search (platform-specific code, per the brief).

## Deviations

- An `in` with an entry that is a variable without a fitting value gives null instead of the
  entry being dropped (design 2.4 table): the brief, the text under the table and SPEC
  "Decisions taken by default" say any null-valued bound constant is not reducible. Line in
  `docs/DECISIONS.md`.
- Two more DECISIONS lines: stored values are taken as valid stored values (an unparsable stored
  date-time text would compare as equal in `order`; TS9MS08's generator should draw valid
  values), and how `constrainedFields` classifies a field (set if any part is a set).
- `types.ts` also exports `RangeBound` (the `{ v, incl }` of a range end) and `constraints.ts`
  the `TypeOfField` alias; additions only.

## Skipped

None.

## UI deferred

None (no screen in this step).
