# Review of TS9CS12: Documents

The new sections were compared with the code they describe. Eight sentences were wrong or incomplete; all are repaired. Only lines this step had added were changed, so `docs/` still has added lines only against the commit before the step.

## Found and changed

1. **Medium, `docs/BUILD_REPORT.md`:** "TS9B-KT3 and KT4 keep their earlier readings" was wrong for KT4. TS9CS08 measured it again (367.2 s; `autobuild/kpi.json`, `docs/KPI_LOG.md`). KT4 now has its row; KT3 has one that says it was not measured in this track. The reports of TS9CS10 and TS9CS11 have the same slip and were left alone.
2. **Medium, `docs/RUNBOOK.md`:** "A slow or hung copy does not cost an export its file" contradicted the accepted case in ARCHITECTURE. It now says when the export ends as `report_too_large` and what staff do then.
3. **Medium, `docs/ARCHITECTURE.md`, two builds:** "an error that is not the copy's" was wrong. Any error but "still being prepared" ends the export without a second build, a read that failed on the copy included (`firstWhole`, finding TS9C-R8).
4. **Low, `docs/ARCHITECTURE.md`, `thenBy`:** a date-time key without a period was listed as "computed live". `checkGroupBy` refuses it (`not_groupable`).
5. **Low, `docs/ARCHITECTURE.md`, replaced sentences:** the older text on when a report export is built again, and its call of `exportAccess` with three arguments, was missing from the list. Added, quoted.
6. **Low, `docs/ARCHITECTURE.md`, cost of a build given up:** the build on the database itself that loses was not mentioned. Added.
7. **Low, `docs/BUILD_REPORT.md`:** the higher K6 navigation reading (92.9 ms; 56.6 on main, 65.5 earlier on the branch) was left out, although TS9CS10 names it beside K5. Added.
8. **Low, `docs/HUMAN_TODO.md` TS9C-1:** it did not say which values the two URLs take, that the admin project needs a redeploy, or that `reporting.status` has no screen. Added.

## Checked

- **By reading:** `totals/shapes.ts`, `reports/export.ts`, `print/access.ts`, `reporting-as-of.ts`, `procedures/csv.ts`, `reporting.status` and its contract, `packages/db/src/reporting.ts` and `env.ts`, the matcher and `store-totals.ts`, the report sheets, `tools/db/replica.mjs`. The quotes of the older sections are exact.
- **Readings:** K1 to K7, TS9B-KT1 and KT2 and the suites agree with `autobuild/kpi.json`, `docs/acceptance/suites.json` and the reports of TS9CS08 to TS9CS11. The two inserted rows (`kpi:k1`, `test:legacy`) are right. The test tags named for Q32.50 to Q32.56 exist in the files given.
- **Run:** `pnpm test packages/permissions/test/matrix/part-32-reports.test.ts`: 162 passed (160 cases and 2 checks, as written).

After the last change of the documents: `node tools/checks/report.mjs` prints `report: ok`; `node tools/checks/findings.mjs --schema` and `node tools/checks/runbook.mjs` pass; `node tools/verify.mjs --only check` ends `verify: ok`. The full `pnpm verify`, typecheck and lint were not run: only documents changed.

For the chain session: the step's report asks to narrow finding TS9C-R1. `autobuild/FINDINGS.md` already says that it is repaired for report exports, so nothing is left to do there.

Changed files: `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`. Frozen files: none. Files copied from elsewhere: none.
