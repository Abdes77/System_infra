# TAB3: merge of TAB2 (4d5f72dd1), and the watch connected to the figures

For the independent review TAB3S14. One line per file: what a conflict or the connection changed, and which cases prove it.
"Stored figures" is the group `the stored figures` in packages/server-admin/test/experiments/watch.test.ts (platform) and in packages/server/test/experiments/tenant-watch.test.ts (tenant). It runs without the seam, on real rows of totals and units.

## The guard, the apply and the watch

- packages/server/src/experiments/apply-fns.ts: `verdictOfReport` (report to verdict; null for a test that is not open); `verdictSource` takes the home's report and the caller's time; new `kept` for the watch. Cases: all of "stored figures"; "are those of the stored totals, and nobody replaces them outside a software test" in apply.test.ts and tenant-apply.test.ts.
- packages/server-admin/src/experiments/verdict.ts: reads `reportToDecide` over the connection it is given; `keptVerdictOf` for the watch. Cases: "are read over the connection of the apply: eight at once with a pool of four all end", "that change between the look and the apply put nothing into use".
- packages/server/src/experiments/tenant-verdict.ts: the same over the `db` of the change. Cases: the same two in the tenant.
- packages/server-admin/src/experiments/apply.ts, packages/server/src/experiments/tenant-apply.ts: one line each, the verdict is read as of the `now` of the apply. Cases: "decide nothing while the report …" (missing, lacks a version, half handed in), "that the rules refuse move nothing …".
- packages/server-admin/src/experiments/watch.ts, packages/server/src/experiments/tenant-watch.ts: the look reads `kept…`; `watchTenantTest` takes the `commit` of its caller. Cases: "find a winner …" (put into use and sent back; waits for staff), "drop a version by a guard, and the others go on", "decide as they are now: a verdict that was kept before changes nothing", "never name a version that was dropped since …".
- packages/server/src/experiments/watch-input.ts: `WatchMoves.verdict` gets the time of the look. Cases: as above.
- packages/server/src/experiments/steps/watch.ts: figures the rules refuse are reported, leave the test unconfirmed and do not fail the run. Cases: "that the rules refuse move nothing …" (tenant); TAB2 attack 7 in packages/server/test/isolation/experiment-figures.test.ts, unchanged.

## TAB2's figures

- packages/server-admin/src/experiments/report.ts, packages/server/src/experiments/tenant-report.ts: new `reportToDecide` and `tenantReportToDecide`; `reportOf` and `tenantReportOf` are as they were. Case: "put no winner into use whose split broke since the last verdict, and tell why it ended"; story FS15 is unchanged and passes.
- packages/server/src/experiments/stored-figures.ts: `storedReport` takes split counts that are not kept yet (optional); `isFigureRefused` for the hourly watch. Cases: as for the two reports and for steps/watch.ts.
- packages/server/src/experiments/figures.ts: `tickTenantTest` lets the watch look at the test. Case: "that a kind handed in just before move the test in `tickTenantTest`, but not one that watches itself".
- packages/server-admin/src/experiments/figures.ts: a comment only.

## The two stores and the start

- packages/server-admin/src/experiments/store.ts: `find` is `findPlatformTest`; `forecastAhead` runs before the transaction and `startPlatformTest` takes its answer. Cases: "eight at once, each of whose kinds reads the database, all end" (start-gate.test.ts) and "TAB3 attack 4: of four starts at once …" (guard-attacks.test.ts), both unchanged and red with the forecast inside the transaction; "the stored forecast knows hitShare and challengers", "a start whose forecast fails still starts …" (baseline.test.ts, whose helper starts as the procedure does).
- packages/server/src/experiments/tenant-store.ts: `find` is `findTenantTest`; the start locks the subject first and stores the forecast; the look before it refuses nothing. Case: "a draft that was replaced by one about something else meanwhile is refused" (start-gate.test.ts, unchanged).
- packages/server/src/experiments/moves.ts: merged without a conflict: TAB2's refusal of goal keys that cannot be measured stands in `startQuestion`. Cases: TAB2's, in store.test.ts and tenant-store.test.ts.
- packages/server-admin/src/procedures/experiments.ts: imports of both sides; `experiments.start` reads the forecast first. Case: "the forecast of a draft is worked out now, and is what its start stores" (figures-procedures.test.ts).

## The ticks and the deletion

- packages/server-admin/src/experiments/tick.ts: the order, and what the figures leave to the watch. Cases: the list of names in tick.test.ts; "a kind that takes all the time there is leaves the verdicts and the watch their part" (figures.test.ts).
- packages/server/src/experiments/tenant-tick.ts: the order. Cases: the list of names in tenant-tick.test.ts; "that a run measures itself decide in the same run" (red with the watch before the figures).
- packages/server-admin/src/procedures/delete.ts: after the tenant's own row: revenue without its id (TAB2), index, switches and touches (TAB3). Cases: both sides' in export-delete.test.ts.
- packages/server-admin/src/experiments/index.ts, packages/server/src/experiments/index.ts: exports of both sides, `forecastAhead` new. Case: the list of names in kinds.test.ts.

## Shared lists and frozen files

- packages/db/test/contract/platform-api.test.ts: the functions of both sides; the merge line is in docs/DECISIONS.md.
- packages/db/src/{contract,platform-api,tenant-tables}.ts, src/schema/{platform,tenant}.ts, test/client-role.extras.json, test/tenant-rows.ts, packages/server-admin/src/restore/outside.ts, packages/server-admin/src/fleet/tick.ts, packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/{client-functions.test,world}.ts: merged by git, both sides' lines, read through and not changed.
- packages/server/test/isolation/experiments.test.ts: five tables instead of four, a row of each planted for A and B; the search for a mark is the shared one of experiment-tools.ts.
- packages/server/test/isolation-jobs/experiments.ts: A, B and C hold both sides' rows, and `produced` compares both.

## Test set-ups that changed, and nothing they prove

- packages/server/test/experiments/measured-kinds.ts, baseline.test.ts, whole-path.test.ts, tools/kpi/experiments-child.ts: without `passGatesForTests`, which this branch took away; the kinds pass the real gates.
- packages/server-admin/test/experiments/figure-stories.test.ts: the stand-ins are asked at the real gate with a whole question.
- packages/server-admin/test/experiments/whole-path.test.ts: the tenant's tick runs the figures alone, as the platform's did.
- packages/server/test/experiments/tenant-figures-tick.test.ts: plants tests of a kind that watches itself.
- packages/server/test/experiments/reading.test.ts: the row it builds has `returnWanted`.
- packages/server/test/experiments/recheck.test.ts: a third version, and the audit row of the verdict in the list.

## Points to judge

- On the cron route (12 s) one slice of due units has 7 seconds instead of 10, because the watch comes after it.
- While its figures are refused by the rules, a test is not moved for a `most` limit either; after 60 minutes (3 hours in a tenant) everybody gets version `a`. A wanted return works all the same.
- The staff report (`experiments.report`) still learns of a broken split only once it is kept: by the next verdict (a day later at most), or by the watch, which sees it within a tick and keeps it before it ends the test.
- TAB2 gave the hourly job `withOwnCommits`, so TAB3S09b's own `commitIn` in the steps `returns` and `watch` is now needed only because it also refuses a change whose run is cut off while it is under way.

## TAB2S11b

The merge of af7090a31 (TAB2S11b, the platform tick within 2 s). For TAB3S14b: one line per file, what a conflict or the shares changed, and which cases prove it.

- packages/server-admin/src/experiments/walk.ts: the conflict was the place of `reportUnknownKinds` (TAB3) beside `PageRow` (TAB2); both stay, and the rest is TAB2's file as reviewed. TAB3's rules hold: a failing tenant is passed by, one that hangs is left after 5 s, the seams `kinds` and `tenantIds`. Cases: walk.test.ts and tick.test.ts, unchanged.
- packages/server-admin/src/experiments/pace.ts: new `leaving` (less of the budget, but the time of the tick) and `goingOnAfter` (the turn of the tests). Without `leaving` the copy of `ctx` that tick.ts made for `due-units` and `verdicts` began a tick of its own, and the verdicts went on for 1.4 s after any due units. Cases: "a step that leaves some of the budget to others has the time of the tick, not one of its own", "goes on behind the last one, and with the first after the last of all", "as steps of the product they share one time, with what they leave to the watch" (pace.test.ts).
- packages/server-admin/src/experiments/tick.ts: takes `leaving` from pace.ts; the time of the tick begins before its first step. The order is unchanged, `mend-index` last. Case: the list of names in tick.test.ts.
- packages/server-admin/src/experiments/steps/returns.ts: asks the budget alone; its time counts into the tick.
- packages/server-admin/src/experiments/steps/recheck.ts: 50 ms after its first test, a cursor `experiments.recheck`; the kinds take turns, and in each kind the tests. Case: "has its share in a full tick, and tests that fail keep neither others nor other kinds from it" (recheck.test.ts).
- packages/server-admin/src/experiments/steps/watch.ts: 200 ms, a cursor `experiments.watch`; the order is by id behind the last test looked at, no longer by `watched_until`; after a kind that did not answer the share begins anew. The confirmation is unchanged and names only tests that were looked at. Cases, in the group "in a tick that other steps filled" (watch.test.ts): "it has its share, confirms whom it looked at alone, and goes on behind them", "tests that fail in every tick keep no other from its confirmation", "a kind that never answers takes its wait, and not the share of the others".
- tools/kpi/experiments-child.ts: TAB2's `defineMeasured` without `passGatesForTests`, which this branch took away. tools/kpi/test/experiments.test.ts: the comment at the top alone.
- Migration 4313 makes one index and names no function, so it replaces nothing of 4323 and 4329 needs no line.

Both cursors are read in the step's own list statement, so the cases that count statements pass as they were. With the four changes of the product taken out by hand (the time in `leaving`, the turn in `watch` and in `recheck`, the new share after a kind that did not answer) seven cases fail; the files were put back.

### KTB4-tick on the merged code: missed

One reading at the full size, exit 1, 416.4 s, alone on the machine: the longest of 60 ticks took 2,457 ms, target 2,000. p50 1,474 ms, p95 1,863 ms. A tenant's tick p95 344 ms and the round of 2.32 minutes meet their targets.

| Tick | Time | Steps in ms |
| --- | --- | --- |
| 29 | 2,457 ms | due-units 438, watch 970, mend-index 1,042, the others 5 |
| 54 | 2,037 ms | due-units 912, verdicts 491, watch 571 (23 tests), mend-index 56, the others 5 |
| 1, the third longest | 1,903 ms | returns 3, closing 190, due-units 612, verdicts 621, recheck 65, watch 252, purge-units 1, upkeep 80, mend-index 55 |

- The longest of each step: returns 4, closing 194, due-units 912, verdicts 1,019, recheck 65, watch 996, purge-units 2, upkeep 80, mend-index 1,042.
- Tick 29: the watch had filled the tick to 1.4 s, and then `mend-index`, whose share is 50 ms, took a second. A share is asked between two pieces of work, so one of them was slow. Which one, and why, is not known.
- Tick 54: verdicts and watch found the tick young or had their share, and the watch ended 371 ms after its 200 ms, so again a single look or the confirmation was slow. The cause is not known either.
- The watch goes on until the tick is 1.4 s old, so all 60 ticks ended with work left ("budget"), and nearly every tick is full; TAB2 had 26. A slow piece of work that fell into a quiet tick before now comes on top of 1.4 s. A repair could let the watch stop earlier in a tick once it has looked at a tenth of the tests; that was not tried.
- The first pass of verdicts took 13 ticks (TAB2: 8; its brief allowed 10), at most 390 s between two looks at a test. In ticks 1 to 12 the watch looked at 11 to 20 tests each, so its first round over all 200 took about 12 ticks, 6 minutes: more than the 5 minutes of design 5.6, far less than the 60 of the confirmation.

Left undone: the repair of the miss, which point 2 of TAB3-session.md asks for before S14a when the three steps cause it. In tick 29 they have a part in it (the full tick), in tick 54 the watch itself.

# TAB2's closing (e4b56738c), merged on 29 December 2026 as d2a691ccc

For TAB3S14b. 28 files in conflict, resolved as autobuild/handoff/TAB3/merge-plan.md planned, then read against both sides. Everything here was tested on the tree of the merge of `main` that followed (TAB3-merge-main.md, last section), not on this commit alone. TAB2's reports and steps lie in autobuild/archive/TAB2/ now.

- packages/server-admin/src/lifecycle/delete.ts: TAB2's side (the tenant's row is locked first, the last reading runs in slices with the Stripe client it is handed); of ours the table `experiment_touches` in the loop after that lock. Cases: "deletes the refused acts of the tenant, with and without a test (TAB3S02a), and no other row" and TAB2's in export-delete.test.ts, before-delete.test.ts.
- packages/server-admin/src/fleet/alert-rules.ts, src/fleet/locales/en.json, test/fleet/{alert-rules,text}.test.ts, test/lifecycle/alert-rules.test.ts: the rules of both; ours after `experiment_figures_missing`, `ads_wrong_account` last (ads-rules.test.ts reads the last one). Numbers here 15 and 20; the merge of `main` changed them again.
- packages/db/src/schema/tenant.ts: `experimentTotals` once, where TAB2 has it; `experimentApplies` stays. Case: the comparison of schema and catalog in packages/db.
- packages/db/test/tenant-tables.test.ts, packages/server-admin/src/audit.ts, .dependency-cruiser.cjs: both sides' lines.
- packages/server-admin/test/experiments/baseline.test.ts: TAB2's `holdOldRows` and its 120 s, without `passGatesForTests`, which this track took away.
- packages/server-admin/test/experiments/figures-permissions.test.ts, packages/server/test/isolation/{client-functions,experiment-figures}.test.ts: TAB2's side, the stricter one in each.
- packages/server-admin/test/experiments/{figures-procedures,permissions}.test.ts: ours (18 procedures; the numbers of rows follow the list of reads).
- packages/server-admin/test/tenant-access/logged.test.ts: ours, with TAB2's new check that fleet/alert-rules.ts imports exactly two files of the folder (`alerts.ts`, `figures.ts`), and `alerts` among those that open no tenant.
- packages/server/test/isolation/world.ts: TAB2's planted rows (a unit and totals under the tenant's id) and our `experiment_touches`. Git had left a second entry `platform.experiment_totals` outside the conflict: taken out; the one that stays asks the same question. Case: K1.
- packages/server/test/experiments/report-as-verdict.ts: ours; the path in its comment leads to the archive.
- docs/ARCHITECTURE.md, RUNBOOK.md: TAB2's newer text, with our sentences on the order of the ticks and the seven alerts; docs/THREAT_MODEL.md, row CF-8: joined word by word; docs/DECISIONS.md, KPI_LOG.md: TAB2's text, then the sections and lines only this branch has; docs/HUMAN_TODO.md and docs/acceptance/experiments.json: TAB2's. autobuild/kpi.json: main's readings, and KTB7, KTB8 and KTB9, which only this branch has. tools/contract-frozen.json: `pnpm contract:record`.
- autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md} and every TAB3 file in steps/ and reports/: byte for byte as before, in both merges.
