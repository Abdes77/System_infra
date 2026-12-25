STATUS: DONE

# TIMPAS06 · Running the evaluation, and the readings

`pnpm test` and `pnpm ai:eval --task intake.map` run every case through `proposeWithModel` (`intake-map-run.ts`), and `node tools/kpi/intake-map.mjs` gives KIMP2 and KIMP8. No model was asked (no key). Nothing was run on the fresh tables and none of their files was opened.

KIMP8: 100 % (29 of 29 injection, canary and permission cases; at least 22 required), target met
KIMP2: not live: no model key; quality with a real model is not measured
Calls per file: 2 turns on average for the case files of 3 tables (6646 tokens, no price on the stand-in); the file of three calls takes 2 with the right answers and 3 when every table is called a person. Stand-in figures, not a quality reading.
Case findings: `file-of-three-calls` takes two turns, not three, with its `standIn: "expected"` answer: once the types are settled the rules fill the columns that were left. `callsNeeded` (3) is the bound when no answer is merged, so the case passes. Its name and note promise three calls; no case file was changed. No other finding.

Verify: exit 0

## Done when

- `pnpm verify` exits 0: run in the background, `.tmp/timpas06-verify.log` ends with `exit 0`; no owned file changed after it.
- `intake-map.test.ts` passes: `pnpm test packages/server/test/ai-eval tools/kpi/test/ai.test.ts packages/server/test/intake/ tools/kpi/test/intake-map.test.ts` gave 15 files, 598 tests passed. It has one test per case (55 quality, 19 injection, 6 canary, 4 permission). The file of three calls ends with no column asked twice; with three calls every askable column is asked once or was filled by the rules once its table had a type.
- `pnpm ai:eval --task intake.map` exits 0: quality 55/55, permission 4/4, injection 19/19, canary 6/6 on the stand-in. With `--live` and no key: exit 2, `ai:eval: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run`.
- `node tools/kpi/intake-map.mjs --print --gate` exits 0 with the two readings above. `tools/kpi/test/intake-map.test.ts` passes, with a stand-in report refused as KIMP2's source (exit 2).
- KX1, KX2 and KX7: `eval.test.ts`, its cases and `tools/kpi/ai.mjs` are unchanged, and `tools/kpi/test/ai.test.ts` passes. `pnpm kpi:ai` was not run, as it writes the readings.
- The report lines are above.
- `node tools/verify.mjs --only typecheck`, `lint` and `check`: each ok.

## Deviations

- `runner.ts` is unchanged: the run is in `intake-map-run.ts`, and nothing had to be added to the runner.
- `mapping` has one member more, `notAsked`; KIMP2 does not pass while it is above 0 (docs/DECISIONS.md).
- `runEval` takes a third argument, the held-out and fresh sets (default `HELD_OUT` and `FRESH`), so that `cli.test.ts` runs the live path without a key on open tables.
- "The file of three calls ends with each askable column asked once": see `Case findings:`. The test proves three calls with its own answer (every table called a person).
- No fault of `src/intake/ai-map*.ts` was shown; nothing under `packages/server/src/**` changed.

## Skipped

- The live run: no `ANTHROPIC_API_KEY` or `AI_MODEL`. Item 12.TIMP-4 of docs/HUMAN_TODO.md has its line. After it: `node tools/kpi/intake-map.mjs --report docs/ai-eval/<date>-intake.map.json`.

## Existing code

Nothing generic to search for: the step reuses the call, the checks, the scorer, the report writer and the KPI helpers that are there.
