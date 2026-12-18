# Spec of track TS9M: the totals matcher and planner (pure code)

Part 32 of `docs/plan/BUILD_ORDER.md` (work group S9, pre-computed totals). The design is
`docs/design/part-32.md`: sections 2.3, 2.4, 2.5, 2.7, 2.16, 2.17, 4.2, 5.2, 9 (TS9M). Where this
spec names something without its full shape, the shape is there. Requirement ids `Q32.10` to
`Q32.17`; step ids `TS9MS01` and so on. No migration, no table, no job: this track writes pure
functions and their tests. Track TS9B builds the stored totals on them.

## Where the track starts

- Only the MVP and track T00 are needed; the track starts at once and touches only new files,
  plus the `exports` of `packages/records/package.json` and the dependency rules.
- Expressions are `@erp/records/expr` (`docs/contracts/records.md` §4, frozen): `parseExpr`,
  `evaluate(expr, record, scope)` in the browser, `compileExpr` in SQL; nodes `and`, `or`, `not`,
  comparisons, `in`, `hasAny`, `hasAll`, `empty`; variables `user.id`, `now`, `today`,
  `page.<name>`, `vars.<name>`; null and type rules §4.3 to §4.5. Field types and their classes:
  `FIELD_TYPES` and `SYSTEM_FIELDS` in `packages/records/src/contract.ts` (groupable: text,
  number, date, boolean, choice, reference, user, email, phone, url; periods: date, dateTime;
  totalable: number, money).
- Roles: `RoleDef = { id, grants, rules }`, `rules[typeId].read = { allow, when? }`; a user's
  policy combines roles by union (`docs/contracts/permissions.md` §2.2).
- Block settings: `figure` (`typeId`, `filter?`, `measure: { fn, field? }`) and `chart` (`typeId`,
  `filter?`, `groupBy: { field, period? }`, `measure`) in `packages/blocks/src/blocks/*/settings.ts`.
- The frozen sample schema and cases: `sampleSchema()` (`packages/records/test/contract/support.ts`)
  and `packages/records/test/contract/expr-cases.json`, read only.

## Requirements

- **Q32.10 The module.** Folder `packages/records/src/rollup/` with `constants.ts` (the constants
  of design 2.16), `types.ts` (`RollupDef`, `GroupKey`, `Advice`, `RollupPlan`, `TotalsShape`,
  `PlannedRollup`), `constraints.ts`, `match.ts`, `plan.ts`; entry point `@erp/records/rollup-plan`
  in `packages/records/package.json`. It imports nothing from `@erp/db` or any server package and
  runs in the browser (the dependency rules of `.dependency-cruiser.cjs` and
  `tools/checks/layout.mjs` say so and pass).
- **Q32.11 Exact reduction.** `toConstraints(expr, scope, typeOfField)` reduces exactly the nodes
  of design 2.4 and returns null for everything else (every other node kind and operator, a
  field compared with a field, an `or` over two fields or of no argument, money fields, a variable
  that is missing or does not fit the field's class by records.md §4.3, any member it does not
  know). `holds(constraints, row, type)` tests a reduction on a record. A generated test (fixed
  seed; expressions over `sampleSchema()` mixing reducible and other nodes; variables with
  fitting, unfitting and missing values; records with every field type, missing values, money in
  several currencies) finds, for at least 20,000 pairs where the reduction is not null, that
  `holds` equals `evaluate`, and 0 differences. Every reducible case of `expr-cases.json` agrees
  too. `intersect(a, b)` is exact and says `'empty'` when nothing can match.
- **Q32.12 The match.** `matchRollup(input)` returns a `RollupPlan` exactly when the five rules
  of design 2.4 hold, else an `Advice` by the order `preparing`, `behind` (the caller passes
  freshness), `scope`, `filter`, `group`, `measure`, `none`. Bucket alignment: grain `day` takes
  every range on its date field (`gt D` from the next day, `lte D` to after `D`) and sets of days;
  grain `hour` takes only `gte` and `lt` at whole UTC hours; anything else on the date field is
  `filter`. Up to two group keys are handled (the second becomes `thenBy` in TS9C); a query member
  the caller marks unknown gives `group`. A test has a passing and a failing case for each rule,
  each operator on `date` and on `dateTime`, and each advice.
- **Q32.13 The definition hash.** `defHash(def, type)` is the SHA-256 of the canonical JSON of
  design 2.7; it changes when a field's type changes, a field leaves the type, the type's storage
  or table changes, and not when choice options or labels change.
- **Q32.14 Scope fields.** `scopeFieldsOf(read, type)`: no `when` gives no field; a reducible
  `when` (placeholder values for `user.id`, `now`, `today`) gives its fields; else
  `'unmappable'`. A `read` with `allow` not true gives `'unmappable'` (such a role reads nothing;
  the planner ignores it).
- **Q32.15 The plan.** `planRollups(input)` follows design 2.17 steps 1 to 7: merge order, at most
  4 dimensions and 10 measured fields per rollup, scope fields by the number of roles that need
  them, 8 rollups per type and 24 per tenant, grain from the date field's type, the diff against
  existing rollups by `defHash` with `unneeded` for plan rollups no longer planned, staff rollups
  never touched. The same input in any order gives the same output (a test shuffles it).
- **Q32.16 Shapes of blocks.** `packages/server/src/totals/shapes.ts`: `defineTotalsShapes`,
  `totalsShapesOf`, and the extractors of `figure` and `chart`: dims from group keys without a
  period and from reducible filter atoms, the date field from group keys with a period and from
  range atoms; `unplannable` (with a reason) for two date fields or a filter that is not
  reducible; never a throw on odd settings (a test feeds malformed settings).
- **Q32.17 Written down.** `docs/ARCHITECTURE.md` gains a short section "Stored totals: the
  matcher" (what is reducible and why the answer is exact), marked "used from track TS9B on".

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KM1 reduction against evaluation | 0 differences in at least 20,000 generated pairs | `pnpm test packages/records/test/rollup` |
| K1, K2 | unchanged (no data path) | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K5 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k5` to `pnpm kpi:k7` |

## What changes for people using the app

Nothing: the code is not called by the app until track TS9B.

## Frozen clauses changed

None.

## Out of scope

- Tables, jobs, the store's answer path, staff screens, blocks (TS9B); report blocks and
  `thenBy` wiring (TS9C).
- New expression nodes or variables (T12C, T14F); until someone extends the reduction, their
  rules are not reducible.

## Decisions taken by default

- What is reducible is the table of design 2.4 and nothing more; extending it later needs the
  generated comparison of Q32.11 to cover the new node.
- A variable whose value would count as null is not reducible (the live path decides), even where
  the result would be "no row".
- Planning reads block settings defensively and never fails a publish.

## Step outline

Tier and effort are suggestions. Fable reviews the two steps that decide who may get an answer
from stored totals (design 5.2).

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS9MS01 | Types and the exact reduction | build | `constants.ts`, `types.ts`, `constraints.ts` (`toConstraints`, `intersect`, `holds`); `packages/records/test/rollup/constraints.test.ts` with the generator and the `expr-cases.json` comparison. Proven by `pnpm test packages/records/test/rollup` | opus, high | fable, high (permissions: which conditions count as exact) | Q32.10, Q32.11 |
| TS9MS02 | The match and the definition hash | build | `match.ts` (`matchRollup`, alignment, advice order), `defHash`; `match.test.ts`, `def-hash.test.ts`. Proven by `pnpm test packages/records/test/rollup` | opus, high | fable, high (permissions: when a stored answer is given) | Q32.12, Q32.13 |
| TS9MS03 | Scope fields and the plan | build | `plan.ts` (`scopeFieldsOf`, `planRollups`); `plan.test.ts` (each step of design 2.17, limits, shuffle). Proven by `pnpm test packages/records/test/rollup` | opus, high | opus, high | Q32.14, Q32.15 |
| TS9MS04 | Shapes of figure and chart | build | `packages/server/src/totals/shapes.ts`; `packages/server/test/totals/shapes.test.ts` (malformed settings included). Proven by `pnpm test packages/server/test/totals` | opus, medium | opus, medium | Q32.16 |
| TS9MS05 | Entry point and import rules | build | `@erp/records/rollup-plan` in `packages/records/package.json`, the dependency rules (browser-safe, no `@erp/db`), any `pnpm check` repair. Proven by `pnpm check`, `pnpm verify` | sonnet, high | opus, medium | Q32.10 |
| TS9MS06 | Acceptance: run and record | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,kpi:k1,kpi:k2 --strict`, `pnpm test packages/records/test/rollup packages/server/test/totals`, `pnpm kpi:k5` to `pnpm kpi:k7`; KM1 in `docs/KPI_LOG.md` | sonnet, medium | none | all |
| TS9MS07 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (Q32.17), `docs/BUILD_REPORT.md` | sonnet, medium | none | Q32.17 |

Order and dependencies: TS9MS02 needs TS9MS01; TS9MS03 needs TS9MS01; TS9MS04 needs TS9MS01
and TS9MS03 (the `TotalsShape` type); TS9MS05 needs TS9MS04; then TS9MS06 and TS9MS07.
