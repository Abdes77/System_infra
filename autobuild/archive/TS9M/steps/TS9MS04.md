# TS9MS04 · Shapes of figure and chart

## Outcome

`packages/server/src/totals/shapes.ts` turns a published block into the totals it will ask for (a
**shape**: type, date field, dimensions, measured fields), or says why it cannot be planned. The
planner (TS9MS03, run by TS9B's job) reads these shapes, so stored totals exist before anyone opens
the page. Block settings come from published configuration and can be old or odd: reading them
never throws and never fails a publish.

## Read

- `autobuild/SPEC.md` (Q32.16, "Decisions taken by default")
- `docs/design/part-32.md` sections 2.3, 2.17 step 1, 4.2 (the paragraph on `shapes.ts`)
- `packages/records/src/rollup/types.ts` (`TotalsShape`), `constraints.ts` (`constrainedFields`,
  `fieldTypeIn`), `index.ts` (the entry `@erp/records/rollup-plan`)
- `packages/blocks/src/blocks/figure/settings.ts` and `chart/settings.ts` (the shapes of the
  settings; for reading only: `packages/server` may not import `@erp/blocks`)
- `packages/records/src/contract.ts` (`FIELD_TYPES`, `SYSTEM_FIELDS`, `SchemaView`, `Period`)

## Owns

- `packages/server/src/totals/shapes.ts` (new; the folder does not exist yet)
- `packages/server/test/totals/shapes.test.ts` (new)
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- `packages/records/src/rollup/**` and `packages/records/test/rollup/**` (TS9MS01, TS9MS08, TS9MS02, TS9MS03; reviewed);
  if a type there does not fit, report BLOCKED and say what.
- `packages/blocks/**`: the blocks are not changed in this track (UI deferred, builder rule 16).
- `packages/*/test/contract/**`, `docs/contracts/**`: frozen.

## Interfaces

- `defineTotalsShapes(blockType: string, extract: (settings: unknown, type: RecordTypeDef) =>
  TotalsShape[]): void` (a later registration for the same block type replaces the earlier one;
  TS9C registers the report blocks).
- `totalsShapesOf(node: { type: string; settings: unknown }, schema: SchemaView): TotalsShape[]`:
  unknown block type: `[]`; settings not an object, or `typeId` not a string: `[{ typeId: null,
  unplannable: 'settings' }]`; `typeId` not in `schema`: `[{ typeId, unplannable: 'type' }]`; else
  the extractor's result. An extractor that throws anyway gives `[{ typeId, unplannable:
  'settings' }]` (catch it here too).
- `figure` and `chart` are registered by `shapes.ts` itself at module load.

## The extractors (design 2.17 step 1)

- Measure `{ fn, field? }`: `count`: no measured field; `sum`/`avg` with a field of the type (or a
  system field) whose type is `totalable` in `FIELD_TYPES`: that field; anything else: `'measure'`.
- Filter (optional): not an expression by `parseExpr`, or `constrainedFields` gives null:
  `'filter'`. Sets on a `date` field make it a date field candidate; sets on any other field are
  dims when the field is `groupable` in `FIELD_TYPES` and not the system field `id` (as
  `store/totals.ts` line 129 groups), else `'filter'` (a `dateTime` set included: no exact bucket);
  a range on a `date` or `dateTime` field makes it a date field candidate; a range on any other
  field: `'filter'`.
- `chart.groupBy` `{ field, period? }`: with a period, the field must have `periods` in
  `FIELD_TYPES` (date field candidate); without, a `date` field is a date field candidate (served as
  `'day-key'` on grain `day`) and another field must be `groupable` and not `id` (a dim); else
  `'group'`.
- More than one distinct date field candidate: `'dateFields'`. Dims and measures sorted, unique.
- Missing or odd members (no measure, `fn` unknown, `groupBy` not an object, a field id that is not
  a string or not in the type): the matching reason, never a throw.

## Existing code first (RULES.md rules 14 and 15)

Platform-specific: no npm or GitHub search. Reuse `parseExpr` (the same check `figureSettings` and
`chartSettings` apply to `filter`), `constrainedFields`/`fieldTypeIn` and the `FIELD_TYPES` flags;
write no second reduction or settings schema. A registry is a `Map`; nothing else to add.

## Tests (`shapes.test.ts`, pure, no database)

A schema built in the test (or `sampleSchema()` of `@erp/records/testing`): figure count / sum /
avg, money and number fields; filter with sets, ranges, variables (`user.id`, `page.x`: "some
value"), a non-reducible filter (`not`, `contains`), a number range, a set on `id` and on a
non-groupable field; chart with and without period,
a `date` field without period, a `dateTime` without period, a non-groupable field; two date fields;
an unknown block type; a type not in the schema; a list of malformed settings (null, a string, an
array, `measure` missing, `fn: 'median'`, `field: 42`, `groupBy: 'x'`, `filter: { v: 2 }`, deeply
odd nesting) each giving `unplannable` without a throw; a registration that replaces another.
If the test calls `defineTotalsShapes`, vitest keeps that file isolated (module state); that is
fine.

## Done when

- `pg_ctlcluster 16 main start` ran first (verify and tests need the local database).
- `pnpm verify` exits 0.
- `pnpm test packages/server/test/totals` passes.
- `packages/server/src/totals/shapes.ts` imports records only through `@erp/records/rollup-plan`,
  `@erp/records/expr` and `@erp/records` types, and nothing from `@erp/blocks`.
- `pnpm check:imports` exits 0.

## Out of scope

Walking a published configuration's pages, roles and record counts, the `totals.plan` job (TS9B);
report block extractors (TS9C); any block or UI change.
