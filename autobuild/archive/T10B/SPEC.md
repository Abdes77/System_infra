# Spec of track T10B: report pages and exports

Part 10 of `docs/plan/BUILD_ORDER.md`, the report half of work group F7 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-10.md` (sections 2.5, 2.22 to 2.27, 4.3,
5 "T10B", 6, 9, 10.2); it holds the exact names and this spec points at them. Step ids are
`T10BS01` to `T10BS11`. No migration, no online step. Branch `claude/final-build-t10b`.
Needs, merged: T10A (print definitions, `buildPrint`'s loading, `print_outputs`, the output
procedures, `usePrint().useOutput`; through it T07A's `notify` and T07B's formula language) and
T02B (the rewritten `packages/records/src/store/totals.ts` with the guard).

Words: a *report page* is a page with `report.*` blocks; its *parameters* are page variables.
*Two-level totals* group by a field and then by a second (`thenBy`). A *calculated column* is a
formula over the measures of one row of a report table.

## Where the track starts

- `store.totals` groups by at most one field (records.md §6.7); T02B's guard refuses unindexed
  group fields on large types.
- Blocks `figure` and `chart` show totals; `list` shows records; nothing exports a page.
- T10A: `@erp/print/blocks`, `loadPrintCtx`, `buildPrint`, `renderPdf`, `tenant.print_outputs`,
  `createOutput`, `claimOutput`, `finishOutput`, `failOutput`, `print.output*`, "My files".
- T07A: `notify`, `defineNotificationKind`. T07B: `@erp/formula/parse`, `/check`, `/eval`.
- `records.exportCsv` writes no audit row.

## Requirements

- **Q10.40 Two-level totals.** `thenBy` on `store.totals`, the API schemas, `TotalsQuery` of the
  blocks contract and `TotalsGroupState.key2`, as design 2.22 and 4.3, in both storage settings;
  the guard applies; the sentences of design 6 (row T10B) appended to `docs/contracts/records.md`
  §6.7 with their record line; the frozen totals tests still pass unchanged.
- **Q10.41 Report definitions.** `packages/print/src/report/` (entry `@erp/print/report`):
  `report.params`, `table`, `pivot`, `chart`, `compare`, `list`, `export` with the settings of
  design 4.3, `rangeFilter` and `comparisonRange` exactly as design 2.23 and 10.2, needs and
  print functions; the dependency line `print -> formula`.
- **Q10.42 Calculated columns.** `planCalculated` as design 2.24; issues returned with the result and an empty cell with a notice in print (showing the issues under the column in the builder preview, and the parser loaded lazily in the browser, are deferred with the screens, owner 9 December 2026).
- **Q10.43 Screen blocks.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: Screen definitions in `packages/blocks/src/blocks/report/`, registered
  and described in `docs/BLOCKS.md`: the parameter bar sets page variables and its initial
  period; tables and pivots are accessible tables (caption, header cells with `scope`); the
  chart is drawn from `chartSvg` with a hidden table of its numbers; compare shows change with a
  text sign; each block shows `computedAt` when present and the guard's messages when refused.
- **Q10.44 Export.** `exportReport`, jobs `reports.export.pdf` (queue `pdf`) and
  `reports.export.xlsx` (queue `bulk`) as design 4.3: built as the person, one sheet per block,
  `report.params` first, the limits and notices of design 2.25, the 15-second deadline, files of
  kind `report_export`, audit `report.exported`, the notification `report.ready` in the same
  change.
- **Q10.45 Procedure.** `reports.export` as design 4.3 (`vars` checked against the page's
  declared variables, at most 2,000 bytes; audit `report.export_requested`; `commandId`; the
  limit of 10 outputs in progress); feature `reports.export`.
- **Q10.46 CSV export audit.** `records.exportCsv` writes audit action `records.exported`
  `{ typeId, rows, truncated }` and event of the same name in one `commitChange`.
- **Q10.47 Button and hook.** `BlockRuntime.reports` with `useReports()`; the output's state
  through `usePrint().useOutput`. The block `report.export` and the builder starter "New report
  page" (design 4.3) are deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q10.48 Texts and direction.** Catalog namespace `reports`, the settings labels, the
  notification texts; `ar-XB` regenerated; charts mirrored for right to left.
- **Q10.49 Browser proof.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/reports.spec.ts` (a report page from the starter: parameter bar,
  table with a calculated column, pivot, chart, compare, list; export to spreadsheet and PDF,
  the notification, the file in "My files"; a second person with a hidden measure sees it
  refused on screen and empty in the file) and `e2e/a11y/reports.spec.ts` pass; `minPassed`
  raised.
- **Q10.50 Isolation and permissions hold.** The five attack cases of design section 5 (T10B)
  with the two job cases; `packages/permissions/test/matrix/part-10b.test.ts` with at least 80
  cases in both storage settings, counted by K2.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks, with one procedure and two jobs more | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with `part-10b.test.ts` | `pnpm kpi:k2 --gate` |
| K3 list and grouped total | not worse than on `main` | `pnpm accept:run --only kpi:k3` |
| K6 shell | not worse | `pnpm kpi:k6 --gate` |
| K4, K5, K7 | not worse | `pnpm accept:run --only kpi:k4,kpi:k5,kpi:k7` |
| KB1 pivot 12 months × 20 owners over 100,000 records of one type, p95 | at most 1,000 ms | `pnpm test packages/records/test/totals-then-by.kpi.test.ts` |
| KB2 spreadsheet export of a 10,000-row list | inside one job run (under 15 s) | `pnpm test packages/server/test/reports/kpi.test.ts` |

## What changes for people using the app

With `reports.pages` on: report pages with a parameter bar (period, record, choice, person),
tables with calculated columns, pivot tables, charts, lists and figures compared with the
previous period or year. With `reports.export`: "Export PDF" and "Export spreadsheet" put the
file in "My files" and send an inbox notification. Administrators get "New report page" in the
builder. A CSV export writes an audit entry. Nothing changes without the keys.

## Frozen clauses changed

`docs/contracts/records.md` §6.7: the sentences of design section 6 (row T10B), with a
`- CONTRACT` line in `docs/DECISIONS.md` and an independent review that names the file by its
full path. The frozen tests `store-totals.test.ts` and `store-cases.json` are not edited.

## Out of scope

Pre-computed totals and a reporting copy (TS9). The shared 60-second totals memory (T06A).
Scheduled reports (part 8). Exports over many job runs. Changing blocks `figure` and `chart`.

## Decisions taken by default

- A period parameter is two page variables of type `date`; the initial period applies only when
  both are null.
- `thenBy` without `groupBy` is `needs_groupBy`; `thenBy` equal to `groupBy` is allowed.
- Pivot columns beyond `maxColumns` add up in one column "Other"; the order of columns is the
  store's order of `key2`.
- PDF lists stop at 1,000 rows, spreadsheet lists at 10,000; the file says "first n rows".
- The export's paper comes from the `report.export` block; A4 portrait by default.
- If `tools/kpi/k2.mjs` does not read `packages/permissions/test/matrix/*.test.ts` when T10BS08
  starts, the step adds that glob.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T10BS04, T10BS05 | Report screen blocks in `packages/blocks/src/blocks/report/`: `report.params` (parameter bar setting page variables and the initial period), `report.table`, `report.compare` (change with a text sign), `report.pivot`, `report.chart` (from `chartSvg`, with a hidden table of its numbers), `report.list`; accessible tables; `computedAt` and the guard's messages; `docs/BLOCKS.md` | `records.totals` (with `thenBy`), `records.list`, `useReports` |
| old T10BS08 (part), T10BS09 | Block `report.export` with the output's state inline; builder starter "New report page" | `reports.export`, `usePrint().useOutput`, `print.outputDownload`; `builder.draftApply` |
| old T10BS11 | Browser suites `e2e/reports.spec.ts` (starter page with parameter bar, calculated column, pivot, chart, compare, list; export to spreadsheet and PDF, notification, file in My files; hidden measure refused on screen and empty in the file), `e2e/a11y/reports.spec.ts` | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T10BS06 → T10BS04, T10BS07 → T10BS05, T10BS08 → T10BS06, T10BS10 → T10BS07, T10BS12 → T10BS08, T10BS13 → T10BS09, T10BS14 → T10BS10, T10BS15 → T10BS11; removed: T10BS04, T10BS05, T10BS09, T10BS11.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T10BS01 | Two-level totals | build | `totals.ts` with `thenBy`; schemas; `TotalsQuery.thenBy`, `key2`; runtime pass-through; `packages/records/test/totals-then-by.test.ts` (both storage settings, the guard); records.md §6.7 sentences and record line. Proven by the test, `pnpm test:contract`, `pnpm check` | opus, high | fable, high (permissions; frozen file) | Q10.40 |
| T10BS02 | Report definitions | build | `packages/print/src/report/{range,params,table,pivot,chart,compare,list,export}.ts`; tests (ranges in date and date-time, time zones, leap day). Proven by the tests | opus, high | opus, medium | Q10.41 |
| T10BS03 | Calculated columns | build | `packages/print/src/report/calc.ts`; the `print -> formula` line; tests. Proven by the tests, `pnpm check:imports` | opus, medium | opus, medium | Q10.42 |
| T10BS04 | Export jobs | build | `packages/server/src/reports/export.ts`; the two jobs; kind `report.ready`; `packages/server/test/reports/{export,xlsx,notify}.test.ts`; K1 job cases. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | fable, high (isolation) | Q10.44 |
| T10BS05 | Procedure and audits | build | contract `reports.ts`, handler, isolation inputs; `records.exportCsv` audit; `packages/server/test/procedures/{reports,csv-audit}.test.ts`; K1 cases 1, 2, 4, 5. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | fable, high (permissions) | Q10.45, Q10.46 |
| T10BS06 | Reports hook | build | `BlockRuntime.reports`, `useReports`; runtime wiring; tests. Proven by `pnpm verify`, `pnpm test:contract` | sonnet, high | opus, medium | Q10.47 |
| T10BS07 | Texts and direction | build | catalog keys; `pnpm i18n:test-language`; right-to-left chart test. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q10.48 |
| T10BS08 | Permission matrix | test | `packages/permissions/test/matrix/part-10b.test.ts` (at least 80 cases). Proven by `pnpm kpi:k2 --gate` | opus, high | fable, high (permissions) | Q10.50 |
| T10BS09 | Hardening and KPIs | harden | attack case 3 if not yet present; `effect` on the procedure; `totals-then-by.kpi.test.ts` (KB1), `packages/server/test/reports/kpi.test.ts` (KB2); repairs. Proven by `pnpm kpi:k1 --gate`, the two kpi tests | opus, high | fable, high (isolation) | Q10.50 |
| T10BS10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; `pnpm accept:run --only kpi:k3,kpi:k4,kpi:k5,kpi:k7`; `node tools/accept/run.mjs --floor`; KB1, KB2; the latest run of GitHub job `e2e` read | opus, medium | opus, medium | all |
| T10BS11 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (report pages, exports, `thenBy`), `docs/HOWTO.md` ("How to build a report page"), `docs/RUNBOOK.md` (export failures, `report_too_large`), `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (decision 022 corrections of design 11). Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order and dependencies: T10BS01 first. T10BS02 after it; T10BS03 after T10BS02. T10BS04 after T10BS03; T10BS05 after T10BS04. T10BS06 after T10BS05; T10BS07 after T10BS06.
T10BS08 after T10BS05. T10BS09 after T10BS07 and T10BS08. T10BS10, T10BS11 last, in that order.
