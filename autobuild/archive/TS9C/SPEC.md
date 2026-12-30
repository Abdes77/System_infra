# Spec of track TS9C: report pages on stored totals, and exports from the reporting copy

Part 32 of `docs/plan/BUILD_ORDER.md` (work group S9). The design is `docs/design/part-32.md`:
sections 2.4 (rule 3, the second group key), 2.12, 2.14, 4.4, 5.4, 9 (TS9C), 10. Where this spec
names something without its full shape, the shape is there. Requirement ids `Q32.50` to `Q32.57`;
step ids `TS9CS01` and so on. No migration.

## Where the track starts

- Tracks T00, TS9A, TS9M, TS9B and T10B (with what they need: T02A, T02B, T06A, T10A) are merged.
  If their code differs from their designs in a detail, this track follows the code.
- From TS9A: `getTenantDb(tenantId, role?, { copy: 'reporting' })`, `tx.source`, `tx.asOf`,
  `reportingState`, `pnpm db:reporting status`, the stand-in URL in the test and e2e
  environments.
- From TS9M and TS9B: `matchRollup` with up to two group keys; `answerFromRollup`;
  `defineTotalsShapes` and `totalsShapesOf` in `packages/server/src/totals/shapes.ts`; the store's
  `rollups` and `explainTotals` options; `TotalsResult.computedAt` and `.advice`;
  `TotalsNote.tsx`; `pnpm test:rollups`, `pnpm kpi:totals`, the part-32 matrix. A query with
  `thenBy` is answered live with advice `group` (marked as an unknown member).
- From T10B (`docs/design/part-10.md` 4.3, 10.2): `TotalsQuery.thenBy?`, `TotalsGroup.key2?`; the
  report blocks `report.table`, `report.pivot`, `report.chart`, `report.compare` (screen
  definitions in `packages/blocks/src/blocks/report/`, print definitions in
  `packages/print/src/report/`); `exportReport(db, { outputId })` in
  `packages/server/src/reports/export.ts` and the jobs `reports.export.pdf` and
  `reports.export.xlsx`; the part-10b permission matrix.
- From T02A: the staff Operations page (`apps/admin/src/routes/operations`, components in
  `packages/blocks-staff`) and staff permission `jobs.read`.

## Requirements

- **Q32.50 Shapes of report blocks.** Extractors for `report.table`, `report.pivot`,
  `report.chart` and `report.compare` in `packages/server/src/totals/shapes.ts` (design 4.4): the
  date field from `range.fieldId`, `dateFieldId` and group keys with a period; dims from group
  keys without a period (`groupBy`, `thenBy`, `rows`, `columns`, `seriesBy`) and reducible filter
  atoms; measured fields from `measures` or `measure`. Malformed settings give `unplannable`,
  never a throw. A published report page over a large type gets its rollups planned (test through
  `totals.plan`).
- **Q32.51 Two group keys.** `totals.ts` passes `thenBy` as the second group key to `matchRollup`
  and `answerFromRollup`; a `thenBy` query is answered from stored totals when design 2.4 allows,
  with `key2` and the order of T10B (key, then key2, nulls last) and the 1,000-pair limit. Every
  `thenBy` case of T10B's tests that design 2.4 can answer, and the date-range shape of
  `docs/design/part-10.md` 10.2 in a date and a date-time field (whole-hour time zones), are answered
  from stored totals with the same result as live (added to `pnpm test:rollups`); the other `thenBy`
  cases are named in the tests and stay live.
  (Corrected at planning, 22 December 2026: two of T10B's cases can never be stored, a period on two
  different date fields, since a rollup has one, and a range on a number field.)
- **Q32.52 Report blocks show the time and the note.** In print and in the spreadsheet, a block
  answered from stored totals adds "Figures as of {time}" to its caption (`reports:asOf`).
  `TotalsNote` in the four report screen blocks is deferred to UI_DEFERRED.md (owner, 9 December
  2026).
- **Q32.53 Exports read the reporting copy.** `exportReport` builds the person's store on
  `getTenantDb(tenantId, undefined, { copy: 'reporting' })`; the output row, the stored file and
  the notification are written on the database itself as before; the parameters part of the file
  (PDF `keyValues`, sheet "Parameters") gains "Data as of" from `tx.asOf` (`reports:dataAsOf`).
  With the stand-in copy the file's figures and rows equal those made without it; with the copy
  not usable the export reads the database itself and still succeeds.
- **Q32.54 Staff see the copy.** Staff procedure `reporting.status` (permission `jobs.read`,
  feature `admin.core`; output `{ databases: [{ id, configured, usable, lagSeconds, asOf, reason
  }] }`); staff matrix rows (owner, support, no session). The section "Reporting copy" on the
  Operations page is deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q32.55 Isolation and permissions.** K1: `reports.export` of tenant A through the copy never
  holds data of B and equals the export without the copy; `reporting.status` holds database ids
  and numbers only. K2: `packages/permissions/test/matrix/part-32-reports.test.ts`, at least 100
  cases: the part-10b role sets and report blocks with the feature on and rollups built, equal to
  the live results; a hidden field refused alike.
- **Q32.56 Measured and seen.** KT1 gains its fourth shape (a two-key grouping) in `pnpm
  kpi:totals`. An API-level test: a report export over a seeded type with its rollup built
  equals the export with the feature off, and its file says "Data as of". The browser test
  `e2e/totals/report-stored.spec.ts` (the page, the note in preview as a role with a
  non-reducible rule) is deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q32.57 Written down.** Added lines in `docs/ARCHITECTURE.md` (report blocks and exports on
  stored totals and the copy), `docs/RUNBOOK.md` (the Operations section "Reporting copy"),
  `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the part-32-reports cases included | `pnpm kpi:k2 --gate` |
| KT1 answer time at 2,000,000 records | p95 at most 150 ms for all four shapes | `pnpm kpi:totals --gate` |
| KT2 exactness | 0 differences, `thenBy` included | `pnpm test:rollups` |
| K3 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

## What changes for people using the app

In a workspace with `totals.rollups`, report pages over large record types answer quickly, and a
figure from stored totals more than a minute old says "As of …"; printed and exported reports
say "Figures as of" where that applies. Wherever a reporting copy is configured, report exports
read from it and say "Data as of". Staff see the copy's state on the Operations page.

## Frozen clauses changed

`docs/contracts/permissions.md` §5.2 and `docs/contracts/records.md` §6.7, one added sentence each (step
TS9CS05b): read on the reporting copy, the age of a stored total counts from the copy's `asOf`, and
`computedAt` is never later than it. Step TS9CS04 changes the sentence of `docs/contracts/records.md` §6.7 by
which TS9B computes a query with `thenBy` always on the records.
(Corrected at planning, 22 December 2026: "None" was wrong, because TS9B's clauses promise an age of at
most 120 seconds and a usable copy may be 300 seconds behind.)

## Out of scope

- New report block types; scheduled reports; `report.list` on stored totals (it lists records).
- Lists, search or print of one record on the reporting copy.

## Decisions taken by default

- Exports always ask for the reporting copy; whether it is used is the copy's own rule (TS9A).
- "Figures as of" appears only when a block was answered from stored totals.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old TS9CS03 (part) | `TotalsNote` in the four report screen blocks (`report.table`, `report.pivot`, `report.chart`, `report.compare`; themselves deferred with T10B) | `records.totals` (`computedAt`, `advice`) |
| old TS9CS05 (part) | Admin: section "Reporting copy" on the Operations page | admin `reporting.status` |
| old TS9CS06 (part) | `e2e/totals/report-stored.spec.ts`: a report page from stored totals equals the live one; preview as a role with a non-reducible rule shows the note; an export says "Data as of" | `records.totals`, `reports.export` |

## Step outline

Tier and effort are suggestions. No step changes a way into tenant data (TS9A and TS9B were
reviewed for that), so the reviews are on Opus.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS9CS01 | Shapes of report blocks | build | The four extractors; tests (malformed settings, planning through `totals.plan`). Proven by `pnpm test packages/server/test/totals`, `pnpm test packages/server/test/background` | opus, medium | opus, medium | Q32.50 |
| TS9CS02 | Two group keys from stored totals | build | `totals.ts` and `answer.ts` for `thenBy`; the `thenBy` and range cases in the store suites. Proven by `pnpm test:rollups`, `pnpm test:contract` | opus, high | opus, high | Q32.51 |
| TS9CS03 | Exports show the time | build | Captions in print and spreadsheet; catalog texts `reports:asOf`, `reports:dataAsOf`; tests. Proven by `pnpm test packages/print` | opus, medium | opus, medium | Q32.52 |
| TS9CS04 | Exports from the reporting copy | build | `export.ts` on the reporting handle, "Data as of"; `packages/server/test/reports/export-reporting.test.ts` (equal files, fallback). Proven by `pnpm test packages/server/test/reports` | opus, high | opus, high | Q32.53 |
| TS9CS05 | Staff see the copy | build | `reporting.status`, staff matrix rows, `packages/server-admin/test/reporting-status.test.ts`. Proven by `pnpm test packages/server-admin`, `pnpm kpi:k2 --gate` | sonnet, high | opus, medium | Q32.54 |
| TS9CS06 | Cases and measurement | harden | The K1 cases, `part-32-reports.test.ts`, KT1's fourth shape in `tools/kpi/totals.mjs`, the export test of Q32.56. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:totals --gate` | opus, high | opus, high | Q32.55, Q32.56 |
| TS9CS07 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:rollups,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:totals --strict`, then `pnpm kpi:k3` to `pnpm kpi:k7` compared with the start; `node tools/checks/findings.mjs --closed TS9CS07` | sonnet, medium | none | all |
| TS9CS08 | Documents | docs | Added lines only (Q32.57) | sonnet, high | none | Q32.57 |

Order and dependencies: TS9CS02 needs nothing of this track; TS9CS01 and TS9CS04 likewise;
TS9CS03 needs TS9CS02; TS9CS05 needs nothing of this track; TS9CS06 needs TS9CS01 to TS9CS05;
then TS9CS07 and TS9CS08.
