STATUS: DONE

Attempt 1 built the measurement and passed every check but the last: its report had no line `Settled details:`. In attempt 2 no code changed. I read the whole change, ran every gate command again on the same tree, and wrote this report new, because the first one was no longer in the tree. All output below is from attempt 2.

## Done when

1. `node tools/kpi/experiments.mjs --only KTB2 --part results --gate`: exit 0 in 480 s (limit 12 minutes), seed 1715054629. `docs/KPI_LOG.md` has the row (`node tools/checks/kpi-log.mjs KTB2-results`: `kpi-log ok`) and `autobuild/kpi.json` the entry. Both faults are found, see `Faults:`.
2. `node tools/kpi/experiments.mjs --only KTB10 --histories 40`: exit 0 in 17 s, nothing recorded.
3. `pnpm test tools/kpi/test/experiments.test.ts tools/kpi/test/revenue.test.ts packages/server-admin/test/experiments packages/server/test/experiments` (the gate's command, which holds the two files of the brief): 34 files, 905 tests passed. After all runs `psql` lists no `erp_experiments_kpi` and no `erp_revenue_kpi`, and no child process is left.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The typecheck was answered from its cache, and it does not cover `tools/` (TAB2-common.md), so the types of the changed files were not checked by a compiler. No full `pnpm verify`, as the brief says.
5. `tab2-checks.mjs tree TAB1S09 TAB1S10 TAB7` and `tab2-checks.mjs kept-out`: exit 0.

KTB2-results: 0, target met: 0 counted twice, 0 lost, 0 otherwise wrong in 1,000 histories. 256,001 results of 108,303 units compared; 25,728 never came, 38,729 came after they were asked for in vain. 67,850 slices ended, 59,358 of them overlapped with one of the other process (1,000 needed), 860 were refused by the kind. 382 kills; 300 histories had one inside a slice (200 needed): 83 while it read, 34 while it asked the kind, 183 while it wrote. 68 results were stored by slices whose end nobody heard. Two earlier full runs with other seeds (931186421 and 401715808) also read 0; the log has all three rows.

KTB10: 0 of 40 histories (seeds 1 to 40) differ, 2,810 rows and 149 values compared. This shows the wiring only; the full reading is that of TAB2S10b.

Faults: both found, exit 0 each.
- `two-transactions`: 293 counted twice, 15 otherwise wrong, 4 of 5 histories broken, 20 s.
- `no-comparison`: 510 counted twice, 21 otherwise wrong, 4 of 4 histories broken, 19 s.
- Both break as soon as two slices overlap, so each run stopped after 3 kills. They prove that the comparison finds results counted twice. They do not prove that a fault only a kill can cause would be found.
- The two faults of TAB1 are still found (`--only KTB2 --fault overwrite` and `--fault early-ack`, exit 0 each). I ran them because the shared code for kills, the pool of children and the result of a fault changed shape. TAB1's full KTB1 and KTB2 readings were not run again.

Repaired: none. The measurement found no fault in the engine, and no file under `packages/` was changed.

KTB7: TAB3 is not in the tree (`packages/server-admin/src/experiments/watch.ts` does not exist). So there is no KTB8 either.

Rule 14: nothing generic, so nothing was searched. Used from this repository: the harness of TAB1 (children, pool, deadline, database), `measureKtb10` and `TARGET` of `tools/kpi/revenue.mjs`, `brokenReading` and `exitCodeOf` of `limits.mjs`, `record` of `lib.mjs`, `logRow` of `k3.mjs`, `seeded` of `packages/ads-signals/test/random.ts`, `measuredKinds` and the planting helpers of the experiment tests.

Settled details:
- Without `--only` the command measures KTB1, KTB2 and KTB10, not the part `results`. That part is a reading of its own and takes about eight minutes.
- KTB10 keeps its own seeds, database and deadline, and its time is not taken from the others.
- "After a refusal" is planted in two ways: in half of the histories the kind throws for one goal during a whole round and answers in a later one; and a third of the late results are answered with a value that is refused before the right one comes.
- Half of the kills come at a random moment of a whole slice, half at a random moment of its write. Otherwise about three in four land before the write, where nothing can be half done. A reading also needs 100 kills inside a write, beside the 200 inside a slice.
- A kill that lands between two slices does not count, and the next slice of that side gets another one.
- An overlap is two slices of different processes in the same round and for the same goal, with a common unit, both running at the same time.
- A reading also needs 200,000 results, 1,000 late, 1,000 missing and 100 refusals, or the run is broken.
- The parent reads the tables itself and counts with its own code. It also compares what the report says about units and missing results.
- A round ends after at most 300 slices of a side, so an engine that never finishes is found by its figures.
- With a fault the run stops at the first broken history, also before 40 kills. The 40 count only when no history broke: with fewer, the run says nothing.
- `--histories` goes only with `--only KTB10`. A line break or `|` in the reason of a broken reading no longer splits its row in the log.

For later steps:
- The id is `KTB2-results`. Parts with a reading of their own stand in `PART_KPIS` of `tools/kpi/experiments.mjs`, with their target, faults and step; the KPIs stand in `KPIS`. A name must also be in `parts` of its KPI.
- TAB2S11: `tools/kpi/experiments.mjs` has no KTB4 yet, neither the part `ask` nor the place where `tick` is refused, and `docs/acceptance/experiments.json` does not exist. The brief expects both from TAB1.
- TAB2S12: without `KTB_STEP` the rows are written as `TAB2S10c` and `TAB2S10b`. Set `KTB_STEP=TAB2S12` to have them under that step.
- `KTB_SEED` repeats the choices of a run, not its ids or the moments of the processes. A broken history is written to `.tmp/kpi-experiments/history-<n>.json`.
- For the review: the third fault (a goal read twice) was not planted here. One that shows only after a kill would test what `Faults:` leaves open.

Deviations:
- The 100 kills inside a write are more than the brief asks.
- Four lines in `docs/DECISIONS.md`, as the rules ask.

Skipped: none.
