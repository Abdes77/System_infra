# TS9MS01 · Types, constants, the entry point and the exact reduction

## Outcome

A new browser-safe module `packages/records/src/rollup/` exists with the contract of stored totals
(design part 32, 4.2) and the piece that carries the permission argument: `toConstraints`
reduces a condition to per-field sets and ranges **only** where the reduction means exactly the
same as `evaluate`, and gives `null` everywhere else. Later tracks answer totals from stored rows
for a caller only through this reduction, so a reduction wider or narrower than the live condition
would show someone totals over records they may not read. This step proves it case by case; the
generated comparison of at least 20,000 pairs (KPI KM1) is the next step, TS9MS08, whose
independent review covers this step's diff too.

## Read

- `autobuild/SPEC.md` (Q32.10, Q32.11, "Decisions taken by default")
- `docs/design/part-32.md` sections 2.4 (the table of reducible nodes and the text below it),
  2.5, 2.16 (constants), 3.1 (the `bucket` column), 4.2 (types and signatures)
- `docs/contracts/records.md` §4.1 to §4.7 (read only)
- `packages/records/src/expr/check.ts` (`checkExpr`, `Plan`, `Bound`, `fits`, `varValue`)
- `packages/records/src/expr/evaluate.ts` (`typeOfRecord`, `fieldValue`, `equal`, `order`)
- `packages/records/src/contract.ts` (`FIELD_TYPES`, `SYSTEM_FIELDS`, `Expr`, `Scope`, `RecordRow`,
  `RecordTypeDef`, `AccessRule`, `Period`, `Measure`)
- `packages/records/test/contract/support.ts`, `expr-cases.json` (its `about`, `scope`, `records`
  and a few cases), `expr-browser.test.ts`; `sampleSchema()` is in `packages/records/src/testing.ts`

## Owns

- `packages/records/src/rollup/constants.ts`, `types.ts`, `constraints.ts`, `index.ts` (new)
- `packages/records/package.json`: only the `exports` entry `"./rollup-plan": "./src/rollup/index.ts"`
- `packages/records/src/expr/evaluate.ts`: only `export` on `typeOfRecord`, `fieldValue`, `equal`,
  `order`; no change of behaviour
- `packages/records/test/rollup/constraints.test.ts` (new)
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- `packages/records/test/contract/**`, `docs/contracts/**`: frozen, read only.
- `packages/records/src/store/**`, `src/sql/**`, `src/expr/check.ts`, `src/expr/schema.ts`.

## Interfaces (exported from `src/rollup/index.ts`, the entry `@erp/records/rollup-plan`)

- `constants.ts`: the twelve constants of design 2.16, exactly those names and values.
- `types.ts`: `SetValue`, `FieldConstraint`, `Constraints` (design 4.2; a set sorted and unique; a
  range with optional `lo`/`hi` `{ v, incl }`); `RollupDef`; `GroupKey`; `Advice`; `RollupPlan`
  (design 4.2 plus `empty?: true`, set when the caller's read and filter can match no record: the
  answer is zero totals; `buckets.from`, `to` (exclusive) and `days` are ISO instants
  `YYYY-MM-DDTHH:00:00.000Z` built from the date text, never through `Date` for years below 100;
  the doc comment says that buckets, when present, never include the `-infinity` bucket of records
  without a date value (design 2.9), and an absent bound is open on that side among dated records;
  `dim` is the 1-based position in `rollup.dims`); `PlannedRollup` (= `Omit<RollupDef, 'id' |
  'state' | 'rowCount' | 'memberCount'>`); `ExistingRollup` (= `RollupDef & { source: 'plan' |
  'staff'; reason?: string | null }`); `PlanRole` (= `{ id: string; rules: Record<string, { read?:
  AccessRule }> }`, a structural subset of `RoleDef`, whose rules the caller has passed through
  `expandRoleVars` with placeholder attributes; `@erp/records` must not import `@erp/permissions`);
  `TotalsShape` = `{ typeId: string; dateField: string | null; dims: string[]; measures: string[] }
  | { typeId: string | null; unplannable: 'settings' | 'type' | 'filter' | 'dateFields' | 'group' |
  'measure' }`. Later steps may add members, never rename one.
- `constraints.ts`:
  - `fieldTypeIn(type)`: `(ref) => FieldTypeKey | undefined`, a thin wrapper over `typeOfRecord`.
  - `toConstraints(expr: Expr, scope: Scope, typeOfField): Constraints | null`, built on the plan of
    `checkExpr` (no second typer or variable binder): an `ExprError` gives `null`; other errors are
    rethrown. Reducible exactly as design 2.4: `and` (any depth; of none: `{}`), `eq` field/value
    either order, `in` field/values, `or` whose every child reduces to exactly one set on one and
    the same field (union), `gte`/`gt`/`lt`/`lte` field/value (either order, flipped) on a field of
    class `number`, `date` or `dateTime`. Everything else is `null`: `not`, `ne`, `contains`,
    `startsWith`, `empty`, `hasAny`, `hasAll`, field against field, value against value, `or` over
    two fields, of none or with a range child, any `money` field, any bound constant whose value is
    null (missing or unfit variable). Parts on one field intersect; an `and` that can match nothing
    gives an empty set on that field (`{ kind: 'set', values: [] }`), which is exact.
  - `constrainedFields(expr, typeOfField): { sets: string[]; ranges: string[] } | null`: the same
    walk, a bound variable counting as "some value" whatever its value (planning, design 2.17 step
    1); sorted ids; null where `toConstraints` would be null for a reason other than a value.
  - `intersect(a, b): Constraints | 'empty'`: exact; `'empty'` when any field can hold no value
    (an empty set included).
  - `holds(c, row: RecordRow, type)`: every constrained field has a value in its set or range,
    read and compared with `fieldValue`, `equal` and `order` of `evaluate.ts`.

## Existing code first (RULES.md builder rules 14 and 15)

Reuse, do not rewrite: `checkExpr`/`fits`/`varValue`, `typeOfRecord` and the value rules of
`evaluate.ts`, `FIELD_TYPES`/`SYSTEM_FIELDS`, `sampleSchema()` and `support.ts`. The index planner's
`lookupsOf`/`rangePartOf` (store/index-plan.ts) has another contract (candidates) and is
server-only: do not import it. The rest is platform-specific: no npm or GitHub search; nothing from
n8n or `docs/SPEC.md` section 4. These choices are in `docs/DECISIONS.md` ("Final build, track
TS9M"); add a line only for a choice of your own.

## Tests (`constraints.test.ts`, pure)

- A fixed table: each node row of design 2.4 (both operand orders, each range op, nested `and`,
  `and` of none, `or` union, a contradiction) gives the expected non-null constraints, on both
  sample types and every field class the row accepts.
- Every non-reducible kind above gives null (one case each, both orders where it matters), and
  `constrainedFields` the expected sets and ranges with variables of any value.
- Every case of `expr-cases.json` with a record and a boolean `expected`, both sample types: where
  the reduction is not null, `holds` equals `expected`.
- `intersect`: set∩set, set∩range, range∩range with each inclusive/exclusive mix, `'empty'` cases.

## Done when

- `pg_ctlcluster 16 main start` ran first (`pnpm verify` and `pnpm test` need the local database).
- `pnpm verify` exits 0.
- `pnpm test packages/records/test/rollup/constraints.test.ts` passes.
- `node -e "require('esbuild').buildSync({entryPoints:['packages/records/src/rollup/index.ts'],bundle:true,platform:'browser',format:'esm',write:false,logLevel:'error'})"`
  exits 0, and no file under `src/rollup/` imports `@erp/db`, a Node built-in, a server package or
  records' `src/store`, `src/sql`, `src/formula`, `src/testing.ts`.
- `packages/records/package.json` maps `./rollup-plan` to `./src/rollup/index.ts`, and the plan's
  check finds every constant of design 2.16 with its value.
- No file under `packages/records/test/contract/` or `docs/contracts/` changed.

## Out of scope

The generated comparison and its helper (TS9MS08); `matchRollup`, `defHash` (TS9MS02);
`scopeFieldsOf`, `planRollups` (TS9MS03); extractors (TS9MS04); the import rule (TS9MS05).
