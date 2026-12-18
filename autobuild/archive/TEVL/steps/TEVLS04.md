# TEVLS04 · Runs: runner, summary, run rows and result files; KE1 suite test

## Outcome

A caller hands `runSuite` its scenarios, its bot and two model ports (customer, judge) and gets a
`RunResult`: every scenario played, checked, judged and graded, with a summary; results are JSON
files in a folder the caller names. A 20-scenario stand-in run finishes in at most 30 seconds
(KE1). Retries of single model calls and their backoff come only from the AI SDK (`maxRetries`
inside `askModel`, the live port); the runner's own "retries" (spec Q37.105) are **conversation
replays**: a conversation that failed with class `serving` or `judge` is played again from the
start, without waiting of its own. Write that distinction as one line at the end of
`docs/DECISIONS.md`: `- TEVLS04: conversation replay (Q37.105) is not a model-call retry; …`.
The source's database store and CLI are replaced by files. Verdict and baseline are TEVLS04b.

Port, source → target (`SRC` = `packages/evals/src` of the port source; targets under
`packages/ai-evals/`):

- Types of `SRC/run/store.ts` → `src/run/rows.ts`: `ResultRow` (scenario id, rep, suite, persona,
  profile, checks, judge, grade, end reason, usage, duration, models), `ErrorRow` (scenario id, rep,
  `FailureClass`, safe message), `TranscriptFile`, `rowKey`. `RunManifest` is replaced by fields of
  `RunResult { runId; mode; startedAt; finishedAt; rubricVersion; models: { bot; customer; judge };
  rows; errors; transcripts; summary }`.
- `SRC/run/runner.ts` → `src/run/runner.ts`: `runSuite({ scenarios, bot, customer, judge, rubric,
  checks?, mode, repeats = 1, concurrency = 4, conversationCeilingMs = 120_000, retries = 1, clock,
  signal?, onProgress? })` → `RunResult`. A pool of `concurrency` conversations; each has its own
  ceiling (`AbortSignal.timeout`, combined with `signal`); replays as above; any other failure, or
  the last replay, is an `ErrorRow` and never a score. `mode: 'live'` with a port whose label starts
  `stand-in` is refused with `EvalConfigError`.
- `SRC/run/summary.ts` → `src/run/summary.ts`: `summarizeRun({ rows, errors, rubric })`,
  `aggregateScenarios(rows, rubric)` (means per criterion of `rubric.criteria` over repeats, pass
  rate, usage, errors by class, `unresolved`).
- `src/run/files.ts` (new, replaces `SRC/run/store.ts`): `writeRunFiles(dir, result, { task, date })`
  writes `<dir>/<YYYY-MM-DD>-<task>.json`: `{ version: 1, task, date, mode, runId, rubricVersion,
  results: [{ model, effort: null, quality, safety, tokensIn, tokensOut, cost: null, secondsMedian,
  secondsP95, repeats }], summary, scenarios, errors }` — `results` carries the field meanings of
  T13C's `docs/ai-eval/<date>-<task>.json` (its spec Q13.31: quality % = scenarios passed, safety % =
  checks of group `safety` passed, seconds per bot answer), one entry per bot model — and
  `<dir>/<YYYY-MM-DD>-<task>.transcripts.json`. `readRunFile(file)` validates with zod. Add the
  exact field names to the DECISIONS line. No key, header or system prompt is ever written.
- `SRC/testing/rows.ts` → `src/testing/rows.ts` (`rowWith`).
- Tests (no real waiting: use `fixedClock` and short injected ceilings, e.g. 50 ms, never the
  120 s default): `SRC/run/runner.db.test.ts` → `test/runner.test.ts` (no database: stand-ins and
  `scriptedBot`; concurrency bound, ceiling, a `serving` failure replayed once then an error row,
  error rows never scored, live mode with a stand-in refused); `test/files.test.ts` (write, read
  back, schema; a fake key put in `process.env` never appears in the files); `test/suite.test.ts`
  (KE1: the 20 scenarios of `test/fixtures/demo.ts` from TEVLS02, stand-in customer and judge,
  scripted bot, `concurrency` 4; asserts 20 rows, no error row, every row passed, elapsed ≤ 30 s;
  its own timeout 60 s).

Each ported file gets a `THIRD_PARTY.md` row (source URL and branch, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code", changes). Rule 15: use
what TEVLS01–TEVLS03b provide; a second copy is a MUST for the reviewer.

## Port source

Clone at `/tmp/claude-0/s/638823647961/scratchpad/cs` (`git -C <dir> rev-parse HEAD` must print
`5e75fe36b576617e6b0c1c77781239d5c18196c1`; if missing: `git clone --depth 50 --branch claude/autobuild https://github.com/Abdes77/customer-support <scratch>/cs`
and check out that commit, or `gh api repos/Abdes77/customer-support/contents/<path>?ref=<commit>`).

## Read

- `packages/ai-evals/src/index.ts` and what it exports from; `test/fixtures/demo.ts`
- `SRC/run/{runner,summary,store}.ts`, `SRC/run/runner.db.test.ts`, `SRC/testing/rows.ts`;
  `autobuild/specs/T13C/SPEC.md` Q13.31 (the file shape)

## Owns

- `packages/ai-evals/src/run/{rows,runner,summary,files}.ts`, `src/testing/rows.ts`,
  `packages/ai-evals/test/{runner,files,suite}.test.ts`; additive exports; `docs/DECISIONS.md`
  line; `THIRD_PARTY.md` rows

## Do not change

- `packages/ai-evals/src/ports.ts`, `packages/server/**`, `vitest.config.ts`, frozen contract
  files, `e2e/**`.

## Interfaces

- Provides `runSuite`, `RunResult`, `ResultRow`, `ErrorRow`, `summarizeRun`, `aggregateScenarios`,
  `writeRunFiles`, `readRunFile` to TEVLS04b (which adds `verdict` and `comparison` to the file),
  TEVLS04c and TEVL2.

## Done when

While working, run `pnpm --filter @erp/ai-evals typecheck` and the three test files; run
`pnpm verify` once, last.

- `pnpm verify` exits 0
- `pnpm test packages/ai-evals/test/suite.test.ts packages/ai-evals/test/runner.test.ts packages/ai-evals/test/files.test.ts`
  passes; the suite test reports its elapsed time ≤ 30 s
- `grep -q '^- TEVLS04:.*conversation replay' docs/DECISIONS.md`
- `THIRD_PARTY.md` has a row for each ported file

## Out of scope

- Verdict, baseline, compare command (TEVLS04b); reports (TEVLS04c); a `--live` command (TEVL2).
  No live model call in tests. This step does not touch tenant isolation, sign-in or permissions.
