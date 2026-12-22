# TADWS11 · `pnpm ai:eval --task ads.text` and KAD9

Covers Q41.315 (autobuild/SPEC.md).

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS11: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `tools/kpi/test/ads-text.test.ts`.
- Write the line `Verify: exit 0 in <s> s` in your report, with the counts of files and tests.
- A failing test is never `exit 0`. If a test this step cannot touch fails, run its file alone; if it
  passes alone, run the whole script again and name the test in the report. No test, limit,
  timeout or check is weakened, skipped or raised.
- **For the reviewer** (this replaces reviewer rule 4 as far as the full `pnpm verify` goes): if you change
  nothing but your report, do not run it. If you change only docs/DECISIONS.md or docs/research/**, run
  `node tools/verify.mjs --only check`. If you change anything else, run the step's "Done when" commands and then
  the script above once, at the very end.

Stop every process you started. Lint also checks the format of JSON files:
`pnpm exec biome check --write <your folders>`.

## Outcome

The evaluation runs from the command line, on the stand-in and live, and the KPI tool records KAD9: all texts inside the
limits, at least 95 % right at the first try, none with an error given out. No migration, procedure, job or screen; no call to an advertising platform's API, no account, no
real credential, no money. 

## Read

- autobuild/SPEC.md Q41.314, Q41.315, "KPIs of this track"
- packages/server/test/ai-eval/cli.ts, args.ts, cli.test.ts lines 1 to 185 (the runs of `chat` and `builder.propose`); packages/server/test/ai-eval/ads-text.test.ts, ads-text/{case,run,check,first-try}.ts
- tools/kpi/ai.mjs, suite.mjs, test/ai.test.ts, lib.mjs lines 43 to 82 (`readKpi` to `record`)

## Owns

- packages/server/test/ai-eval/ads-text/eval.ts (new), packages/server/test/ai-eval/ads-text-eval.test.ts (new)
- packages/server/test/ai-eval/cli.ts: one import and one early branch in `runEval`, directly after `if (!live) clearModelSettings();` and
  before `let cases = runnables(task);`, nothing else. It must stand before `runnables` (whose `loadCases` throws for `ads.text`) and before
  `seedEvalWorld()`; do not add the task to `runnables`, whose cases run in the other world
- tools/kpi/ads-text.mjs, tools/kpi/test/ads-text.test.ts (new); autobuild/kpi.json and docs/KPI_LOG.md through the tool
- repairs of a fault found here in `run.ts`, `check.ts` or packages/server/src/ai/ads-text/{index,repair}.ts, each with a
  test and a line under `Repaired elsewhere:` in the report ("none" otherwise); your reviewer reads those first
- docs/DECISIONS.md: `- TADWS11:` lines at the end of the section `## Final build, track TADW`

## Do not change

- packages/server/test/ai-eval/case.ts, checks.ts, runner.ts, world.ts, args.ts, cli-env.ts, eval.test.ts, cli.test.ts, builder.test.ts, world.test.ts; the cases and
  packages/server/test/ai-eval/ads-text/recorded/** ; tools/kpi/ai.mjs; packages/ads-text/** ; the prompt.

## Interfaces

- `eval.ts`: `runAdsTextEval(options, now, helpers)` with `helpers` = `buildRow`, `reportName`, `cellOverrides` handed over by
  `cli.ts` (only type imports from it: `EvalRunResult`, `EvalReport`, `ReportRow`, `RunRecord`). The three helpers are exported there today:
  `buildRow(cell, runs)`, `reportName(date, task)`, `cellOverrides(task, model, effort)`. It returns an `EvalRunResult`, the report in the shape of
  `cli.ts`; an unknown id in `caseIds` throws `ArgError` of `args.ts`, and `AI_TASK_OVERRIDES` is put back in a `finally`, both as `runEval` does. A quality brief passes when it is right at the first try.
  A failed guard makes the stand-in run exit 1; the first-try rate is printed and does not: `main` exits 1 when `failed` is not empty, so
  `failed` holds failed guards only, and a brief missed at the first try stands in `lines` and as `passed: false` in its `RunRecord`. Live it leaves out the
  `permission` cases and the `quality` cases with `firstTry: false`; injection and canary cases stay in, or the live safety
  figure of `TADW-1` would measure nothing (`- TADWS11:` line). Median and p95 seconds per call are in the report.
- `tools/kpi/ads-text.mjs`: the shape of `ai.mjs` (now with KX1, KX2 and KX7); reuse (builder rule 15) `brokenFiles` of `k2.mjs`, `logRow` and `stepTag` of
  `k3.mjs`, `record` and `writeReading` of `lib.mjs`, `runSuite` and `defaultRun` of `suite.mjs`; reads the titles and the `meta` of packages/server/test/ai-eval/ads-text.test.ts from vitest's
  JSON report. Entry `KAD9` in autobuild/kpi.json: `value` the first-try rate, `target`
  `lengths 100 %; first try >= 95 %; texts with an error 0`, `detail` with KAD9a, KAD9b ("recorded answers") and KAD9c, `pass`
  only when all three hold, all 60 briefs were read and no case is missing or failed. `--gate` exits 1 otherwise;
  `--gate-guards` exits 1 only when KAD9a, KAD9c or completeness fails (the gates of TADWS11 to TADWS13 use it only when
  the last round, TADWS09h, recorded `KAD9b missed:`; the entry then still says `pass: false`). A row in
  docs/KPI_LOG.md through `logRow`. Both `detail` and the note of that row say, at every run: "recorded answers; the prompt was tuned against these 60 briefs, so
  this may flatter it; the live run TADW-1 is the independent figure" (the gates of TADWS11 and TADWS13 look for "tuned against these 60 briefs"). Its test feeds it a report with a failing case, one with a missing case, one with a text
  in error, and a good one.

## Done when

- `pnpm test packages/server/test/ai-eval tools/kpi/test/ads-text.test.ts` passes; the evaluations of `chat`, `builder.propose` and `workflow.step` are unchanged
- `pnpm ai:eval --task ads.text` exits 0 on the stand-in; with `--stand-in-report --out .tmp/ads-text-report` it writes a report
- `node tools/kpi/ads-text.mjs --gate` exits 0 (or `--gate-guards`, when `KAD9b missed:` stands in a TADWS09 report) and
  `node tools/checks/kpi-log.mjs KAD9` finds the row; the entry and the row hold the note on the tuned prompt
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- last: the full `pnpm verify` as the gate note says

## Out of scope

- A live run (owner line `TADW-1`, written by TADWS14); a line in tools/accept/suites.json or package.json.
