# Review of TS9AS06: the cost of a 50,000-row CSV export on the copy (`pnpm perf:csv`, KR2)

## Problems found and changes made

1. **The copy proof accepted an export that fell back to the database itself (medium, correctness).**
   The reporting handle checks the copy's state on the copy itself (`checkCopy` in
   `packages/db/src/reporting.ts`) before it routes the reads. If that check finds the copy unusable
   (`lag` or `error`), or a read on the copy loses its connection and runs again on the database
   itself, the reads go to the database itself. The state check alone still changes the state of a
   stand-in backend after the export began. So `copyProof` would have counted such an export as
   "ran on the copy", and the wrong variant would have been timed.
   Fix in `tools/perf/csv.ts`: while each export runs, `console.warn` is wrapped and then restored,
   so the run sees any `reporting.fallback` line. `copyProof(copy, changedAt, began, fellBack)` now
   rejects an export with the copy that fell back. That export is not measured. This catches every
   fallback, even though the log line is limited to one per 10 s: the first fallback of a process
   is always logged, and the run stops on it.
   Test: `tools/perf/test/csv.test.ts`, "does not take a fallback to the database itself as a run on the copy".

2. **The verdict compared the rounded percent with the 20 % limit (low, correctness).**
   `kr2Row` and the exit code used `Math.round` of the ratio, so a copy 20.4 % slower was written
   as `met` and the command exited 0. That loosened the "at most 20 % slower (median against
   median)" target. The new `overLimit(main, reporting)` compares the exact medians. The row still
   shows the whole percent, as the brief's format asks.
   Test: "judges the exact medians, not the rounded percent".

3. **The stand-in's application name could repeat across runs (low).**
   `newId().slice(0, 8)` is the top 32 bits of the UUIDv7 time, so the value stays the same for
   about 65 s. Two runs in that window on one cluster would share the name, and each run's
   `pg_stat_activity` proof would see the other run's backends. The name now uses the random end
   of the id (`replaceAll('-', '').slice(-12)`).

## Checked and found right

- Reuse: `useTestDatabases` is exported from `writes.ts`, not copied. `readingOf`, `stepTag` and
  `logRow`, and `isMain` and `repoRoot`, are imported. No package was added.
- The seed SQL of `seed.ts` (`entrySql` and `stateRowsSql`) is tied to the perf schema and does not
  fit the CRM `DEAL` type. The single INSERT ... SELECT, run as the migrator with the tenant set,
  is not a second generator.
- The fixture code (`crmWorkspace`, `grantFeatures`, `recordTablesOf`, `testApp`, `purgeTenant`)
  is reused.
- No duplicate implementation was found.
- Both variants get the same warm-up: one each, in the order without the copy, then with it.
  The five timed rounds alternate in the same order. The proof query runs outside the timing.
- Every export must have `rows: 50000` and `truncated: false`, and must produce the same CSV as
  the first warm-up export. A "without" export must not change any stand-in backend.
  `endReportingPools` and `purgeTenant` run in `finally`.
- Only the test databases are used (`useTestDatabases`). `LOCAL_SUPERUSER` is the test-only local
  credential, used to read `pg_stat_activity`.
- Nothing is copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file
  changed. No file under `packages/**` changed.

## Commands run after the fixes

- `pnpm test tools/perf/test/csv.test.ts`: 10 tests passed.
- `pnpm perf:csv`: exit 0,
  `KR2_RESULT {"rows":50000,"main":{"p50":9146.3,"p95":10677.6},"reporting":{"p50":8815.4,"p95":9331.2},"percent":-4}`.
  It appended a third KR2 row to `docs/KPI_LOG.md`. The builder's two runs had appended the other
  two, and every row is a real reading.
- `node tools/checks/kpi-log.mjs KR2`: `kpi-log ok: row for KR2`.
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `pnpm verify`: exit 0,
  `verify: ok in 865.3 s`.
