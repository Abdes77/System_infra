# TS9AS06 · The cost of a CSV export on the copy (`pnpm perf:csv`, KR2)

## Outcome

`pnpm perf:csv` (`tools/perf/csv.ts`, run with tsx like `perf:writes`) records how long a CSV
export of 50,000 rows takes through the reporting handle compared with the same export on the
database itself, on the local stand-in, and appends one row to `docs/KPI_LOG.md`
(`autobuild/SPEC.md` Q32.9, KR2; design part 32, section 9). The stand-in is the test database
under a second pool, so the reading is the cost the option adds (the state check, the second pool),
not the relief a real replica gives. Target: recorded, and the export through the copy at most 20 %
slower (median against median); above that the command still writes its row (with `over 20 %`)
and exits 1.

What it does, on the test databases only (`.env.test`; every other database URL of the shell is
dropped, as `writesEnv` of `tools/perf/writes.ts` does):

1. Makes a workspace with `crmWorkspace()` of `packages/server/test/procedures/support.ts` (its
   `DEAL` type) and turns `records.csv` on with `grantFeatures(tenantId, ['records.csv'])` of
   `packages/server/test/print/support.ts`; then inserts 50,000 deal rows by set-based SQL as the
   migrator with the tenant set into the table of the tenant's layout (`testRecordTable()` of
   `@erp/records/testing`, or `tableOf`), the way `tools/perf/seed.ts` writes its volume data.
2. Exports as `ws.members.viewer` through the in-process API (`testApp` of
   `packages/server/src/testing.ts`, as `packages/server/test/csv/csv.test.ts` does): one warm-up of
   each variant, then five timed exports of each, alternating (without the copy, with the copy); the
   warm-up and the alternation are the same for both variants. "With the copy" sets the stand-in
   (`reportingStandInEnv` of `@erp/db/testing`, one application name for the run) for that call only,
   and each such export must prove it ran on the copy: afterwards `pg_stat_activity` has a backend
   with the stand-in's application name whose `state_change` is after the export began (and no such
   backend changed during a "without" export); else it is not measured. Every export must answer `rows: 50000`, `truncated: false`, and both
   variants the same `csv`; otherwise it is not measured (exit 1, no row). `endReportingPools()` at
   the end.
3. Prints one line `KR2_RESULT {json}` (medians and p95 in ms, the ratio) and appends to
   `docs/KPI_LOG.md`:
   `| <date> | <step tag> | KR2 | main p50 <a> ms; reporting p50 <b> ms; <+/-n> % | recorded; target at most 20 % slower: met|over 20 % |`
   with the step tag of `stepTag` (`KR2_STEP`, else the current step of `autobuild/state.json`).
4. Purges the tenant (`purgeTenant`) at the end, also after a failure.

A fair measurement over 20 % is a result, not a defect of the harness: report `STATUS: BLOCKED` with
the numbers; never retry it until it passes, never tune the harness or the export for it.

## What main already has: reuse it (a duplicate of existing code is a MUST finding for the reviewer)

- `tools/perf/writes.ts`: `writesEnv` and its use of `.env.test`, `readingOf` (percentiles through
  `percentiles` of `tools/rehearse/load.mjs`), `stepTag` and `logRow` of `tools/kpi/k3.mjs`, `isMain` of `tools/kpi/lib.mjs`,
  the exit and error form. Import them; export what you need from `writes.ts` (for example its
  `useTestDatabases`) instead of copying it.
- `tools/perf/seed.ts` and `tools/perf/model.ts`: the set-based insert and the layout's table;
  import what fits, never a second generator.
- `crmWorkspace`, `grantFeatures`, `testRecordTable`, `testApp`, `purgeTenant`: the workspace, the
  feature, the table and the in-process API.
- Rule 14 of `autobuild/RULES.md` (use existing code) applies to the timing and statistics: the
  repository's own `readingOf` and `percentiles` are the existing code; add no package.

Append at the end of `docs/DECISIONS.md`:
`TS9AS06: reuse existing tools/perf/writes.ts harness (writesEnv, readingOf, stepTag, logRow) and the seed SQL of tools/perf/seed.ts instead of port`.

## Read

- `autobuild/SPEC.md` Q32.9 and the KPI table; `docs/design/part-32.md` section 9 (KR2)
- `tools/perf/writes.ts` (whole), `tools/perf/test/writes.test.ts` lines 1-40, `tools/perf/seed.ts`
  lines 1-60 and 140-175, `tools/perf/model.ts` lines 1-60
- `packages/server/test/csv/csv.test.ts` lines 1-120, `packages/server/test/procedures/support.ts`
  (`crmWorkspace`), `packages/server/test/print/support.ts` (`grantFeatures`)
- `docs/KPI_LOG.md` the last 10 lines (row format)

## Review

Opus at high: reuse of the existing harness (a duplicate is a MUST finding), that warm-up and
alternation are equal for both variants, and that every "with the copy" export proved it ran there.

## Owns

- `tools/perf/csv.ts` (new), `tools/perf/test/csv.test.ts` (new: the row text, the ratio, the
  "not measured" rules), `tools/perf/writes.ts` (exports only), `package.json` (script `perf:csv`),
  `docs/KPI_LOG.md` (the rows the command appends), `docs/DECISIONS.md` (lines at its end)

## Do not change

`packages/**` (the export is TS9AS03's; report a defect instead), frozen files, `tools/kpi`,
`tools/accept`, `vitest.config.ts`, `e2e`. Never weaken a test; never raise a limit.

## Done when

- `pnpm verify` exits 0 within 1000 s (if near the limit, first
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`).
- `pnpm perf:csv` exits 0 and prints `KR2_RESULT`; the copy is at most 20 % slower.
- `docs/KPI_LOG.md` has the new KR2 row (`node tools/checks/kpi-log.mjs KR2`).
- `pnpm test tools/perf/test/csv.test.ts` passes.
- No test tenant of the run is left active (the command purges it).

## Out of scope

A target on the hosted database (owner, `docs/HUMAN_TODO.md`, TS9AS09); changes to the export
itself; the acceptance reading (TS9AS08 runs `pnpm perf:csv` again).
