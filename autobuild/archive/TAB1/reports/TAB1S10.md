STATUS: DONE

# TAB1S10: KTB 1 and KTB 2

Attempt 2. Attempt 1 failed because it had edited one protected file: it exported three private helpers of `packages/experiments/test/split-check.ts`, which the harness imported. The gate put the file back. The harness now has its own small chi-square, and `git status --short packages apps autobuild/steps docs/contracts` is empty.

KTB1: 0 of 1,000,000 units of 200 tests changed, 0 of 10,000 asked through the database; 3 of 1,000 splits fail at 0.001 (at least 5,002 units each); target met, seed 1903002088
KTB2: 0 lost, 0 doubled, 0 with two versions in 1,000 histories; 39,704 acknowledged units compared, a kill inside a call in 298 histories; target met, seed 1903002088
Faults: `overwrite` found (14 of 200 histories broken), `early-ack` found (194 of 200 broken), both exit 0 and record no reading; a third one by hand (rows deleted during a run) found, exit 1
Timeouts: check:selftest 60 -> 70 s (44.5 s now, 45.4 s in attempt 1), kpi:k1 240 -> 360 s (226.8 s, 237.8 s), kpi:k1:selftest 300 -> 1810 s (1,007.2 s, 1,201.5 s); sums 12,595 of 12,600 s and 16,180 of 16,200 s
Verify: exit 0 in 1611 s

## Done when

1. `node tools/kpi/experiments.mjs --only KTB1,KTB2 --gate`: exit 0 in 155.2 s on the final code (170.4 s in the run before). `node tools/checks/kpi-log.mjs KTB1` and `KTB2`: "row for KTB1", "row for KTB2". Of the 1,000,000 units, 360,791 would get another version if drawn anew, so an engine that forgot the stage would be seen.
   - Clean-up, looked up in `pg_database` and with `pgrep` each time: after a normal run, SIGINT (exit 1), SIGTERM (exit 1) and a broken run (cut off with `KTB_DEADLINE_S=12`, exit 1, both readings `null`) there is no `erp_experiments_kpi` and no child process. SIGKILL leaves the database but no child, and the next run dropped it.
   - The signal, SIGKILL and deadline runs came before the last code change, which only shortened the text of the deadline error (it named the time left as if it were the deadline). The reading, both faults and the deleted rows ran on the final code.
2. `pnpm test tools/kpi/test/experiments.test.ts tools/accept`: 2 files, 78 tests passed.
3. `pnpm accept:run --only kpi:k1,check:selftest,kpi:k1:selftest --strict`: exit 0, 1,279 s in all.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full `pnpm verify`: exit 0, 1,625 test files, 63,133 tests.

The third fault: 20 rows of the platform's units were deleted while a KTB 2 run was going. It ended with exit 1 and value 6 (1 lost, 1 doubled, 4 with two versions, in 4 histories). Not every deleted row shows: one of a history that is over is no longer read, and one that is asked again and gets the same version and stage looks as before. A first try deleted no row and proved nothing. The rows these bad runs wrote to `docs/KPI_LOG.md` and `autobuild/kpi.json` were taken out again.

Rule 14: searched the repository and the installed packages only. `simple-statistics` (installed) has a chi-square test, but its table ends at 0.005 and it takes other inputs, so it does not fit; the brief names the three critical values. The seeded generator is the repository's own (`packages/ads-signals/test/random.ts`). Nothing copied from outside.

Settled details:
- The value of both KPIs is the number of units that broke.
- Only the platform's home has visitors who become persons; `noteTenantUnits` knows no second name of a unit. A person is asked for only after an answer for the visitor.
- The store always gives a test an id of `newId()`, so the numbered tests of KTB 1 are rows written directly.
- A person or unit with a row that no longer counts is lost; a person with another version than the visitor is changed.
- A kill that came between two calls proves nothing and is repeated: 389 kills gave 298 histories with one inside a call. "Inside" is from the line printed just before the engine is called to the end of the call.
- A run with a fault has 200 histories. `KTB_DEADLINE_S` can shorten the deadline, never lengthen it.
- `KTB_SEED` repeats the random choices, not the ids of `newId()` nor the timing of the processes.

Deviations:
- More than three timeouts changed. `kpi:k1:selftest` runs the whole isolation suite several times and now takes 1,007 to 1,202 s; the 53.9 s in the brief date from 343 cases, and it has 2,562. It needs 1,510 s more, and lowering `kpi:rollout` gives 130 s. By "Room in the acceptance time budget" of `autobuild/CHAIN.md`, attempt 1 ran the other suites it lowered and set each to at least 1.5 times its measured time; the list with every time is in `docs/DECISIONS.md`. I did not run those again. No cap, `minPassed` or suite changed.
- `splitFails` and `randomParts` in `tools/kpi/experiments-child.ts` repeat private functions of `packages/experiments/test/split-check.ts`, because `packages/**` is protected here. `splitCheck` itself cannot be used: it draws with random ids, not with `newId()` as the brief asks.

Skipped: none.

For later steps:
- The gate gives the acceptance command 1,500 s. It took 1,279 s now, but the times of attempt 1 add up to 1,485 s. A run on a slower moment can be cut off there without a fault in the code.
- The acceptance list has 5 s (core) and 20 s (with extras) left under its caps.
- A step that may change `packages/experiments/test/split-check.ts` can export `chiSquare`, `CRITICAL` and `sharesOf` and drop the copy in the harness.
- TAB1S12: add KTB3 and KTB4 as entries of `KPIS` in `tools/kpi/experiments.mjs` (`target`, `parts`, `measure`). Without `--only` every entry runs, and all of them share the one deadline of 1,000 s. An unknown id exits 2.
- Broken histories are written to `.tmp/kpi-experiments/history-<n>.json`, the first five of a run.
