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
