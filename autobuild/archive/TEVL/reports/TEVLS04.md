STATUS: DONE

# TEVLS04 · Runs: runner, summary, run rows and result files; KE1 suite test

## Done when

- `pnpm verify` exits 0 — ran in the background (pg started first); log ends
  `Test Files 901 passed | 17 skipped (918)`, `Tests 32568 passed | 30 skipped`,
  `verify: pnpm test ok in 863.9 s`, `verify: ok in 864.1 s`, exit 0.
- `pnpm test packages/ai-evals/test/suite.test.ts packages/ai-evals/test/runner.test.ts packages/ai-evals/test/files.test.ts`
  → `Test Files 3 passed (3)`, `Tests 19 passed (19)`. With `--reporter=verbose` the suite test
  prints `KE1: 20 scenarios in 45 ms (limit 30000 ms)`. It asserts 20 rows, no error rows, every row
  passed, and elapsed ≤ 30 000 ms, and it has its own 60 s timeout.
- `grep -q '^- TEVLS04:.*conversation replay' docs/DECISIONS.md` → exit 0. The line also gives
  the exact field names of the run file and the transcripts file.
- `THIRD_PARTY.md` has one row for each ported file: `src/run/rows.ts` (from `run/store.ts`), `src/run/runner.ts`,
  `src/run/summary.ts`, `src/testing/rows.ts` and `test/runner.test.ts` (from `run/runner.db.test.ts`).
  Each row has the source URL and branch, commit 5e75fe36…, licence "owner's own code" and the changes.
  `src/run/files.ts` is new code, so it has no row.
- `pnpm --filter @erp/ai-evals typecheck` passes, and `biome check packages/ai-evals` reports no errors.

## What was built

- `packages/ai-evals/src/run/rows.ts`: `ResultRow`, `ErrorRow`, `TranscriptFile`, `RunResult`, `rowKey`.
- `packages/ai-evals/src/run/runner.ts`: `runSuite(...)` with:
  - a worker pool of `concurrency` conversations;
  - one ceiling per attempt (`AbortSignal.timeout`, combined with `signal`), raced against work that hangs;
  - a replay from the start after a `serving` or `judge` failure, up to `retries` times, with no waiting;
  - an `ErrorRow` for every other failure and for the last replay;
  - after a config failure, the conversations not yet started become `config` error rows with `attempts: 0`;
  - an `EvalConfigError` for a live run with a port whose label starts with `stand-in`, and for options out of range;
  - progress events `result`, `replay` and `error`.
- `packages/ai-evals/src/run/summary.ts`: `summarizeRun({ rows, errors, rubric, expected? })`,
  `aggregateScenarios(rows, rubric)` and `quantile`.
- `packages/ai-evals/src/run/files.ts`: `writeRunFiles(dir, result, { task, date })`, `readRunFile` (zod),
  `readTranscriptsFile`, `modelResults` and `runFileSchema`. It redacts the values of secret-named
  environment variables and refuses a task name that would leave the folder.
- `packages/ai-evals/src/testing/rows.ts`: `rowWith`.
- The new names are exported from `src/index.ts`; `rowWith` is also exported from `src/testing/index.ts`.
- Tests: `test/runner.test.ts` (14 cases), `test/files.test.ts` (4 cases) and `test/suite.test.ts` (KE1).

Reuse (rule 15): the runner uses `runConversation`, `createCustomerSimulator`, `runChecks`/`GENERIC_CHECKS`,
`judge`, `gradeConversation`, `failureClass`/`failureMessage`, the stand-in ports, `scriptedBot` and the
demo world of TEVLS01–TEVLS03b. None of them was copied again. This is recorded as a DECISIONS line.
Rule 14: no search was made. This is platform-specific port and glue code, and zod and `ai` were already installed.

## Deviations

- `RunResult` also carries `repeats`, because the file's `results[].repeats` needs it.
- `ResultRow` and `ErrorRow` have a few more fields than the brief lists:
  - `ResultRow`: channel, facts, outcome, handoff, per-answer `replyLatencyMs`, `replays`.
  - `ErrorRow`: `attempts`, `at`, `durationMs`.
  Repetitions count from 1, as `runConversation`'s `rep` does.
- In `results`, `tokensIn`/`tokensOut` are the bot's input and output tokens. `safety` is null when no
  check of group `safety` ran. `effort` and `cost` are null, because this package knows neither.
- The transcripts file holds `{ scenarioId, rep, transcript, row }` per conversation. This is the
  source's `TranscriptFile`.
- `runId` defaults to `crypto.randomUUID()`. The package may not import `newId()` from `@erp/db`,
  so a live caller passes its own `runId`.
- The source stopped the whole run after a config error and set a `fatal` field. Here that stop
  becomes `config` error rows with 0 attempts, so `RunResult` and the file keep the shape the brief gives.
- All of these are recorded in `docs/DECISIONS.md`.

## Skipped

- None. No live model call is in scope; the `--live` command is TEVL2.

## UI deferred

- None. This step has no screen.
