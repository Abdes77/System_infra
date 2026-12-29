STATUS: DONE

`pnpm kpi:totals` is built and tested (`tools/kpi/totals.mjs` judges and writes, `tools/kpi/totals-run.ts` measures and holds the
worker), and `test:rollups` is in the acceptance list. No reading on the volume data was taken; that is TS9BS15.

## Done when

1. `pnpm test tools/kpi/test tools/accept`: `Test Files  26 passed (26)`, `Tests  392 passed (392)`, 36 s. 24 of them are the new
   `tools/kpi/test/totals.test.ts`.
2. `TS9B_STEP=TS9BS14 pnpm kpi:totals --exactness --gate`: exit 0,
   `TS9B-KT2: 0 differences in 5,243 comparisons answered from stored totals (1,297 more answered live); target met`.
   `node autobuild/steps/ts9b-checks.mjs readings TS9BS14 TS9B-KT2`: `ok`. The reading was taken before the last two edits of
   `totals-run.ts`; the exactness part does not use that file.
3. `pnpm accept:run --only test:rollups,S093:check,...,S099:check --strict`: exit 0, all eight `pass`, with the final limits.
   `node autobuild/steps/ts9b-checks.mjs room`: `core 12400 of 12600 s, all 16200 of 16200 s`, `ok`.
4. The lines of this report are below.

Verify: exit 0

That was the third full run (1,502 s, 58,931 tests passed, 48 skipped). The first two were red:
- Run 1: `system-importers.test.ts`, caused by this step: the harness imported `systemPolicy`. It now saves as a person with a
  compiled policy. Also `totals-sync.test.ts` "sync-overlap" (known: TS9B-11-1, TS9B-13-4; now TS9B-14-1 with a likely cause).
- Run 2: `totals-sync.test.ts` "sync-end-to-end": the change-feed horizon of the shared test database was held back (TS9B-14-2).
  My new test ran beside it and vacuumed and analysed shared tables, which may have caused it; it no longer does that.
- `totals-sync.test.ts` passes alone (11 of 11): run after the first red run and once more at the end.

Room:

| suite | old limit | new limit | first run | run with the final limits | limit / slowest |
| --- | --- | --- | --- | --- | --- |
| `test:rollups` | new | 245 s | 95.0 s | 88.1 s | 2.58 (2.29 against the 107 s of TS9BS07's review) |
| `S093:check` | 200 s | 165 s | 73.8 s | 76.3 s | 2.16 |
| `S094:check` | 200 s | 165 s | 73.4 s | 76.7 s | 2.15 |
| `S095:check` | 200 s | 165 s | 72.8 s | 81.6 s | 2.02 |
| `S096:check` | 200 s | 165 s | 80.7 s | 86.4 s | 1.91 |
| `S097:check` | 200 s | 165 s | 75.1 s | 79.2 s | 2.08 |
| `S098:check` | 200 s | 165 s | 75.1 s | 81.5 s | 2.02 |
| `S099:check` | 200 s | 165 s | 73.8 s | 97.8 s | 1.69 |

`kpi:billing`, `kpi:jobs` and `rehearse:split` were not needed and are unchanged. No total was raised, no `minPassed` touched.

## Rehearsal of the whole command (not readings)

`TS9BS15` may not change the tool, so I ran it for real on a throw-away `erp_perf` with 500,000 records (a temporary copy of the seed
with smaller sizes, removed again). Every KPI was refused, as it should be: `not measured: build.A held 500,000 of 2,000,000
records`. The database was dropped, and the rehearsal's entries and rows were taken out of `autobuild/kpi.json` and `docs/KPI_LOG.md`.
Two edits came after it and ran only in the small test: saves by a person's policy instead of the system policy, and no vacuum
beside a scratch queue. What the parts gave at a quarter of the size, for planning only:
- Builds: A 76 s, B 107 s (it waited up to a minute for the schedule: job at work 57 %), C 92 s; all three at once 246 s.
- Answers: p95 14 to 31 ms.
- Lag: p95 15.0 s, 9.0 s (while A was rebuilt), 14.5 s after the burst, 17.0 s for the 10,000 saves of the burst (29.5 s long).
- Daily check: 9.6 s, longest slice of rollup D 0.72 s.
- The first try, with 200,000 records, ended `rollup A ended disabled (no_saving)`: right for so few records per hour.
- Stops: `kill -9` of the tool ended harness and worker within 12 s and left `not measured: started ...` with the finished stage kept;
  the next call went on from there. SIGTERM wrote `not measured: ... stopped by SIGTERM`. A second start beside a running one is refused.
- A run of all parts takes about 20 minutes plus the builds; the lag alone 12.

For TS9BS15:
- `--check` prints `finding:` with the rollup when a slice takes over 4 s, fails (with its code) or a rollup is found wrong; never "ok".
  Seen only in the unit test: at 500,000 records no slice was slow.
- A complete run ends with the clean-up and deletes the stage file, so afterwards only the entries and rows are left. To measure
  unchanged code again, use `--clean` first.
- Not measured, because the brief's parts have no place for it: what a new measured field on every publish costs (TS9BS09, line 40).

Reused:
- `record`, `isMain` (`tools/kpi/lib.mjs`); `logRow`, `stepTag`, `recordNotMeasured` (`k3.mjs`); `p95` (`jobs.mjs`); `k3-ready.mjs`
- `notMeasuredReason` (`tools/perf/k3-run.ts`); `readMarker`, `indexReadiness`, `schemaOf`, `usePerfEnv`, `warmDataSet` (`tools/perf/model.ts`)
- `insertRollup`, `rebuildRollups`, `lockTotals`, `storedRollups`, `defHash`; `registerTotalsSyncJob` with `onRun`, `checkTotals`;
  `startWorker`, `stopOnSignal`, `openQueue`, `jobEvent`; `buildAccessPolicy`; `grantTenantFeature`, `withConn`, `scratchQueue`
- in the test `putRecords`, `record` of the rollup tests
- No search for outside packages (rule 14): nothing here is generic beyond the percentile, which existed.

Deviations:
- **Burst:** the lags of the 10,000 saves of the burst count as a sample of their own beside the 100 after it; the reading is the worst.
- **Stages:** they also carry the step, and the hash also covers `totals-check.ts`.
- **Entries without a reading** begin `not measured: <reason>` and end with step and time, instead of beginning with the step:
  `ts9b-checks.mjs readings` refuses the other form.
- **Exit code:** 1 also without `--gate` when something asked for has no reading, as `kpi:k3` does.
- **`--check`:** a comparison that failed is not waited for a second time (the queue retries after a minute up to an hour).
- **Lag question:** each save is timed against one question (sum by status), whose rollup stays live in all three parts.
- **Small run:** it uses a scratch queue and starts the loop itself, because the table of schedules is shared by all tests. The
  schedule and the vacuum were exercised in the rehearsal, not by a test.
- `autobuild/FINDINGS.md` got two lines (TS9B-14-1, TS9B-14-2), as the common file asks.

Skipped: none.
