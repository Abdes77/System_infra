# TS9CS03 · Shapes of the report blocks

## Outcome

The job that plans stored totals (TS9B's `totals.plan`) knows what the report blocks of a published page ask for, so a report page over a large record type gets its
stored totals planned as a dashboard does. Settings come from published configuration and may be old or odd: an extractor never throws.

## Read

- autobuild/steps/TS9C-common.md, sections 1 and 3
- packages/server/src/totals/shapes.ts (whole: `plan`, `readMeasure`, `readFilter`, `readGroupBy`, `measureStep`, `filterStep`, `groupStep`, `defineTotalsShapes`)
- packages/print/src/report/settings/{common,measure,table,pivot,chart,compare}.ts (the members of the settings)
- packages/print/src/report/range.ts, `blockFilter`; compare.ts, `compareNeeds`; pivot.ts, `pivotNeeds` (what each block asks the store)
- packages/server/test/totals/shapes.test.ts; packages/server/test/background/totals-plan.test.ts (`publishBodies`, `page`, `pageBody`, `block`, `planOnce`, `shapesOf`, `one`) and its totals-support.ts; packages/server/src/totals/plan-tenant.ts, `PlanTenantOptions` (`from` is the planning number, 40,000 in the product; these tests set `seams.from = 3`)

## Owns

- packages/server/src/totals/shapes.ts, packages/server/test/totals/shapes.test.ts, packages/server/test/background/totals-plan.test.ts (added cases)

## Do not change

- the extractors `figure` and `chart` and their expectations; packages/records; packages/print

## Interfaces

Four registrations with `defineTotalsShapes`, made of the steps that exist, the reasons tried in this order: measure, filter, range, groupings.

| Block | measures | date field and dimensions |
| --- | --- | --- |
| `report.table` | each entry of `measures` (an array of 1 to 10; anything else: `measure`) | `filter`; `range`; `groupBy`; `thenBy` when present |
| `report.pivot` | `measure` | `filter`; `range`; `rows`; `columns` |
| `report.chart` | `measure` | `filter`; `range`; `groupBy`; `seriesBy` when present |
| `report.compare` | `measure` | `filter`; `dateFieldId` as a range |

- `range`: absent is fine. Present: an object whose `fieldId` names a `date` or `dateTime` field of the type, which becomes the date field (the variables do not matter); anything else gives `unplannable: 'filter'`, because the block then reads nothing. `dateFieldId` has the same rule and must be there.
- A grouping has the rule of `readGroupBy` (with a period: the date field; without one: a `date` field is the date field, any other field that can be grouped a dimension; a `dateTime` without a period, `id` and an unknown field give `group`). Both groupings on one field are one entry. Two different date fields give `dateFields`, as today.
- Computed fields are refused already: `plan` gives its steps the lookup `storedTypeIn(type)` of `@erp/records/rollup-plan`, in which a computed field is unknown. Exists: use it (register through `plan`), so the new extractors have it too.
- One shape per block covers all its queries (cells, column totals, row totals, corner, foot): a rollup with both dimensions answers each of them.
- `report.list`, `report.params` and `report.export` ask for no totals: no registration.
- Write each step once with the name of the setting as argument; do not copy `readGroupBy`.

## Tests, names with these tags

- `report-shapes:` each block with all its members and with the fewest; the same field twice; period on the range's field; a range on another field than the period
- `report-malformed:` for each block: settings with a member of a wrong type, missing, null, a field of another type, a hostile object (a getter that throws, `__proto__`): `unplannable` with its reason, never a throw
- `report-computed:` a computed field as measure, grouping and range
- `plan-report-page:` (totals-plan.test.ts) a published page with a table (range, two groupings) and a pivot over a type above the planning number gets the merged rollup; a page with only `report.list` gets none

## Done when

- `pnpm test packages/server/test/totals packages/server/test/background/totals-plan.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- Answering a query with two groupings from stored totals (TS9CS04).
