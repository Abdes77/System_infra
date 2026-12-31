STATUS: DONE

`node tools/kpi/experiments.mjs --only KTB8,KTB9 --gate` measures by the real clock how long a challenger is still given out after a refused act, a worse stored figure, a switch or the loss of the database. Both targets are met in the last four runs. The first complete run missed KTB8 and found a fault of the product in both homes, which is repaired.

Verify: exit 0 in 3099 s

Repaired: a figure that is never answered kept every worse winner of the same kind in use for good (KTB8 part 2, seed 146006513, findings KTB8-146006513-0 to -3).
- What was wrong: the watch waits for a silent kind once in a tick or run and passes by its other tests. The next tick or run began with the same silent test, so the others behind it were never looked at and never went back.
- Platform, packages/server-admin/src/experiments/steps/watch.ts: the step notes the silent test as its position when others of its kind were passed by for it, so the next tick begins behind it.
- Tenant, packages/server/src/experiments/steps/watch.ts: the process remembers up to 1,000 tests that did not answer and looks at them last until they answer. A tenant has no table for a position.
- Cases: "the others of a kind in the next ticks, however many of its tests never answer" in packages/server-admin/test/experiments/watch.test.ts and "the others of a kind when the run is tried again, however many of its tests never answer" in packages/server/test/experiments/tenant-watch.test.ts. Both failed with the two product files as in HEAD (the winner stayed `watching`) and pass with the repair. The older cases that a silent kind is waited for once are unchanged and pass.

Found: KTB8-146006513-0, KTB8-146006513-1, KTB8-146006513-2, KTB8-146006513-3, KTB8-146006513-4, KTB7-1788931352-239. All are closed.
- KTB8-146006513-0 to -3 are the fault above. They closed when a whole run on the repaired code held.
- KTB8-146006513-4 was the harness: it compared what was in use for a winner that had never gone back. Such a winner is now ended by staff first.
- KTB7-1788931352-239 was the judge of KTB7, closed by hand. It asked for all 550 planted units, but a tick beside the one that measures decided after the first slice of 500. By the product's own rules those 500 units say `no_better` (0 of 50 against 300 of 450), and 400 do not. The judge now accepts one whole slice; 499 units are still a broken rule.

KTB8: 0.9727 of the largest target, pass, seed 619443113, 146.2 s with KTB9. Touch to the last answer with the version: 0.08 s with `fresh`, 9.73 s for the others (40 running, 40 watched, 6 processes). Worse figure to undo: platform 56.35 s, tenant 2.10 s. 208 of 208 undos right, 50 of them refused because somebody had changed the thing.
KTB9: 0 challengers too late, pass, same run. After 10 s: 5,716 asks for one tenant, 8,564 for one kind, 1,875 for all, 14,998 without the database; with `fresh` from the first moment 3,214, 1,199 and 3,600. 1,400 asks a second. Slowest answer without the database 127 ms.
Figures: 30 stored totals, 10 measured from due units, 0 given verdicts in the 40 judged tests; 6 more by stored totals beside a test whose figure never comes. The seam is used only for that silence, and only after the 40 are done.
Faults: `stale-cache` found by KTB8 (26 tests too late, the longest 21.95 s) and by KTB9 (9,060 challengers too late); `no-valid-until` found by KTB9 (4,370, all by pages). A third one planted for a trial and not kept (an ask that ignores `fresh`) was found by KTB9 (1,119). KTB7 still finds 12 of 12.
Rule 14: searched the npm registry once for a TCP proxy. None is installed, and the packages found were not worth a new dependency for so little. Written: 51 lines of `node:net` in tools/kpi/experiments/cut-proxy.mjs. Used: `seeded`, `swapFns`, `plantUnits`, `plantPlanned`, and esbuild, which the KPI uses already.

## Done when

- `node autobuild/steps/tab3-checks.mjs needs TAB3S12`: "TAB3S12 has what it needs (TAB7, TAB1S08c, TAB1S10, TAB1S12, TAB2)", exit 0.
- `KTB_STEP=TAB3S12 node tools/kpi/experiments.mjs --only KTB8,KTB9 --gate`: exit 0 twice in a row on the final code, 148 s and 146 s (KTB8 0.9726 and 0.9727, KTB9 0 and 0).
- `--only KTB8 --fault stale-cache` exit 0 in 71 s; `--only KTB9 --fault no-valid-until` exit 0 in 124 s.
- `pnpm test tools/kpi/test/experiments-times.test.ts`: 61 passed. They cover readings at and just over each target, a window with 999 asks, an answer on its way at the switch, the deadline, a process that stops asking, touches that meet only young lists, and a test that went back for something else.
- Nothing left behind: no child, proxy or database `erp_experiments_kpi` after normal runs, after SIGINT at 45 s (exit 1), and after the deadline (`KTB_DEADLINE_S=40`: exit 1, "stopped at the deadline").
- `node tools/checks/kpi-log.mjs KTB8` and `KTB9`: "kpi-log ok", exit 0.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each.
- Full verify: 2,434 files and 99,464 tests passed.
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`: 1,880 passed. `pnpm test packages/db`: exit 0. Both `told` checks and `tab2-files`: exit 0.
- KTB7 `--gate` on the final code: 0 broken in 1,000 histories, 297 kills, seed 707007209, 374.8 s.

Flaky:
- The first full verify of this step ended with exit 1 after 3,326 s although every case passed: a timer in packages/server/test/billing/revenue-webhook.test.ts asked a server that was already closed. TAB3S11 reported the same case as flaky. The simulated Stripe now stops the timer when its caller is gone; no expectation changed. The verify above ran after that.
- packages/db/test/migrate/migrate.test.ts, "builds an index concurrently while a second runner waits": one timeout at 5 s in a run of `pnpm test packages/db`, then passed 3 times alone, in a second run of the folder and in both full verifies. I did not look for its cause.

Deviations:
- The run takes about 147 s, not about 100. The asks begin 14 s before the first touch (13 processes start cold), and the return of the database is watched for 22 s.
- Files beside those the brief names: times-run.mjs, times-judge.mjs, cut-proxy.mjs and stand-in.ts in tools/kpi/experiments/. stand-in.ts holds pieces moved out of experiments-guard-child.ts so that both children share them.
- Files of TAB3S11 changed: guard-run.mjs (the bundle and the findings take a KPI; the fingerprint also covers packages/experiments/src), guard-faults.mjs (a second table; the twelve stay), guard-judge.mjs (the slice, above) and experiments-guard.test.ts, which got the new folder and two new checks and lost none.
- `Child` wrote the number of a call before its body, so a body with a field `no` replaced it. It writes it last now.
- With `fresh` a touch is timed from its begin, not from its answer. That is stricter than the brief.

Skipped: nothing.

Settled details:
- KTB8's value is the largest part of its target that anything took, because its targets have three units.
- The kept lists come close to 10 s by design: a list read just before a touch lives 10 s. An ask that begins in the last milliseconds of such a list could in theory answer just after 10 s; it was not seen.
- A tenant's undo is timed within the run of its hourly job. The hour it may wait for the next run is said in the reading and not counted. The queue's longest delay before it tries a failed run again (60 s, then 120 s) is counted and not waited for.
- With several silent tests in one kind each tick or run gets past one of them. More than about eight on the platform would pass 5 minutes. A tenant's worker that has not heard of a silent test waits for it once; a restart forgets.
- The run stops as broken when the database has fewer than 5 connections left. At first 13 processes used up all 100, and the engine then answers the version in use, which would have read as a quick engine. The peak was 84.
- After the return of the database versions were given again after 6.5 to 19.3 s: noted, not judged.

What the numbers do not say:
- docs/KPI_LOG.md holds 20 rows "measurement broke" (10 runs) from building the harness, the KTB8 miss before the repair, and the KTB7 row with 1 broken history that was the judge's mistake. I removed none.
- The four good runs were on an otherwise idle machine. `--force` on a busy one was tested only as an argument.

For later steps:
- TAB3S14a, S14b: the repair above, and the change of the KTB7 judge, need the review's eye.
- `KTB_STEP` names the step of a finding. A KTB8 or KTB9 finding stands until product code changes and a whole run holds.
- Whoever changes `KEPT_MS`, `MAX_READ_AGE_MS` or the `validUntil` line of page.ts hears it from experiments-times.test.ts.
- More processes in this run need the 100 connections in mind; the run logs its peak.
