STATUS: DONE

The ticks were measured at the full size. The target is missed: the longest platform tick takes 18.0 s, not 2 s. The tenants' two targets are met with room.

## Done when

1. `KTB_STEP=TAB2S11 node tools/kpi/experiments.mjs --only KTB4 --part tick --gate` ran to its end in 319.5 s on the final code. It exits 1 because the target is missed; nothing broke.
2. `node autobuild/steps/tab2-checks.mjs reading TAB2S11 KTB4-tick`: `tab2-checks: KTB4-tick 18039.65, target missed (TAB2S11, 2026-12-24T03:43:39.245Z)`.
3. `pnpm test tools/kpi/test/experiments.test.ts`: 149 passed. The new cases cover each target exactly met and just missed, too few ticks and passes, a set that is too small, units that were not really settled, the deadline and the record file. `psql` lists no `erp_experiments_kpi` after the runs.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. After them only a comment in `experiments.mjs` was re-wrapped; the full run below saw the final code.
5. Full verify: 1,651 files and 64,511 tests passed, 26 files and 48 tests skipped (the suite's own skips). It was the second run; see `Flaky:`.

Verify: exit 0 in 1436 s

KTB4-tick: 18039.65 ms for the longest of 60 platform ticks, target missed (at most 2,000 ms). Tenant tick p95 200.13 ms (at most 1,000), hourly round 1.07 min with two workers (at most 15).

Exit code: 1, from `--gate`, because the target is missed.

Seed: 5,000 tenants, 10,000 tenant tests, 200 open platform tests and 10,000,000 platform units, counted in the database after the seed. The platform units are 3.05 GB with indexes, written in 102 s. The tenants' tests have 1,400,000 more units, 100,000 of them due. `seed 1339787137` in the log row repeats nothing here: this part draws its random values in the database.

Disk: 51.6 GB free after the seed, 56 GB after the drop; 15 GB are needed to begin.

## What the reading says

- **Units:** 21,013 fell due in the 60 ticks. Before the ticks none was settled and the totals were empty; afterwards 21,013 were settled, the totals held 21,013 and none was left due. The harness refuses a reading when these numbers differ.
- **Tenants:** 5,000 runs for 5,000 tenants, none failed or tried again. p50 78 ms, longest 390 ms. All 100,000 due units were settled and all 10,000 tests have a verdict.
- **Verdicts:** 6 passes; all 200 platform tests have one.
- **Real kind on top:** `measureRevenue` took 37 ms for 500 persons, measured once, among 15,000 entries in one currency. The stand-in's answers cost nothing.

Platform ticks, none left out:

| Ticks | Time | What takes it |
| --- | --- | --- |
| 1 | 18.0 s, stopped by its budget | `closing` 3.3 s, first verdicts 14.2 s (145 tests) |
| 2 | 18.0 s, stopped by its budget | the other verdicts 5.7 s, `upkeep` 3.3 s, `mend-index` 8.7 s |
| 3 | 5.6 s | the rest of `mend-index` |
| 11, 21, 31, 41, 51 | 9.7 to 11.6 s | `closing` 3.0 to 3.7 s, verdicts 6.4 to 7.8 s |
| the other 52 | 0.28 to 0.76 s | due units |

The budget of 20 s stops a tick at 18 s, so the value is a ceiling. Ticks 1 to 3 together took 41.6 s. Ticks 1 and 2 are heavier than usual: they hold the walks of a whole day and the first verdict of all tests at once, with 1,600 split counts. The target is missed without them too, at every fifth minute.

## Causes, not repaired

Cause 1 was found with `explain (analyze, buffers)` on the nearly full set. Causes 2 and 3 come from the time of each step and the code of the walk.

1. **Verdicts, about 35 ms per test.** The count of a test's units (`FIGURES` in `packages/server-admin/src/experiments/report.ts`) reads all 50,000 rows through the primary key: 50,655 pages, 43 ms. In a separate copy of the table with 2 million rows, the index `(test_id, stage, goals_done) include (seen_at, due_at) where counted` brought the same count from 110 to 149 ms down to 4 to 7 ms and 362 pages; it adds about 19 % to that table. The table is TAB1's (4300), and this track's migrations may not name it, so no migration was written. What the index costs when units are written was not measured.
2. **`closing`, 3.0 to 3.7 s every five minutes.** `walkTenants` in `walk.ts` (TAB1) asks `tenant_runtime` for one tenant after the other, 5,000 times, though none has lost the feature. `upkeep` does the same once a day.
3. **`mend-index`, 13.9 s once a day.** It reads each tenant's tests one tenant at a time (TAB1). Its budget spreads it over ticks.

The first two are both needed: with only one repaired, the ticks at every fifth minute stay above 2 s. `packages/server/src/experiments/open.ts` is not a cause; the ticks do not use it.

## All runs of the measurement

| Run | Longest tick | Tenant p95 | Round | Why |
| --- | --- | --- | --- | --- |
| 200,000 units | 18.0 s | 166 ms | 0.9 min | to try the harness |
| 9,999,800 units | 18.05 s | 220 ms | 1.15 min | to run `explain` on the set; it slowed the tenants' round a little |
| 200,000 units, `KTB_DEADLINE_S=40` | none | none | none | to see the deadline: `measurement broke: stopped at the deadline`, exit 1, database dropped, no child left |
| 10,000,000 units | 18.04 s | 200 ms | 1.07 min | the reading, the only run at full size |

The first three were printed as `Not measured at full size:` and not recorded. After the second run the harness changed in one figure: the number of workers now comes from the table `jobs.workers`. `--part ask --units 200000` still runs, because both parts share the seed.

Flaky: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", timed out after 120 s in the first full run (exit 1 after 1473 s, its only failure). Alone it passed, 40 of 40 in 21 s, and it passed in the second full run. TAB2S08 reported the same timeout. I did not change it or look for the cause.

Rule 14: nothing generic, so nothing was searched. Used from this repository: TAB1's harness, `runFleetTick`, `experimentsPart`, `startWorker`, `registerServerJobs`, the measured stand-in kinds and `measureRevenue`.

Settled details:
- The fleet tick runs as in the staff worker (`runFleetTick`, 20 s of budget), with the part `experiments` alone and all its steps, on cursors that do not exist yet.
- The units fall due over 10 days from the first tick on, so a day brings a million. The tests have run for 15 days.
- "A tenth of them with due units" is every tenth tenant, with 100 due and 400 waiting units in both tests. The other tests have 100 waiting units.
- The round is the real hourly schedule. Both processes start as `pnpm worker` does, but know only this one schedule. The times come from the rows of the queue: a run from its fetch to its end, the round from the claim of the schedule to the end of the last run.
- A run of the job that failed or was tried again breaks the measurement, because the time of its first try is gone.
- With `--units` only the least number of due units shrinks.
- Three lines in `docs/DECISIONS.md`.

For later steps:
- TAB2S12: `KTB4-tick` is a miss. It must be measured again when code outside tests changes, and with the target as it is it stays a miss until causes 1 and 2 are repaired. The run takes about 5.5 minutes.
- TAB1, or whoever owns 4300 and `walk.ts`: causes 1 and 2 above.
- `KTB4-tick` stands in `PART_KPIS`. The `later` list of `KPIS` is gone, because `tick` was its only entry.

Deviations:
- The case "says whose the part `tick` is, and exits 1 for it" was replaced by one that both parts are taken, because the part exists now.
- `loadMeasuring` in `experiments-child.ts` was split, so that KTB2 `results` and the ticks define the stand-in kinds with one function. `--only KTB2 --part results --fault no-comparison` still finds its fault; the full reading of KTB2 `results` was not run again.

Skipped: none.
