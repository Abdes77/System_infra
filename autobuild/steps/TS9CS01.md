# TS9CS01 · The time of a stored figure in every report file

## Outcome

A report block that got a totals result with `computedAt` says so in the PDF and in the spreadsheet, as "Figures as of {time}", with the oldest
time of everything it shows. Today the PDF shows the time of one of several results, and the spreadsheet drops it. This step works on
`@erp/print` alone, whose result type has had the member since T10B; it needs nothing of the tracks TS9A and TS9B, which are not merged yet.

## Read

- autobuild/steps/TS9C-common.md, sections 1 and 3, and section 2 items 1 and 2
- packages/print/src/report/shared.ts (`frame`), table.ts (`tableModel`, `printTable`, `tableSheet`), pivot.ts (`pivotModel`, `pivotSheet`), chart.ts (from `chartModel`), compare.ts (from `compareModel`)
- packages/print/src/report/list.ts (`listSheet`: how the row "First {count} rows" is written; do it the same way)
- packages/print/src/walk.ts lines 50 to 70 (`PrintTotalsResult`)
- packages/print/test/report/table.test.ts lines 340 to 365, pivot.test.ts lines 310 to 330, chart.test.ts lines 255 to 275, compare.test.ts lines 250 to 300, and fixtures.ts
- packages/server/src/print/locales/en.json, `reports.asOf`

## Owns

- packages/print/src/report/{shared,table,pivot,chart,compare,index}.ts (index.ts: the head comment only)
- packages/print/test/report/{table,pivot,chart,compare}.test.ts
- packages/server/src/print/locales/en.json: the value of `reports.asOf`, nothing else

## Do not change

- packages/records, packages/server but the one text, packages/print/src/walk.ts, docs/contracts. TS9A and TS9B are building there. The gate refuses any change outside packages/print, that catalog, docs/DECISIONS.md and autobuild/ (your report, a finding)

## Interfaces

- In shared.ts: `oldestTime(...results: (PrintTotalsResult | null | undefined)[]): string | undefined`, the earliest `computedAt` of the
  results, compared as instants; `undefined` when none has one. Table: groups and foot; pivot: cells, columns, row totals, corner; compare: both ranges; chart: its one result.
  A result without `computedAt` was computed just now and does not count.
- In shared.ts: one helper that gives the sheet row, `[ctx.t('reports:asOf', { time }), null, ...]` as wide as the sheet's columns, or no row. It is the last row
  of the sheet of a table (below the total row), pivot and chart. For `report.compare`, whose rows go into the shared sheet "Figures", it follows that block's own rows.
- The time is formatted as in `frame` (`ctx.format({ type: 'dateTime' }, ...)`). `table.ts` prints its own frame: use the same helper, do not write the text twice.
- `reports.asOf` becomes `"Figures as of {time}"`. No result carries a time yet, so nobody has seen the old text; the two tests that name it get the new
  text. No other expectation changes. Later "Data as of" stands beside it and must not be confused with it.

## Tests, names with these tags

- `as-of-oldest:` table (foot older than the groups), pivot (each of the four results alone, and two of them), compare (the earlier range older)
- `as-of-sheet:` the last row of the sheet of table, pivot, chart and compare, with one and with several results
- `as-of-none:` without `computedAt` the document and the sheet are what they are today, for all four types

## Done when

- `pnpm test packages/print packages/server/test/reports packages/server/test/print` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`
- under `Plan changes needed:` the report has this text, word for word and on one line (the gate looks for it), because the running session acts on it: "Do not run `next`. Pause and push, wait for TS9A and TS9B in main, merge (plan.json, notes 2 and 3), then resume." Below it name a later brief that your work made wrong, if any; the briefs themselves are corrected in TS9CS02

## Out of scope

- "Data as of" and who sets `computedAt` (TS9CS05). The note in the screen blocks (deferred).
