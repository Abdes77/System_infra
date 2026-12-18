# Review of TS9MS04 · Shapes of figure and chart

No changes needed.

What I checked:
- **Interfaces against the brief and design 4.2:** `defineTotalsShapes` is a `Map` registry where a
  later registration replaces the earlier one. `totalsShapesOf` behaves as specified:
  - an unknown block type gives `[]`;
  - settings that are not an object, or whose `typeId` is not a string, give
    `{ typeId: null, unplannable: 'settings' }`, and reading `typeId` is guarded, so a hostile proxy
    is covered too;
  - a type not in the schema gives `'type'`;
  - an extractor that throws gives `{ typeId, unplannable: 'settings' }`.
  
  `figure` and `chart` are registered at module load.
- **Extractors against design 2.17 step 1 and the `FIELD_TYPES` flags:**
  - **Measures:** `count` takes no field. `sum` and `avg` need a field whose type, custom or system
    (for example `version`), is `totalable`. Anything else gives `'measure'`.
  - **Filter sets:** a set on a `date` field makes it the date field. A set on any other field
    becomes a dim when the field is `groupable` and is not `id`, so `dateTime`, money and
    `id` give `'filter'`.
  - **Filter ranges:** a range only on `date` or `dateTime` makes it the date field. A number range
    gives `'filter'`.
  - **Filters that do not reduce:** an invalid filter (`parseExpr` throws) or one that does not reduce
    (`constrainedFields` returns null) gives `'filter'`. Errors from `constrainedFields` are caught.
  - **`groupBy` with a period:** the period must be a valid value and the field's type must have
    `periods`.
  - **`groupBy` without a period:** a `date` field becomes the date field. Another field becomes a
    dim when it is groupable and not `id`. Anything else gives `'group'`.
  - **Date fields, dims and measures:** more than one distinct date field gives `'dateFields'`.
    Dims and measures are sorted and unique.
  - **Prototype safety:** members are read with `Object.hasOwn`, so nothing is read from the
    prototype chain.
- **Imports:** `shapes.ts` imports nothing from `@erp/blocks`. It imports `parseExpr` from
  `@erp/records/expr` and `constrainedFields`, `fieldTypeIn` and `TotalsShape` from
  `@erp/records/rollup-plan`. Its one value import from the root `@erp/records` is `FIELD_TYPES`.
  Neither entry point the brief lists exports `FIELD_TYPES`, and `packages/records/src/rollup/**`
  is frozen for this step. That makes this the closest correct choice; it is recorded as a
  deviation and in `docs/DECISIONS.md`.
- **No duplicate code:** no second reduction and no second settings schema.
- **Tests (`packages/server/test/totals/shapes.test.ts`):** every case the brief lists is present
  and checks exact results:
  - figure measures: count, sum and avg on money, number and system fields;
  - filters with sets, ranges and the variables `user.id` and `page.x`; filters that do not reduce
    (`not`, `contains`); a number range; sets on `id`, on a non-groupable field and on a `dateTime`;
  - chart with a period, without a period, on `date` and on `dateTime` without a period, and on a
    non-groupable field;
  - two date fields, an unknown block type and a type not in the schema;
  - malformed settings: null, a string, an array, a missing measure, `fn: 'median'`, `field: 42`,
    `groupBy: 'x'`, `filter: { v: 2 }`, deeply odd nesting, a proxy that throws and a cyclic filter;
  - one registration replacing another, and an extractor that throws.
  
  The tests are pure, with no mocks of the code under test.
- **Scope:** only the owned files changed, plus one line at the end of `docs/DECISIONS.md` (and the
  orchestrator's `autobuild/state.json`).
- **Frozen files:** this step changed no frozen contract file.
- **Copied code:** nothing was copied, so `THIRD_PARTY.md` needs no row.

Commands run:
- `pg_ctlcluster 16 main start`: cluster running.
- `pnpm test packages/server/test/totals`: 1 file, 49 tests passed.
- `pnpm check:imports`: "imports ok: 2242 files, 10856 imports".
- `pnpm verify`: exit 0 ("verify: ok in 761.9 s"; 895 files passed, 17 skipped; 32844 tests passed, 30 skipped).
