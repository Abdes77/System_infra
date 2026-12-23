STATUS: DONE

## Done when

1. `pnpm accept:run --only verify,test:e2e,check:selftest --strict` exit 0 (run in the background; it wrote `docs/acceptance/suites.json`):
   `pass 818.6 s verify`, `pass 2045.5 s test:e2e` (184 passed, 0 failed, 0 flaky, 0 skipped), `pass 22.2 s check:selftest`, then `EXIT 0`.
2. KE1: `s=$(date +%s); pnpm test packages/ai-evals; echo $(( $(date +%s) - s ))` printed 6 (seconds in all; vitest "Duration 4.00s"), 17 test files and 186 tests passed. `test/suite.test.ts` asserts its 20 scenarios finish within 30,000 ms and measured 50 ms (`KE1: 20 scenarios in 50 ms`). Target at most 30 s: met.
3. KE2: `pnpm test packages/ai-evals/test/baseline.test.ts` exit 0, 16 tests passed. An equal run gives exit code 0, and so do runs inside tolerance. A run worse beyond tolerance (overall score or one criterion) gives exit code 1, through `decideVerdict` and through `pnpm ai-evals compare` (`cli('compare', ...)` in the same test). Met.
4. Browser suite: `git diff --stat $(git merge-base origin/main HEAD) -- e2e` printed nothing (0 new tests). Met.
5. Reviews: `autobuild/reports/<id>.review.md` exist and are not empty for TEVLS01 (4353 bytes), 01b (2715), 02 (5419), 03 (4436), 03b (3532), 04 (3745), 04b (3397), 04c (3489), 05 (3787). The plan runs every review of this track on Opus (`autobuild/state.json` does not record the reviewer's model; step models are opus except 01b and 04c, built on sonnet). None ran on Fable and nothing is owed to Fable for this track.
6. `node tools/checks/findings.mjs --schema` exit 0 ("findings ok"). The only finding naming this track is F-29 (low, closed in TEVLS05); no finding of the track is open at high.
   KPI log: `node tools/checks/kpi-log.mjs KE1`, `KE2`, `KEB` each print "kpi-log ok" and exit 0. Three rows were added to `docs/KPI_LOG.md` (step `TEVLS06`, KPI in the third column, target and verdict in the note); `autobuild/kpi.json` untouched. All three targets are met.
7. Requirements (each proved by the file named):
   - Q37.100 Package: `packages/ai-evals/test/imports.test.ts` (imports of `src` only relative, no `@erp/server`/`@erp/db`, no env, no network; F-29) and `tools/checks/layout.mjs` with fixtures `tools/checks/fixtures/imports/ai-evals-db` and `ai-evals-server`.
   - Q37.101 Ports: `packages/ai-evals/test/ports.test.ts` (Clock, scripted model and bot, failure classes) and `ask-model-binding.test.ts` (ModelPort through the AI SDK); stand-ins `src/simulate/stand-in-customer.ts`, `src/grade/stand-in-judge.ts`.
   - Q37.102 Scenarios: `packages/ai-evals/test/scenarios.test.ts` (matrix and oracle, domain-free).
   - Q37.103 Simulation: `packages/ai-evals/test/customer.test.ts` and `conversation.test.ts` (simulated customer, turn limits, wall clock, transcript).
   - Q37.104 Grading: `packages/ai-evals/test/checks.test.ts`, `judge.test.ts`, `score.test.ts`.
   - Q37.105 Runs: `packages/ai-evals/test/runner.test.ts` (concurrency, ceiling, retries, replays), `verdict.test.ts`, `baseline.test.ts` (tolerances, KE2), `files.test.ts` (JSON files in the caller's folder).
   - Q37.106 Reports: `packages/ai-evals/test/report.test.ts` (Markdown and static HTML files).
   - Q37.107 Calibration: `packages/ai-evals/test/calibrate.test.ts` (probes and `calibrateJudge`).
   - Q37.108 Proof: `packages/ai-evals/test/suite.test.ts` (20-scenario stand-in run in 50 ms, limit 30 s) and the 186 tests of `pnpm test packages/ai-evals`; `THIRD_PARTY.md` rows for every ported file (lines 89 onward name `packages/ai-evals/src/...`). TEVLS07 still owes the documents.

Deviations: none. No code, test or protected file was changed. Written: `docs/KPI_LOG.md` (3 added lines), `docs/acceptance/suites.json` (by `accept:run`).

Skipped: nothing. No live model call was made (no model key exists), so no `docs/HUMAN_TODO.md` entry.

Notes for the reviewer: `docs/acceptance/suites.json` entries `verify`, `test:e2e` and `check:selftest` all read `pass`, exit 0, at 2026-12-18T01:50 to 02:24 UTC.
