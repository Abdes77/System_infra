# TS9BS02 · Which definitions stored totals may have

## Outcome

A field whose value can change without the change log knowing can never be part of stored totals, neither now nor after its formula was taken away
again; and a definition that failed on bad data is not tried again every day. Every later step asks one function whether a definition is allowed.

## Read

- autobuild/steps/TS9B-common.md, sections 1, 2 (item 3) and 4
- packages/records/src/rollup/constraints.ts (`fieldTypeIn`), match.ts (`definitionAdvice`, `defHash`), plan.ts (`FINAL_REASONS`, `scopeFieldsOf`, `planRollups`), index.ts
- packages/server/src/totals/shapes.ts; `FieldDef.computed` in packages/records/src/contract.ts
- `writeComputed` and `updateComputed` in packages/records/src/store/computed.ts; packages/server/src/jobs/formula-reconcile.ts (the head comment: a field that loses its formula keeps its stored values)
- packages/records/test/rollup/match.test.ts, plan.test.ts, packages/server/test/totals/shapes.test.ts, packages/records/test/store/computed.test.ts (how `writeComputed` is tested)
- packages/db/migrations/tenant/3200_totals_rollups.sql

## Owns

- packages/records/src/rollup/{constraints,match,plan,index}.ts, packages/server/src/totals/shapes.ts
- packages/records/src/store/rollup/switch-off.ts (one small file), one call in packages/records/src/store/computed.ts
- added tests in the four test files above, packages/records/test/rollup/switch-off.test.ts

## Do not change

- any existing expectation in TS9M's tests, contract tests, packages/records/src/store/totals.ts

## Interfaces

- A helper in `constraints.ts`, exported by `@erp/records/rollup-plan`, says whether a field ref may be in stored totals: a system field, or a field of the type without `computed`. `definitionAdvice` (dimensions, date field, measured fields), `scopeFieldsOf`, `planRollups` and the extractors use it: advice `group` or `measure`, `'unmappable'`,
  `unplannable`. A read rule or a filter on a computed field so goes the live way.
- `definitionAllowed(def: RollupDefinition, type: RecordTypeDef): boolean`: `definitionAdvice` has nothing to say. Exported there too; TS9BS04 (rebuild) and TS9BS11 (staff) use it.
- `planRollups`: a `failed` rollup with reason `data` refuses its hash like `no_saving` and `staff` do. A changed definition has another hash and is planned; staff can rebuild the failed one.
- `switchOffRollupsOf(tx: TenantWriteTx, typeId: string, fieldIds: readonly string[]): Promise<number>` in `switch-off.ts`: one update sets every `building` or `live` rollup of the type whose dimensions, date field or measured fields name one of the fields to `disabled`, reason `config`. `writeComputed` calls it once with the fields it really changed, after it wrote
  rows. Why there and not at the publish: jobs of two quick publishes read whichever configuration is current when they run, so only the write itself sees every case. No advisory lock is taken (the upkeep holds it while it waits for nobody, and takes no lock on records). It adds one short statement to a recalculation, none to a save.

## Tests, names with these tags

- `computed-refused:` as dimension, date field, measured field, scope field and filter field, in the matcher, the planner and the extractors
- `plan-failed:` a definition that failed on data is not created again; with another measured field it is
- `computed-toggle:` (switch-off.test.ts) a live rollup measures a field; the field gets a formula, `writeComputed` changes a value, the formula goes away: the rollup is `disabled` and its hash, equal to the current one, matches nothing
- `computed-other:` a recalculation of a field no rollup names, or of another type or tenant, switches nothing off

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s02` passes
- `pnpm test packages/records/test/rollup packages/records/test/store packages/server/test/totals packages/server/test/background/records-formula-recalc.test.ts` passes
- the bundle test of the browser entry (packages/records/test/rollup/browser-bundle.test.ts) passes
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- Building, upkeep and answers (TS9BS03 on).
