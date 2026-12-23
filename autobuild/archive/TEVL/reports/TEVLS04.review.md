# TEVLS04 review

No changes needed.

What I checked:

- **Runner (`packages/ai-evals/src/run/runner.ts`):**
  - The worker pool is bounded by `concurrency`.
  - Each attempt gets its own ceiling (`AbortSignal.timeout`, combined with the caller's signal through `AbortSignal.any`). When the ceiling fires, the slot is given back to the pool.
  - Replays happen only for `serving` and `judge`, `played <= retries` times. They start again from the first turn at once, and stop when the run's signal is aborted.
  - Any other class, or the last replay, becomes an `ErrorRow`. Error rows never reach `rows` or the scores.
  - After a `config` error, the conversations not yet started become `attempts: 0` error rows.
  - A live run with any port labelled `stand-in…` is refused with `EvalConfigError` before anything is played.
  - Options out of range are refused.
  - The rows are built only from what TEVLS01–03b already provide (`runConversation`, `createCustomerSimulator`, `runChecks`, `judge`, `gradeConversation`, `failureClass`/`failureMessage`). There is no second copy (rule 15). I searched for duplicate summary or quantile code in the packages and found none.
- **Summary (`summary.ts`):** means per criterion of `rubric.criteria`, pass rate, usage, errors by class, `unresolved` (from `expected` plus the error rows), replays counted over rows and error rows, nearest-rank quantiles.
- **Files (`files.ts`):**
  - The file names are `<YYYY-MM-DD>-<task>.json` and `.transcripts.json`.
  - The task name is restricted, so a path like `../x` is refused.
  - The `results` fields follow the brief and the Q13.31 meanings: quality = scenarios passed, safety = checks of group `safety`, seconds per bot answer.
  - Both files are read back through zod schemas.
  - Values of environment variables named like keys are redacted. A system prompt or header is never part of a result.
- **Tests:**
  - I checked that the concurrency test is honest with a mutation. With the pool made unbounded, the "never more than the limit" test fails (peak > 3). I then restored the runner.
  - The ceiling, replay, judge-schema replay, `retries: 0`, harness, config-stop, stopped-run, live-with-stand-in and summary cases all assert real outcomes.
  - `files.test.ts` covers writing, reading back, schema refusal and the fake key put in `process.env`.
  - `suite.test.ts` is KE1: 20 demo scenarios, concurrency 4, 20 rows, no error, all passed, elapsed ≤ 30 s, its own timeout 60 s.
  - No test waits for real time: `fixedClock` is used and the hanging case has a 50 ms ceiling.
- **Brief and documents:** the `- TEVLS04: conversation replay …` line in `docs/DECISIONS.md` has the exact file field names. `THIRD_PARTY.md` has a row for each ported file (rows, runner, summary, testing/rows, runner.test). `files.ts`, `files.test.ts` and `suite.test.ts` are new, not ported. The added exports are additive.
- **Frozen files:** the step changed no frozen contract file and nothing under `ports.ts`, `packages/server/**`, `vitest.config.ts` or `e2e/**`.
- **Out of scope:** no live model call, no verdict or baseline, no UI.
- **Commands run:**
  - `pnpm --filter @erp/ai-evals typecheck` passed.
  - `pnpm test packages/ai-evals/test/suite.test.ts packages/ai-evals/test/runner.test.ts packages/ai-evals/test/files.test.ts` passed: 3 files, 19 tests.
  - `grep -q '^- TEVLS04:.*conversation replay' docs/DECISIONS.md` passed.
  - `pnpm verify` exited 0 (`verify: ok in 840.2 s`).

Minor note, not changed: `writeRunFiles` redacts by plain text substitution in the written JSON. An environment secret of 12 or more characters made only of digits or spaces could, in theory, match JSON structure. Real keys do not look like that, so I left it as built.
