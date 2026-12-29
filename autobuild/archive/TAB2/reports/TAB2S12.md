STATUS: DONE

Track TAB2 is measured on its final code and described. One target is missed: KTB4-tick (longest platform tick 2,229 ms, target 2,000 ms). No code was changed.

## Done when

1. **One full `pnpm verify` exited 0.** `bash autobuild/steps/tab2-verify.sh start|wait TAB2S12` ended with `VERIFY-END exit 0 in 3168 s`: 2,409 test files and 97,911 tests passed, 34 files and 63 tests skipped. Record: `autobuild/reports/TAB2S12.verify.json`.

Verify: exit 0 in 3168 s

2. **The commands of points 1 and 2 exit 0**, with one exception that the brief allows as a miss: `--only KTB4 --part tick --gate` exits 1 because the target is missed. The reading is complete.

KTB10: 0 of 1,000 histories differ (75,487 rows, 3,804 values), target met; `node tools/kpi/experiments.mjs --only KTB10 --gate`, exit 0.

KTB2-results: 0 counted twice, 0 lost, 0 otherwise wrong in 1,000 histories, 371 kills, target met; `--only KTB2 --part results --gate`, exit 0.

KTB4-tick: 2229.17 ms for the longest of 60 platform ticks, target missed (at most 2,000 ms); the second longest 1,602.66 ms; tenant tick p95 246.05 ms (at most 1,000), hourly round 1.41 min with two workers (at most 15). Measured again with `KTB_STEP=TAB2S12`, because code changed since TAB2S11b.

KB3: 176 notices, 0 claimed twice, 0 mails twice, 0 unsent, 0 missing, 0 stray, target met; `pnpm kpi:billing --gate`, exit 0.

K1: 0 leaks in 3,876 cases, tenant tables 131 of 131, procedures 306 of 306, jobs 69 of 69; `pnpm kpi:k1 --gate`, exit 0.

K2: 100 %, 23,830 of 23,830 matrix cases; `pnpm kpi:k2 --gate`, exit 0.

K4: 0 failed of 5,109 requests, 1,534 jobs with 0 lost or run twice, migrations 4310 to 4314 applied under load; `pnpm kpi:k4 --gate`, exit 0.

   - `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0, three times `pass`.
   - `node tools/checks/findings.mjs --report`: exit 0, "findings ok". `pnpm check:licences`: exit 0, 902 packages.
   - `node tools/verify.mjs --only check`: "verify: ok", after the last edit of the documents.
3. **Every KPI has its row in `docs/KPI_LOG.md`.** KTB10, KTB2-results, KTB4-tick, KB1 to KB3 and K4 were written by the commands; K1 and K2 by hand, because those commands write only `autobuild/kpi.json`. `tab2-checks.mjs reading TAB2S12 KTB4-tick` asks for the line above.
4. **Documents.** The new sections are in `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md`, and the `- TAB2S12:` lines in `docs/DECISIONS.md`. `git diff --numstat` against "TAB2: ready for acceptance" shows 0 removed lines in these four.
5. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing.

## The miss

In the reading, tick 1 took 2,229 ms: `closing` 451, `due-units` 1,044, `verdicts` 476, `upkeep` 89, `mend-index` 133. TAB2S11b read 137, 441, 853, 74 and 55. The first pass of verdicts took 17 ticks (8 then; TAB2S11b's own rule was at most 10), with up to 510 s between two looks at one test, and 57 of 60 ticks left work for a later one (26 then). The cause is not established. The merges of `main` changed code under this path, and the container was slower (one history of KTB10: 962 ms at the median, 531 ms in the reading before). It was measured once and not repeated. The gate does not measure it again.

P5 and P6 of part 44: P5: `packages/server-admin/test/experiments/platform-figures.test.ts` (platform test) and `tenant-figures.test.ts` (tenant test) run FS08 to FS10 of `figure-stories/totals.ts`, results handed in as totals; also `totals.test.ts` and `packages/server/test/experiments/tenant-totals.test.ts`. P6, one call (`reportOf`, `tenantReportOf`): "not enough yet" and "better" by FS11 (`figure-stories/verdicts.ts`, the same two files), "no better" by `packages/server/test/experiments/report-cases.ts` (run by `report.test.ts` and `tenant-report.test.ts`); "no difference" through `reportOf`: not given, only through `verdictOf` (`packages/experiment-rules/test/review.test.ts` case 21, `test/cases/verdict.json`). Stays valid when asked daily: KTB5 (`tools/kpi/experiment-rules.mjs`, reading of TAB7, not run here) looks every 20 units, more often than daily; no test of `reportOf` shows it: not given. KTB5's named limit: where the largest tenth of payers pays 40 % less, a wrong winner up to 14.49 % (limit there 16 %).

Deploy: migrations 4310 to 4312 and 4314 add tables and functions, 4313 builds an index concurrently, outside a transaction; no variable, no start-up check; the staff worker begins to read Stripe's events once a day when STRIPE_SECRET_KEY is set.

Not verified: any answer of the real Stripe (the open checks are lines under item 43-2 of `docs/HUMAN_TODO.md`); no real kind has used the goals; `pnpm test:e2e` and the merge of `main` at closing; the slow tests, `rehearse:restore`, and `lifecycle/stack.slow.test.ts` (2 cases red in the repairs' last run, TAB2-F2 in `autobuild/FINDINGS.md`); KTB 7 and KTB 8; nothing makes up for companies deleted before migration 4314; the cause of the KTB4-tick miss.

For the chain session:
- TAB3 is not in `main`: neither the local `origin/main` (3ba862cac) nor GitHub's `main` (2e056ed73, 221 commits further) has `watch.ts` or a migration 432x. TAB3 merges second: it connects the watch and runs KTB 7 and KTB 8 with real figures.
- KTB4-tick is missed (2,229 ms) and must be measured again after the closing merge and after TAB3; if it stays above 2,000 ms, `closing` + `due-units` of the first tick is where to look.
- TAB3's watch goes after `keepVerdict` in `server-admin/src/experiments/figures.ts` and in `judge` of `server/src/experiments/figures.ts`; a job with several changes uses `commitChange`, not `ctx.commit`.
- TAB3's steps in the platform tick use `leftOf(ctx)` / `paced(ctx, leastMs)` of `experiments/pace.ts` with the tick's own `ctx`; their time counts into the 1.4 s.
- TAB3 builds `nextMove`'s `Verdict` from `TestReport` (`drop`, `leadsDiffer`); a drop must set `droppedAt`; call `keepVerdict` before `reportOf`, never inside a transaction that holds the test's row.
- TAB4 to TAB6, TADX: every process that runs the ticks or serves the staff API must register its kinds with `measure`, else they are neither measured nor judged.
- TAB5: draw a person before its signup is made, else `signed_up` and its revenue do not count; results from outside go in with `putPlatformTotals` / `putTenantTotals`.
- A kind whose units are companies must first decide the limit: a deleted company counts 0. A revenue baseline without a payer needs a `fallback`.
- A platform software test that reads a cursor of the verdicts needs test ids behind those of other files.

Deviations:
- The `- TAB2S12:` lines stand at the end of `docs/DECISIONS.md`, after the section of the merges, because lines are only added at the end.
- `docs/RUNBOOK.md` and item 43-2 were corrected where the final code made them wrong: the code `canceled` is no longer `not_final`, and `refund.created` is among the webhook's events. Three lines of this track changed; no line of another track.
- `kpi:billing` and `kpi:k4` write their KPI_LOG rows under their own step ids (`T06BS12`, `S083`), not `TAB2S12`.
- `docs/acceptance/suites.json` and `autobuild/kpi.json` were changed by the commands only.

Skipped: the live comparison with Stripe (`docs/HUMAN_TODO.md`, item 43-2).

Flaky: none in this step.

Rule 14: nothing generic (measuring and writing); nothing searched.

Ten slowest files of the verify (`node tools/test/count.mjs --slowest 10 .tmp/verify`; 2,443 files, 6,200 s of file time):

| # | File | Seconds |
| --- | --- | --- |
| 1 | `tools/autobuild/ab-replan.test.ts` | 140.5 |
| 2 | `tools/kpi/test/revenue.test.ts` | 83.2 |
| 3 | `packages/server/test/isolation/schedule.test.ts` | 64.3 |
| 4 | `packages/records/test/index-plan.test.ts` | 63.2 |
| 5 | `packages/server/test/kept-files/cuts.test.ts` | 56.9 |
| 6 | `packages/server-admin/test/restore/swap.test.ts` | 56.1 |
| 7 | `packages/server/test/isolation/jobs.test.ts` | 46.2 |
| 8 | `packages/server/test/intake/ai-map-limits.test.ts` | 44.0 |
| 9 | `packages/server/test/contract/preview-rights.test.ts` | 43.3 |
| 10 | `packages/server/test/import-schedules/match.test.ts` | 42.8 |
