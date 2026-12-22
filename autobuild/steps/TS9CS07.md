# TS9CS07 · Isolation cases and the permission matrix of reports on stored totals

## Outcome

K1 and K2 count what this track opened: an export through the copy never holds another tenant's data, and every report block shows each kind of person the same
with stored totals as without.

## Read

- autobuild/steps/TS9C-common.md
- packages/permissions/test/matrix/part-10b.test.ts and the head and exports of part-10b-oracle.ts (the reference model; do not change it)
- packages/permissions/test/matrix/part-32.test.ts and packages/server/test/isolation/part-32.test.ts (TS9B: how rollups are planned, built and synced in a test)
- packages/server/test/isolation/reports.test.ts (T10B cases 1 to 5), packages/server/test/isolation-jobs/reports.ts, world.ts
- packages/server/test/isolation/reporting-copy.test.ts, "TS9A case 6" (an export through the stand-in)
- packages/server/test/reports/export-reporting.test.ts (TS9CS05: its set-up), packages/server/test/totals/request.test.ts (a tenant with the key)

## Owns

- packages/permissions/test/matrix/part-32-reports.test.ts (new); packages/permissions/test/matrix/part-10b-run.ts (new: the helpers of part-10b.test.ts moved there, so both files use one copy) and part-10b.test.ts for that move only
- packages/server/test/isolation/part-32-reports.test.ts (new)
- product files only to repair a leak or a difference a case finds, with that case as its test

## Do not change

- packages/*/test/contract, part-10b-oracle.ts, the titles, number (352) and expectations of part 10b's cases, the tests of earlier steps, tools/kpi

## The matrix: at least 100 cases, the number asserted, titles starting `part-32-reports matrix`

The persons, roles, records, blocks and expected answers of part 10b's oracle on `json` storage, blocks `report.table`, `report.pivot`, `report.chart`, `report.compare`, on screen (`records.totals` with the person's session) and in the spreadsheet (`exportReport`). The tenant has `totals.rollups`; the
rollups come from the plan job over the published report pages (its option for small types), not from the test, and are built and synced before the cases.

- Every answer equals the oracle's. A hidden field is `unknown_field` on screen and an empty column in the file, as in part 10b.
- The 80 screen cases hold 45 totals answers (the rest is `FORBIDDEN` or `unknown_field`). All 45 carry `computedAt`: the persons' rules are none or one `eq` on a text field, the groupings plain fields, the ranges whole days of a date field. The number is asserted, so a matrix that silently goes live fails. If design 2.4 forbids one of them, it is named in the test with its rule and in the report; the count of the others is asserted.
- In every spreadsheet whose person and block are on that list the row "Figures as of" is there, and in every other one it is not. It is read apart from the facts.

## Isolation: `part-32-reports.test.ts`, names with these tags

- `TS9C case 1:` the jobs `reports.export.pdf` and `reports.export.xlsx` of A through the stand-in, with B holding the same type ids, pages and rollup definitions: A's file equals the one made without a copy (but the line "Data as of") and holds nothing of B; B's output id makes nothing
- `TS9C case 2:` a two-key total of A over stored rows, on screen and in the export, while B's stored rows of the same definition hold other values: only A's
- `TS9C case 3:` a person whose role is taken away after asking gets the file with the roles at run time; one who left the workspace gets none, through the copy too
- `TS9C case 4:` `reporting.status` while A and B hold marker texts: no marker, no tenant id

Say in the report where each case of design 5.4 is proven.

## Time

`kpi:k1` and `kpi:k2` were near their limits before this track (common file, section 2 item 7). One tenant and one build of the rollups for the whole matrix; one export per person and page, shared by its cases. Aim: 10 s for the matrix, 10 s for the isolation file. Write both, and the full times of `pnpm kpi:k1` and `pnpm kpi:k2`, under `Suite times:`.

## Done when

- `pnpm test packages/permissions/test/matrix/part-32-reports.test.ts packages/permissions/test/matrix/part-10b.test.ts packages/server/test/isolation/part-32-reports.test.ts packages/server/test/isolation/reports.test.ts` passes (while you work: the gate runs them inside `kpi:k1` and `kpi:k2`)
- `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation/part-32-reports.test.ts` passes: `pnpm test:legacy` runs this folder in the old layout. Its time stands under `Suite times:`
- `pnpm kpi:k1 --gate` exits 0 with every tenant table, procedure and job covered; `pnpm kpi:k2 --gate` exits 0 at 100 % and its total grew by the new cases
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, `Suite times:`, `Stored answers:` (how many of the matrix)

## Out of scope

- The browser test (deferred). New behaviour. Speed (TS9CS08). The export end to end through the API (`stored-export:` of TS9CS05).
