STATUS: DONE

Done when:
- `pg_ctlcluster 16 main start` ran first: "Cluster is already running."
- `pnpm verify`: exit 0 ("verify: ok in 721.6 s"). The first full run failed once in `packages/server/test/connectors/call.test.ts` (deadlock 40P01 under the load of the full suite, a test of another track that does not touch totals). It passed alone (22 tests) and the full run passed on the second try.
- `pnpm test packages/server/test/totals`: 1 file, 49 tests passed.
- Imports of `shapes.ts`: `@erp/records` (`FIELD_TYPES` data table and types), `@erp/records/expr` (`parseExpr`), `@erp/records/rollup-plan`; nothing from `@erp/blocks`.
- `pnpm check:imports`: "imports ok: 2242 files, 10856 imports".

Built: `packages/server/src/totals/shapes.ts` (`defineTotalsShapes`, `totalsShapesOf`, `figure` and `chart` extractors registered at load); `packages/server/test/totals/shapes.test.ts` (figure count/sum/avg, filters with sets, ranges, variables, non-reducible, `id`, non-groupable; chart with and without period, date, dateTime; two date fields; unknown block; type not in schema; malformed settings including null, string, array, `fn: 'median'`, `field: 42`, `groupBy: 'x'`, `filter: { v: 2 }`, deep nesting, a throwing proxy and a cyclic filter; a registration that replaces another; a throwing extractor).

Deviations:
- `FIELD_TYPES` is not exported by `@erp/records/rollup-plan`, so it is imported from `@erp/records` (the root re-exports `contract.ts`, a data table). Recorded in `docs/DECISIONS.md`.
- The brief gives no order when several things are wrong; reasons are tried measure, filter, group key, then `dateFields` (DECISIONS line). A `null` filter or `period: null` counts as odd (`'filter'` / `'group'`).
- Existing code: reused `parseExpr`, `constrainedFields`, `fieldTypeIn`, `FIELD_TYPES`; no search (platform-specific).

Skipped: none.

UI_DEFERRED: none (no screen).
