No changes needed.

The code is as the builder left it, so the recorded reading and its `Verify:` line still hold. No frozen contract file was changed by the step.

## What was checked

- **Units are really due and settled.** The units are seeded as seen 14 days before the first tick, spread over 10 days, so about 347 fall due every 30 seconds. The harness counts settled units and the totals in the tables before and after, and refuses a reading when they differ from what the ticks say (21,013 each, 0 left due). For the tenants it compares with the units that were due before the round (100,000).
- **All ticks are in the numbers.** Each of the 60 ticks goes through `runFleetTick` with the staff worker's budget and the unchanged `PLATFORM_TICK_STEPS`; each is timed and kept, and a tick that reports an error or does not run breaks the measurement. The value is the largest of all.
- **The tenants' runs are the real job.** Two processes call `registerServerJobs` and `startWorker` with the options of `apps/worker/src/main.ts`, restricted to this one schedule. Times come from the rows of the queue. A failed or repeated run breaks the measurement. The start of the round (`next_run_at` less the interval) is the time `claimSchedules` claimed it.
- **The record.** Size and counts have the agreed fields; figures are rounded up; a smaller set is not recorded; the deadline and too little disk give `null` with a reason.
- **The causes in the report** agree with the code: `walkTenants` asks `tenant_runtime` once per tenant, and `FIGURES` counts all units of a test. `platform.experiment_units` is made in migration 4300, which this track's migrations may not name, so reporting the missing index instead of adding it is right.
- **Tests.** The new cases can fail: each target met and just missed, too few of each count, units not settled or counted twice, the record file, the deadline. The replaced case only said that the part did not exist yet.
- **Rules 7, 14 and 16 and security:** nothing copied, no secret, no screen, no duplicate; the harness works on its own database only.

## Noted, not changed

- The value is capped by the tick's budget (18 s of 20 s). The report says so: read ticks 1 to 3 together (41.6 s) for the size of the work.
- With one tenant in ten having due units, as the brief asks, the tenants' p95 is about the middle of the runs that settle units. The longest run (390 ms) is also under the target.
- If one worker process died while idle in the round, `workers` would still say 2. That could only make the round look longer, not shorter.

## Commands run

- `KTB_STEP=TAB2S11 node tools/kpi/experiments.mjs --only KTB4 --part tick --units 200000 --gate`: ran to its end in 135 s, exit 1 as a smaller set must. 436 units settled and in the totals, 0 left due, 6 passes of verdicts, 5,000 runs for 5,000 tenants, tenant p95 199 ms, round 1.05 min, longest tick 18 s (`mend-index` 11 s of it). Nothing was recorded, `erp_experiments_kpi` was dropped, no child process was left.
- `node autobuild/steps/tab2-checks.mjs reading TAB2S11 KTB4-tick`: exit 0, target missed.
- `pnpm test tools/kpi/test/experiments.test.ts`: 149 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify` (`TAB2-common.md` leaves it out for reviewers) and the measurement at full size, as no code changed.
