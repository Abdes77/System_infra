# TS9CS07 · Isolation cases and the permission matrix of reports on stored totals

## Outcome

K1 and K2 count what this track opened: an export through the copy never holds another tenant's data, and every report block shows each kind of person the same
with stored totals as without.

## Read

- autobuild/steps/TS9C-common.md
- packages/permissions/test/matrix/part-10b.test.ts and the head and exports of part-10b-oracle.ts (the reference model; do not change it)
- packages/permissions/test/matrix/part-32.test.ts and packages/server/test/isolation/part-32.test.ts (TS9B: how rollups are planned, built and synced in a test); packages/server/test/background/totals-support.ts (`seams.from`, `totalsJobs`, `runByEvent`); packages/server/test/background/totals-plan.test.ts, `deals` and the hooks before `planOnce` (`totals.plan` over a published configuration)
- packages/server/test/isolation/reports.test.ts (T10B cases 1 to 5), packages/server/test/isolation-jobs/reports.ts, world.ts
- packages/server/test/isolation/reporting-copy.test.ts, "TS9A case 6" (an export through the stand-in)
- packages/server/src/print/load.ts, the part `need.kind === 'totals'` (`keysOnly`); packages/server/test/reports/export-reporting.test.ts (TS9CS05a and b: its set-up), packages/server/test/isolation/reports-copy.test.ts (`TS9C case 1` and `case 3`, done: an export of A through the copy beside B; roles taken away after asking), packages/server/test/totals/request.test.ts (a tenant with the key)

## Owns

- packages/permissions/test/matrix/part-32-reports.test.ts (new); packages/permissions/test/matrix/part-10b-run.ts (new: the helpers of part-10b.test.ts moved there, so both files use one copy) and part-10b.test.ts for that move only
- packages/server/test/isolation/part-32-reports.test.ts (new)
- packages/records/test/rollup/store-then-by.test.ts: the two added cases below
- product files only to repair a leak or a difference a case finds, with that case as its test

## Do not change

- packages/*/test/contract, part-10b-oracle.ts, the titles, number (352) and expectations of part 10b's cases, the tests of earlier steps, tools/kpi

## Set-up with totals-support.ts

- `totalsJobs()` sets `seams.schemaOf` to its own sample type in a `beforeAll`. `delete seams.schemaOf` in a later `beforeAll`, as totals-plan.test.ts does; else the jobs work on the sample type and not on the published ones.
- The plan finds the large types in `tenant.record_counts`: run `RECORD_COUNTS_JOB` by event (`runByEvent`) before it, and set `seams.from` to at most 5 (part 10b's `json` type has five live records).
- Sync until `pending` is false, as `synced` in request.test.ts: an open transaction of another test file holds the horizon back, and one pass is then not enough.

## The matrix: at least 100 cases, the number asserted, titles starting `part-32-reports matrix`

The persons, roles, records, blocks and expected answers of part 10b's oracle on `json` storage, blocks `report.table`, `report.pivot`, `report.chart`, `report.compare`, on screen (`records.totals` with the person's session) and in the spreadsheet (`exportReport`). The tenant has `totals.rollups`; the
rollups come from the plan job over the published report pages (`from` of `PlanTenantOptions`, 40,000 in the product), not from the test, and are built and synced before the cases.

- Every answer equals the oracle's. A hidden field is `unknown_field` on screen and an empty column in the file, as in part 10b.
- The 80 screen cases hold 45 totals answers (the rest is `FORBIDDEN` or `unknown_field`). All 45 carry `computedAt`: the persons' rules are none or one `eq` on the `email` field, which can be a dimension, the groupings plain fields, the ranges whole days of a date field. The number is asserted, so a matrix that silently goes live fails. If design 2.4 forbids one of them, it is named in the test with its rule and in the report; the count of the others is asserted.
- A file reads its totals with the person's export access, which for these persons is their read rule (their roles name no `export`). The row "Figures as of" is in every spreadsheet that read a total, and in no other one: the 33 whose person and block are on that list, and 9 more, `report.table`, `report.pivot` and `report.chart` with the measure hidden under the three rules that allow reading. On screen those are `unknown_field`; the file still asks the store, the table for its own count, the pivot and the chart for the groups with a count they never show (`keysOnly`), and the column of the hidden measure stays empty. The 42 of 80 are asserted. The row is read apart from the facts (`factsOfSheet` would take it for data).

## Isolation: `part-32-reports.test.ts`, names with these tags

- `TS9C case 2:` a two-key total of A over stored rows, on screen and in both export jobs through the stand-in, while B holds the same type ids, pages and rollup definitions with other values: A's figures only, equal to those without stored totals and without a copy; B's output id makes nothing. The case asserts that both were used: B's rollup is live as A's is; the screen answer carries `computedAt`; each file, pdf and xlsx, says "Figures as of" and "Data as of"; the control file (feature off, no copy) says neither
- `TS9C case 2:` also for a person of A whose role is narrowed between asking and the job, to a rule stored totals can answer (`eq` on a dimension of the rollup): the file has the figures of the new role and still says "Figures as of"
- `TS9C case 4:` `reporting.status` while A and B hold marker texts: no marker, no tenant id

## Refusals with two keys (Fable review of TS9CS04)

In store-then-by.test.ts, `thenby-refusals:` also for a hidden measure under two keys (`unknown_field` at `measures`) on a rollup that measures it, and for a stored computed second key that is not ready (`field_not_ready` at `thenBy`): the same refusal as without `rollups`, and no statement sent.

Say in the report where each case of design 5.4 is proven.

## Time

`kpi:k1` and `kpi:k2` were near their limits before this track, and `kpi:k1` is regularly over its own on main; K1 and K2 run with one worker more than the CPUs, and K2 without isolation between files (`tools/kpi/workers.ts`, `tools/kpi/k2.vitest.config.ts`), so builds, syncs and waits belong in hooks, not in cases (common file, section 2 item 7). One tenant and one build of the rollups for the whole matrix; one export per person and page, shared by its cases. Aim: 10 s for the matrix, 10 s for the isolation file. Write both, and the full times of `pnpm kpi:k1` and `pnpm kpi:k2`, under `Suite times:`.

A `pnpm kpi:k1` that is red only in packages/server/test/isolation/lifecycle.test.ts, "no lifecycle procedure answers a record value" (`queued` for `running`), has the known cause TS9C-R7 in autobuild/FINDINGS.md: it is the keeper's. Do not repair it or touch the test; record it in the report and run once more.

## Done when

- `pnpm test packages/permissions/test/matrix/part-32-reports.test.ts packages/permissions/test/matrix/part-10b.test.ts packages/server/test/isolation/part-32-reports.test.ts packages/server/test/isolation/reports.test.ts` passes (while you work: the gate runs them inside `kpi:k1` and `kpi:k2`)
- `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation/part-32-reports.test.ts` passes: `pnpm test:legacy` runs this folder in the old layout. Its time stands under `Suite times:`
- `pnpm kpi:k1 --gate` exits 0 with every tenant table, procedure and job covered; `pnpm kpi:k2 --gate` exits 0 at 100 % and its total grew by the new cases
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, `Suite times:`, `Stored answers:` (how many of the matrix)

## Out of scope

- The browser test (deferred). New behaviour. Speed (TS9CS08). The export end to end through the API (`stored-export:` of TS9CS05b).
