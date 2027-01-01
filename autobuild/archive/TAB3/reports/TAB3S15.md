STATUS: DONE

TAB3S15, Acceptance. Measured on the code of commit 665914f4e7 (with `main` ac70546eec merged; `same-as-reviewed whole` passes). No file of packages, apps, tools or e2e was changed. Changed by command: docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/experiments.json, docs/acceptance/suites.json. `findings --report --write` left docs/BUILD_REPORT.md as it was.

Verify: exit 0 in 5588 s

## Readings

KTB1: 0 of 1,000,000 units of 200 tests changed, 0 of 10,000 asked through the database; 1 of 1,000 splits fail at 0.001; seed 1880739248, target met
KTB2: 0 lost, 0 doubled, 0 with two versions in 1,000 histories (0 broken), 405 kills; seed 1880739248, target met
KTB2-results: 0 twice, 0 lost, 0 wrong in 1,000 histories, 399 kills (one inside a slice in 300), seed 974284351, 545.4 s, target met
KTB3: 0.9999 (list 0.9984, home page 0.9999; 208 statements in both states, 0 added; 0 imports outside the list, a planted one found), seed 1817895509, target met
KTB4: 9.39 ms (ask: kept list p95 2.75 ms, fresh list p95 9.38 ms; 10,000,000 units), target 10 ms, seed 1644552588, target met. A tenant's tests p95 17.62 ms (13.14 ms at TAB1's reading on `main`); the verdict of the record is on the ask.
KTB4-tick: 1864.52 ms (longest of 60 platform ticks, target 2,000; p95 1,815.86 ms; tenant tick p95 336.42 ms; round 2.37 min with 2 workers), seed 353029724, target met. 135 ms of margin; all 60 ticks were stopped by their budget, 0 units left due.
KTB6: 0 of 100,000 broken, target met
KTB7: 0 broken in 1,000 histories of 41,666 steps, 297 kills inside a call, seed 1801409159; Figures: totals handed in in 707, units the engine measured in 132, a given verdict in 70; 29,219 answers and 6,334 moves judged, 714 of them made for the figures; target met. `--fault all` (seed 1858574462): 12 of 12 planted faults found.
KTB8: 0.968 of a target (9.68 s for an answer without `fresh`, 0.01 s with it; worse figure to the undo 52.09 s on the platform, 2.17 s within a tenant's run, for which it may wait up to an hour); Figures: 30 by stored totals, 10 by units the engine measured, 6 beside a figure that is never answered, 3 over a tick that failed; 208 of 208 undos left in use what they must, 50 refused because somebody had changed the thing; target met
KTB9: 0 challengers too late, 1,400 asks a second, 0 tests beside a switch stopped, slowest answer without the database 170 ms; target met
K1: 0 leaks (4,986 cases, 0 failed; tenant tables 165 of 165, procedures 360 of 360, jobs 83 of 83), target met
K2: 100% (26,275 of 26,275 cases), target met
K4: 0 failed of 6,127 requests (60/s over 117 s), 1,838 job events, 0 lost, 0 run twice; all 11 migrations of this track applied under load against `main` ac70546eece2; target met. Latency of this run p50 18,092 ms, p95 20,691 ms: see `Found:`.

## Done when

- `node autobuild/steps/tab3-checks.mjs reviewed guard`: "the required review of TAB3S07 was made", exit 0. `… reviewed whole`: "the required review of TAB3S14a and TAB3S14b was made", exit 0. `… same-as-reviewed whole`: "the code is the code that the review of TAB3S14b left", exit 0.
- `pg_ctlcluster 16 main start`, `vacuumdb --full --analyze -d erp_test`, `pnpm db:migrate` (default, test, split): "migrate: ok, 0 file(s) applied", exit 0 each.
- KTB7,KTB8,KTB9 `--gate`; KTB7 `--fault all`; KTB1,KTB2 `--gate`; KTB2 `--part results --gate`; KTB6 `--gate`; KTB3 `--gate`; KTB4 `--part ask --gate`; KTB4 `--part tick --gate`: exit 0 each, one after the other with nothing beside them, each measured once. Figures above.
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`: exit 0. The clone is complete (not shallow). `frozen.mjs --reviewed`: "54 frozen files match the manifest and are reviewed"; `e2e-gate.mjs --reviewed`: "0 recorded exceptions are reviewed"; `findings.mjs --report --write`: ok; `pnpm check:licences`: "926 packages"; `pnpm accept:run --only check:selftest --strict`: pass, 38.3 s. All exit 0.
- `pnpm test:split packages/server/test/experiments packages/db/test/experiment-policy-tables.test.ts`: 25 files passed, 891 tests passed, exit 0.
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`: prints nothing. `tab3-checks.mjs tab2-files TAB3S15`: "the files of TAB2 are as merged, but for 0 repairs, each named", exit 0.
- `tab3-checks.mjs reading TAB3S15 KTB3 / KTB4 / KTB4-tick`: "KTB3 0.9999, target met", "KTB4 9.39, target met", "KTB4-tick 1864.52, target met", exit 0 each. `found TAB3S15`: "0 findings, none open", exit 0.
- One full `pnpm verify`: not started by this step (brief, "Since 31 December 2026", point 6); the track session runs it and writes its result into the `Verify:` line.

## Lines

Found: nothing by the KPI harness in this step (.tmp/experiments-found does not exist on this machine, so no older finding was played again). One observation, not judged by any target: the latency of the K4 run (p50 18,092 ms, p95 20,691 ms, 6,127 requests) is the highest in docs/KPI_LOG.md and in the reports searched; the reading before it in autobuild/kpi.json was p50 21 ms, p95 876 ms (5,107 requests). Earlier K4 readings vary widely (p50 12 ms to 8,410 ms). K4 had the machine alone; the cause was not looked into and it was not measured again.
Not verified: the full `pnpm verify` (see `Verify:`); `pnpm test:e2e`, KTB 5, KTB 10, K3 and the acceptance list (out of scope; TAB2 measured what is its own).
Deploy: migrations of this track, all additive, applied with `pnpm db:migrate`; no variable, no start-up check; the feature key and every kind stay off, no real kind exists yet. platform/4320: tables of mode and limits per kind, history of the limits, what was put into use, how often a limit refused an act. platform/4321: the two read functions of the brake for a tenant's process. tenant/4322: `tenant.experiment_applies`. platform/4323: the touch function, `return_wanted` on `platform.experiments`, `experiments_open` made anew with it. tenant/4324: `return_wanted` on `tenant.experiments`. platform/4325: checks on `platform.experiment_applies`. platform/4326 and 4327: indexes on it (concurrently). tenant/4328: the same checks in a tenant. platform/4329: index `experiment_units_split_idx` (concurrently; on a large table it takes a while). platform/4380: repair of the touch function of 4323.
Rule 14: nothing generic; nothing was searched or used.
Settled details: no transaction and no lock was added. Lines on TAB2's files, from the reports of earlier steps:
TAB2 file: packages/server-admin/src/experiments/report.ts: `keepVerdict` waited without end for a row that somebody holds; it runs in `tickTransaction` (named by the step that repaired it)
TAB2 file: packages/server-admin/src/experiments/measure.ts: the write of a slice waited without end in the same way; it runs in `tickTransaction`
TAB2 file: packages/server/src/experiments/reading.ts: the stages of a watched winner took in the one before it when that one's clock ran ahead (R6); `stagesThatCount` leaves it out
TAB2 file: packages/server/src/experiments/reading.ts: `stagesThatCount` counted a stage from before the winner when a drop or new shares lay between it and a clock that ran ahead (V2)
For later steps: TAB3S16 copies the gate's readings from autobuild/kpi.json. The K4 row in docs/KPI_LOG.md carries the step label `S083` (the label of the K4 tool), not TAB3S15. `tab2-files` says "0 repairs" although four are named above: it looks only at commits after the newest commit that added stored-figures.ts to the first parent (b2506d6834) with a subject `TAB3S..: `; its second half (no uncommitted change in TAB2's files) holds.

Deviations: none. The report says `Verify: runs` as the brief orders, instead of `Verify: exit 0 in <n> s`.

Skipped: none.

## Note of the track's session: K4 beside `main` on the same machine (31 December 2026)

Because of the latency above, `node tools/kpi/k4-compare.mjs --base ac70546eec --head 665914f4e7 --rounds 3` was run with the machine alone. K4's own target (0 failed requests) was met in all six runs.

| | median latency of each run, ms | p95 of each run, ms | median p95, ms |
| --- | --- | --- | --- |
| `main` ac70546eec | 18,458; 10,967; 11,043 | 21,793; 14,872; 14,651 | 14,872 |
| this branch | 18,384; 12,978; 13,470 | 21,889; 16,092; 17,812 | 17,812 |

- **Shown:** the jump from 21 ms to 18 s is this machine's, not the branch's: `main` reads 11 to 18 s here too, and 5 s before the upgrade even begins, so 60 requests a second are more than it carries.
- **Not settled:** the tool's verdict is "above level" (limit 16,359 ms), so "K4 is not worse than on `main`" is not shown. The runs of `main` alone lie 7 s apart, and the diff changes no code that the measured requests run through, as far as it was read; three rounds cannot tell a small cost from the spread. At closing it is measured again with five rounds, whatever they say is reported together with these three.

**At closing (31 December 2026, 23:07 UTC), five rounds**, `--base 2efc83bb8f --head 3a8c164740 --rounds 5`, the machine alone, after the merge of that `main`: this branch 18,095; 15,276; 17,356; 22,688; 17,283, median p95 17,356 ms. `main` 17,342; 14,052; 14,868; 24,317; 21,525, median 17,342 ms. No failed request in ten runs; verdict "at level" (limit 19,076 ms). All eight rounds together: 17,584 against 16,107 ms, 9 % more, the tool's limit being 10 %. A small cost can be neither shown nor ruled out on this machine.
