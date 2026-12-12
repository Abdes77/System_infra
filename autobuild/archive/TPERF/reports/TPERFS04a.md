STATUS: DONE

TPERFS04a builds the K4 comparison tool, measures main 70afa92 (with T12C) against 42269c6 on this machine, and names the cause. The cause is **none**: 70afa92 is at main's level, so TPERFS04b has no product code to repair. Nothing under `packages/`, `apps/`, `e2e/`, `templates/` or `tools/kpi/k4.mjs` was changed.

## Done when

- **`pnpm verify` exits 0.** I ran it after all changes and it printed `verify: ok`. The test step reported `Test Files 793 passed | 15 skipped (808)` and `Tests 30987 passed | 25 skipped (31012)`.
- **`pnpm test tools/kpi/test/k4-compare.test.ts tools/kpi/test/k4.test.ts tools/rehearse/test` passes.** It exited 0 with `Test Files 9 passed (9)` and `Tests 100 passed (100)`. The cases:
  - **The arguments** (`parseArgs`, in `tools/kpi/test/k4-compare.test.ts`):
    - the defaults: 3 rounds, `docs/acceptance/k4-vs-base.json`, the working tree;
    - every option, and `--cause` files without a base;
    - the refusals: no base, fewer than 3 rounds, a non-whole number, a missing value, an unknown argument, and `--cause` with no file.
  - **The medians and the run order.** `median`, plus `runOrder` alternating base, head, head, base.
  - **One run** (`runOf`):
    - latency, totals and `phases` (the four phases) are read from `K4_RESULT`;
    - a run that missed K4's target is kept with `targetMet: false`: a failed request, the old session failing, a job lost or run twice, or too few requests;
    - an older harness gives `phases: null`;
    - an output with no `K4_RESULT` line or no latency is refused.
  - **The limit, the verdicts and the spec target:**
    - `limitMs` is 600 at or below a 600 ms base median, and `round(1.1 x)` above it (601 → 661, 935 → 1029);
    - "at level", and "above level" for two reasons: above the limit, or a head run that missed K4;
    - `specTargetMet` is false when "at level" was reached only by the 1.1x rule;
    - the working tree shows as `commit: null`, `worktree: true`.
  - **The row and the refusals.** The exact KPI_LOG row of the brief, the "no reading" row, and the `K4_STEP` / `manual` step tag.
  - **`--head-harness`.** `harnessRefusal` refuses a commit whose `tools/rehearse` differs from the plan commit.
  - **The quiet-machine wait.** `waitForQuiet` goes on at once, waits until the load is below 2, and gives up after 5 minutes.
  - **The cause rule** (`causeOf` / `poolRuns` / `causeLine`):
    - `request-cost` from steady p50, with 4 of 5 head runs above base;
    - `request-cost` from steady p95;
    - no `request-cost` with only 3 of 5 above;
    - `stall`, with 4 of 5 above;
    - over pooled files: 7 of 8 above gives `stall`, 6 of 8 gives `none`;
    - `none`;
    - `moreNeeded` true with 5 runs, and false with 8 runs at the same ratio;
    - one `K4_CAUSE` line;
    - refusals: files of other commits, a file that is no K4 result, a run without `steady`, no files.
  - **The phases of `latencyBy`** (`tools/rehearse/test/latency.test.ts`):
    - `phaseOf` borders: the switch lasts until build B answers, and it wins where it overlaps `online`;
    - `latencyBy` gives per-phase, per-operation and per-build summaries, a `none` build for a failed request, the marks in seconds, and steady pooled from before and after;
    - a live `createLoad` with `phase()` calls: the phases add up to the total and build B shows in the switch.
- **`autobuild/reports/TPERFS04a-k4.json` holds 5 runs of each commit, each with `phases`.** It came from `K4_STEP=TPERFS04a node tools/kpi/k4-compare.mjs --base 42269c6 --head 70afa92 --rounds 5 --head-harness --out autobuild/reports/TPERFS04a-k4.json`, which exited 0 and printed `K4 p95 vs 42269c6: head median 389 ms, base median 294 ms; at level (limit 600 ms); 0.6 s met`. The commits are `42269c6aa450daec822ab462c30e89f98496e613` and `70afa92e9d249d14bf1cb6ae9a1ea0e910fea271`. Every run has `phases` (before, switch, online, after) and `steady`. Every run had 0 failed requests and met K4's target.
- **`autobuild/reports/TPERFS04a-cause.json`.**
  - `--cause` on `TPERFS04a-k4.json` alone printed `K4_CAUSE {"cause":"none","medians":{"base":{"steadyP50Ms":21,"steadyP95Ms":95,"totalP95Ms":294},"head":{"steadyP50Ms":20,"steadyP95Ms":91,"totalP95Ms":389}},"runs":{"base":5,"head":5},"moreNeeded":true}`. 389 is above 1.2 x 294.
  - So I ran 3 more rounds into `TPERFS04a-k4-more.json` (exit 0; head median 57 ms, base median 58 ms, at level).
  - `node tools/kpi/k4-compare.mjs --cause autobuild/reports/TPERFS04a-k4.json autobuild/reports/TPERFS04a-k4-more.json` printed `K4_CAUSE {"cause":"none","medians":{"base":{"steadyP50Ms":20,"steadyP95Ms":91,"totalP95Ms":282.5},"head":{"steadyP50Ms":20,"steadyP95Ms":82,"totalP95Ms":305}},"runs":{"base":8,"head":8},"moreNeeded":false}`.
  - The cause file holds exactly that `cause`, `medians` and `runs`, plus `where`, `evidence` and `repair`.

  **The rule applied, run by run.** Each run is [steady p50, steady p95, total p95] in ms.

  | Run | Base | Head |
  | --- | --- | --- |
  | 1 | [21, 100, 339] | [22, 91, 501] |
  | 2 | [21, 149, 384] | [22, 125, 389] |
  | 3 | [22, 91, 294] | [20, 141, 368] |
  | 4 | [20, 91, 288] | [20, 86, 402] |
  | 5 | [20, 95, 277] | [20, 78, 242] |
  | 6 (second file) | [13, 31, 43] | [13, 35, 62] |
  | 7 (second file) | [14, 38, 58] | [13, 32, 57] |
  | 8 (second file) | [13, 40, 70] | [13, 29, 48] |

  With n = 8, a rule needs at least 7 head runs above the base median.
  - **request-cost from steady p50:** head median 20 / base median 20 = 1.00 (needs 1.2). Head runs above 20: 22, 22, so 2 of 8.
  - **request-cost from steady p95:** head median 82 / base median 91 = 0.90 (needs 1.3). Head runs above 91: 125, 141, so 2 of 8.
  - **stall:** head median 305 / base median 282.5 = 1.08 (needs 1.5). Head runs above 282.5: 501, 389, 368, 402, so 4 of 8.
  - **Result: `none`.** `moreNeeded` is false: 305 is not above 1.2 x 282.5 = 339, and there are 8 runs of each tree.

  **Where the time goes.** These are medians of the per-run phase p95 over all 16 runs, base against head:
  - before: 376 against 444 ms;
  - switch: 602 against 577.5 ms;
  - online: 119.5 against 212.5 ms;
  - after: 37 against 36 ms.

  K4's total p95 comes from the switch phase (the migration, build B made beside the running API, the switch) and the before phase (Chromium starting while the load warms up). Both trees are equally slow there. The only gap is the online phase in the first file (5 of 5 head runs, every operation, build B). It does not appear in the second file (25 to 30 ms on both trees). It is below every threshold of the rule and is not what K4's p95 is made of.

  The machine sets the level, not the code. Before the container restart both trees read 242 to 501 ms; after it both read 43 to 70 ms. The 1,402 ms of 11 December was a single run. No suspect file shows in the numbers, so none was profiled, and the `repair` says TPERFS04b changes no product code.
- **`git worktree list` shows this repository only, and no rehearsal is running.** It prints only `/home/user/System_infra  7f29831d [claude/final-build-tperf]`. `/tmp/k4-*` is gone, and `ps aux | grep -E "rehearse|worker.ts"` finds nothing.
- **`docs/DECISIONS.md` ends with my `- TPERFS04a:` lines.** There are four: the cause and the medians, the limit rule, the phase borders and steady, and the cause-rule counting and refusals.

## What was reused (rule 14)

The tool is small glue, so I did not search for a package. It follows `tools/kpi/k3-compare.mjs`:
- the worktree outside the repository with its own install and the `@erp/db` resolve check;
- the alternating runs, the result file, the log row, the refusals and the clean-up.

It reuses `parseResult` and `k4Reading`/`MIN_REQUESTS` of `tools/kpi/k4.mjs`, `logRow` and `stepTag` of `tools/kpi/k3.mjs`, `percentiles` of `tools/rehearse/load.mjs`, and Node's `os.loadavg`. No dependency was added.

## Deviations

- **A run also carries `steady`.** A run is `{ p50Ms, p95Ms, maxMs, total, failed, targetMet, phases, steady }`. `steady` is the p50/p95/max/count of the before and after requests pooled together. The pooled percentiles cannot be rebuilt from the per-phase summaries, and the cause rule needs them. `latencyBy` also has `marks` (phase start times in seconds) and `steady` beside `phases`.
- **Phase borders** (recorded in DECISIONS):
  - a request belongs to the phase in which it was issued;
  - `switch` wins where it overlaps the online steps; in these runs build B first answered about 0.4 s after `db:online` started;
  - `online` includes the checks after `db:online` (the same span as `online.ms`).
- **Paths.** `--out` is taken relative to the repository root; `--cause` files relative to the current directory.
- **The two files ran on different machine states.** The container was restarted between the first file and the second. The first second-file attempt was lost after 3 runs; I ran it again in full. Each file is internally fair (alternating runs), but the pooled medians mix two levels of machine speed. Both files read the same verdict on their own: "at level", 0.6 s met.
- **KPI_LOG rows.** The tool appended two `K4 p95` rows, one per comparison. The lost attempt wrote none.

## Skipped

None. No account, key or live service is needed. No screen was built and nothing is added to `autobuild/UI_DEFERRED.md`.
