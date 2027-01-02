STATUS: DONE

# TWS3S18 · The suites, once

All long runs had been made before the builder started, on code hash 96c7571ec27843a1, and none was started again. One reading is a miss: **KWS12 NOT MET** (time only; nothing lost or counted twice).

## Readings

From docs/KPI_LOG.md, autobuild/kpi.json and .tmp/after-TWS3S18.out.

| Reading | Target | Number | Verdict |
| --- | --- | --- | --- |
| KWS11, part `consent` | 0 misses in 5,000 generated visits; every planted fault found | 0 misses in 5,000 visits and 3,359 races; 27 of 27 planted faults found | met |
| K1 | 0 leaks over at least 40 cases | 0 leaks, 5,938 cases; tables 187/187, procedures 436/436, jobs 100/100 | met |
| K2 | 100% of at least 500 cases | 100%, 28,434 of 28,434 | met |
| K4 | 0 failed of at least 5,000; 0 jobs lost or run twice | 0 failed of 6,256; 1,877 events, 0 lost, 0 run twice | met |
| KWS12, the count (hard) | every page view in one visit or dropped for a named reason | 0 of 10,208,904 lost or counted twice; 1,961,718 visits, 534,292 sums | met |
| KWS12, time (recorded) | p95 at most 5 s a company and tick | p95 180.0 s from the tick; 36.8 s at the speed of life; work alone 0.192 s | **NOT MET** |
| KWS12, automation jobs (recorded) | wait no longer than without the folding | p95 0.790 s beside it, 1.4 s without | met |

The rows of this step stand twice in docs/KPI_LOG.md, where that log has them (from the code before and after the rename); both stay. That log has rows for KWS11 and for K4 (labelled S083); K1 and K2 are in autobuild/kpi.json and the output file.

## KWS12

Which of the three cases: **it ran again**, because packages/server/src/sites/visits changed since the review of S16 (`c9ef5ae8`): `jobs.ts`, `route.ts` and the new file `own-names.ts`.

**It is slower than in S16**: p95 180.0 s in the whole run (84.1 s before) and 36.8 s at the speed of life (23.9 s before), target 5 s. Nothing was lost or counted twice in 10,208,904 page views.

The code that folds visits is the same in both. Since S16 only the rule of the hourly cleaning and the lookup of referrers changed, and `jit` is off by migration 6192. Nearly every time, also that of one change of the database (p95 0.199 s, 0.090 s before), is about twice as long. The processors were 95% busy (61% before), and the reading of S16 came from another machine (chain F). That points to the machine. **It is not proven.**

**Midnight:** the run began after 12:00 UTC, so visits over midnight were not measured (TWS3S16F.review.md, point 12), apart from the few page views that are a day old. The start is not written in the output. It follows from the file's last write (12:43:35 UTC) less the run's 2,208 s: about 12:06 UTC. The lower number of sums (749,313 in S16) fits this; that is an inference.

A first run at 11:12 UTC was stopped by the orchestrator, because the code changed, and has no row.

Row TWS3-F1 of autobuild/FINDINGS.md now holds the new numbers.

## KWS9

The value in autobuild/kpi.json is the reading of `main` (order 1616), taken without `consent`, `consent-back` and `unasked`. On the merge only its part (d) was tried with all six: 0 of 15,000 done twice, 0 lost (TWS3-merge-3.md). No whole KWS9 covers the merged code. One line at the end of docs/DECISIONS.md says so.

## GitHub's run, for the suites and the browser suite

Run **53290934921** on commit `ebfee42bdfcdf7994c80d0a4c71971ddf96e1c5c` (pull request, 2 January 2027, 11:28 UTC): success. `git diff ebfee42bdf` outside autobuild/ and docs/ is empty.

`gh api "repos/Abdes77/System_infra/actions/runs/53290934921/jobs?per_page=100"` gives 18 jobs:

| Jobs | Result |
| --- | --- |
| static; tests (1) to tests (8); second-factor; portal | success (11 jobs) |
| browser (1), browser (2), browser (3); e2e | success (4 jobs) |
| verify | success |
| deploy, migrate | skipped |

Run **53299502694** on `716689524d` (pull request, 2 January 2027, 12:47 UTC) is green too. Its files outside autobuild/ are exactly those this step was built on, with the last rows of docs/KPI_LOG.md, which 53290934921 did not have yet; the step's own line in docs/DECISIONS.md came after. The gate's script accepts only identical files, so it waited for this run.

The run before it, **53285373695** on `c1847c493c`, was red: `tests (8)` and with it `verify`, in one test, packages/server/test/ai/model-callers.test.ts "are the ones listed". That guard searches all sources for the names of functions that call a model, and the text key `visitors.forget.askText` held one (`askText`). No model was called. The key is now `visitors.forget.askBody`; the test was not touched (TWS3S13.review.md, "Second try").

## The script's line

The orchestrator puts the `KPIs:` line into this report. The stub it left here before the builder read: exit 0, code 96c7571ec27843a1, 3763 s, 2027-01-02 12:43 UTC, 5 commands of the brief.

## Done when

- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 54 frozen files match the manifest and are reviewed`, exit 0.
- `node tools/checks/e2e-gate.mjs --reviewed`: `e2e-gate ok: 1 recorded exceptions are reviewed`, exit 0.
- `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok`, exit 0 (66 of 66 tasks, cached).
- `node tools/verify.mjs --only lint`: `verify: pnpm lint ok`, exit 0.
- `node tools/verify.mjs --only check`: `verify: pnpm check ok`, exit 0; run again after the edits to FINDINGS.md and DECISIONS.md.
- GitHub's run is named above. The `KPIs:` line is the orchestrator's to add (see above).

Readiness, as the brief asks: `pnpm install --frozen-lockfile` up to date; `pnpm db:migrate` ok, 0 files applied; `pnpm contract:record` "nothing to record"; `node tools/checks/kpi-log.mjs KWS11` and `... KWS12` ok.

Changed by this step: autobuild/FINDINGS.md (row TWS3-F1), docs/DECISIONS.md (one line), this report. No product code and no test.

Used: nothing new; the scripts and checks the brief names. No outside search, as nothing was built.

Deviations: The brief's first point asks for a table of what will run; its line "THIS WINS" replaces that with the table of readings.

Skipped: `pnpm verify`, the browser suite, and KWS11, K1, K2, K4, KWS12 were not started here, as the brief says. No live check needs an account.

For the chain session:
- KWS12's time target is missed and grew between two machines; a reading on one machine of the same size, before 12:00 UTC, would tell the machine from the code and would measure midnight.
- No whole KWS9 covers the merged code.

KPIs: exit 0, code 96c7571ec27843a1, 26 s, 2027-01-02 13:37 UTC, 5 commands of the brief, in more than one run, in more than one run, in more than one run, in more than one run, in more than one run
