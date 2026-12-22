STATUS: DONE

# TS9CS01 · The time of a stored figure in every report file

`report.table`, `report.pivot`, `report.chart` and `report.compare` now print "Figures as of {time}" with the oldest `computedAt` of the totals results they read. The same text is the last row of their sheet (for compare, after the block's own rows in "Figures"). Without `computedAt` there is no line and no row.

- `packages/print/src/report/shared.ts`: `oldestTime`, `asOfRows`, and the text in one place (`asOfText`, used by `frame`).
- `table.ts`, `pivot.ts`, `chart.ts`, `compare.ts`: use them. `index.ts`: head comment only.
- `packages/server/src/print/locales/en.json`: the value of `reports.asOf` is now "Figures as of {time}".
- Tests: `as-of-oldest:` (table, pivot, compare), `as-of-sheet:` and `as-of-none:` (table, pivot, chart, compare). The two existing tests that name the old text have the new one; no other expectation changed.
- `docs/DECISIONS.md`: one line under "Final build, track TS9C".

## Done when

- `pnpm test packages/print packages/server/test/reports packages/server/test/print`: `Test Files 61 passed | 2 skipped (63)`, `Tests 1045 passed | 2 skipped (1047)`. The skips were not added by this step.
- `node tools/verify.mjs --only typecheck`: exit 0 (`verify: pnpm typecheck ok`).
- `node tools/verify.mjs --only lint`: exit 0 (`verify: pnpm lint ok`; warnings only).
- `node tools/verify.mjs --only check`: exit 0 (`verify: pnpm check ok`).
- Full `pnpm verify`, run once on the finished tree: `Tests 57583 passed | 48 skipped (57631)`, `TS9C-EXIT 0`.

Verify: exit 0
Reused: `frame` of report/shared.ts (table now prints through it instead of its own copy), `ctx.format({ type: 'dateTime' })`, `ctx.t('reports:asOf')`, and the row shape of `listSheet`'s "First {count} rows".
Deviations: none
Skipped: none
Plan changes needed:
"Do not run `next`. Pause and push, wait for TS9A and TS9B in main, merge (plan.json, notes 2 and 3), then resume."
No later brief was made wrong by this step.
