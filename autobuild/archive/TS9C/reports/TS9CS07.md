STATUS: DONE

# TS9CS07 · Isolation cases and the permission matrix of reports on stored totals

Built: `packages/permissions/test/matrix/part-32-reports.test.ts` (160 cases and 2 checks), `packages/server/test/isolation/part-32-reports.test.ts`
(6 tests), two cases in `packages/records/test/rollup/store-then-by.test.ts`, and `packages/permissions/test/matrix/part-10b-run.ts` with the helpers
moved out of `part-10b.test.ts`. No leak and no difference was found, so no product file changed.

## Done when

1. `pnpm test packages/permissions/test/matrix/part-32-reports.test.ts packages/permissions/test/matrix/part-10b.test.ts packages/server/test/isolation/part-32-reports.test.ts packages/server/test/isolation/reports.test.ts`:
   `Test Files 4 passed (4)`, `Tests 526 passed (526)`. Part 10b still has its 353 tests (352 cases and the count).
2. `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation/part-32-reports.test.ts`: `Tests 6 passed (6)`.
3. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (3972 cases, 0 failed; tenant tables covered 133 of 133; tenant procedures covered 316 of 316; tenant jobs covered 69 of 69)`.
   One run, to its end; TS9C-R7 did not show.
   `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (24026 of 24026 matrix cases pass, 0 fail ...)`. The new file is 162 of them. The last reading in
   `autobuild/kpi.json` was 23,830; the other 34 are not from this step.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
5. `pnpm test packages/records/test/rollup/store-then-by.test.ts`: `Tests 26 passed (26)`, both storage settings.
6. Full `pnpm verify`, first run: `Test Files 2626 passed | 34 skipped (2660)`, `Tests 114391 passed | 63 skipped (114454)`, `verify: ok in 3532.7 s`,
   `TS9C-EXIT 0`. After it only the line in `docs/DECISIONS.md` was added; `--only check` and the four files of item 1 were run again and passed.

Verify: exit 0

Do the tests bite: with `rollups` switched off in `packages/server/src/reports/export.ts` for a moment, 46 tests failed (168 in the two new
files). The file was put back and is unchanged. No other fault was planted; a leak between tenants or a wrong read rule was not tried.

Stored answers: 45 of the 45 totals answers of the 80 screen cases carry `computedAt`, and 42 of the 80 spreadsheets say "Figures as of" (33 + 9).
Both numbers are asserted from the oracle, and each case asserts its own answer. Design 2.4 forbids none of the 45, so no exception is named.
The plan job made two rollups: email, stage and region without a date; email by `closed`. Both measure the amount.

## Where each case of design 5.4 is proven

- Export of A with the copy configured, same content as without, never data of B: `isolation/reports-copy.test.ts` `TS9C case 1` (live totals);
  `isolation/part-32-reports.test.ts` `TS9C case 2`, `reports.export.pdf` and `.xlsx` (stored totals).
- Roles changed after asking: `reports-copy.test.ts` `TS9C case 3`; with stored totals `part-32-reports.test.ts` `TS9C case 2`, "a person of A whose role is narrowed".
- A total of two keys on screen beside B: `part-32-reports.test.ts` `TS9C case 2`, first test.
- `reporting.status` shows no tenant: `part-32-reports.test.ts` `TS9C case 4`.
- Reads but may not export: `reports-copy.test.ts` `TS9C case 5`.
- K2, the part 10b matrix a second time: `matrix/part-32-reports.test.ts`.

Suite times:
- Matrix file alone: 12.9 s from start to end, of which 60 % (7.8 s) is tests; 10.6 s inside the full verify. The aim of 10 s is met by the tests, not by the whole command.
- Isolation file alone: 9.8 s, of which 43 % is tests; 6.0 s inside the full verify. In the legacy layout: 9.9 s (11.7 s with the start of pnpm).
- `pnpm kpi:k1 --gate`: 249 s, over the 240 s limit of its suite, with 0 leaks. Known on main (findings TUI17-close-21 and T20C-F5); no limit was moved.
- `pnpm kpi:k2 --gate`: 96 s, under its 100 s limit by 4 s.

Reused: `part10bCases` and the oracle; `totalsJobs`, `seams`, `runByEvent` (totals-support.ts); `dropTenants`; `horizonPast`, `definition`, `startRollup`,
`buildAll`, `putRecords`, `rollupOf`, `rowsOf`; `rollupsOf`, `storedRollups`; `storeOf`, `served`; `seedTenant`, `signInAs`, `callAs`, `adminTestApp`;
`reportingStandInEnv`, `endReportingPools`; `readXlsx`, `readFakePdfs`, `grantFeatures`, `setFeatures`. Nothing generic was needed, so no package search was made.

Deviations:
- "No statement sent" for the computed second key that is not ready: the read of `tenant.computed_fields` is sent, with and without `rollups`, because it
  tells that the field is not ready. The test asserts that nothing else is sent (line in `docs/DECISIONS.md`). The hidden measure sends no statement at all.
- Both added cases stand inside the existing test `thenby-refusals:`, whose title is unchanged.
- The matrix waits with `horizonPast` and then syncs once, instead of syncing in a loop; that nothing is pending is asserted.
- The rollups of the isolation file are made by the test with one definition for A and B; those of the matrix come from the plan job.
- The live answer the screen case is compared with is that of a store without `rollups` that reads everything, as in `isolation/part-32.test.ts`; the
  expected figures are also calculated by hand. The control files are made with the feature off and no copy.
- The matrix tenant also holds the records of the `table` type, without pages: they give the markers that must be absent.

Skipped: none. The copy is the stand-in (the test database under another application name); no real standby was read in this step.
