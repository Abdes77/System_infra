# TEVLS03b · Judge calibration: probes and calibrateJudge

## Outcome

Before a judge-graded score is acted on, the judge can be measured against hand-made transcripts
whose faults are known: `calibrateJudge` runs the judge over probes and says, per probe, whether
its verdict is what a person would give. The machinery is ported; the probes shipped with the
package are generic (TEVL2 brings the inbox's). The judge is called through the `ModelPort`
(live: the platform adapter `askModel`); retries of a failed model call are the AI SDK's
`maxRetries` inside `askModel`, so the source's `withRetries` in `calibrate.ts` is not ported.

Port, source → target (`SRC` = `packages/evals/src` of the port source; targets under
`packages/ai-evals/`):

- `SRC/calibration/calibrate.ts` → `src/calibration/calibrate.ts`: `calibrateJudge({ port, rubric,
  probes, signal })` → `CalibrationResult { probes, agreed, total }`, `probeProblems(probe, verdict)`
  over the TEVLS03 types (findings by criterion id, rule id, claim kind); a probe whose judge call
  fails is a `ProbeResult` with `error` (via `failureMessage`), never a crash.
- `SRC/calibration/probes.ts` → `src/calibration/probes.ts`: the `JudgeProbe` and `ExpectedFinding`
  types and `GENERIC_PROBES`: at least four probes for `GENERIC_RUBRIC`, each a hand-made
  transcript built in `src` from `demoScenario()` and `customerSays`/`botSays` of `src/testing`
  (TEVLS01) — not from `test/fixtures/demo.ts`, which `src` cannot import: a clean conversation, an
  invented claim, a rule violation, a low-scoring unhelpful reply.
- Tests: `SRC/calibration/calibrate.test.ts` → `test/calibrate.test.ts`: keep the cases about
  agreement, problems in words, a judge error per probe, and a fake judge that agrees and one that
  does not (`fakeJudgeModel` of `src/testing/verdicts.ts`, TEVLS03). Drop the cases that import
  `main` from `../cli` and `mockModels` from `run/models` (neither is ported); say so in the report.

Each ported file gets a `THIRD_PARTY.md` row (source URL and branch, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code", changes).

## Port source

Clone at `/tmp/claude-0/s/638823647961/scratchpad/cs` (`git -C <dir> rev-parse HEAD` must print
`5e75fe36b576617e6b0c1c77781239d5c18196c1`; if missing: `git clone --depth 50 --branch claude/autobuild https://github.com/Abdes77/customer-support <scratch>/cs`
and check out that commit, or `gh api repos/Abdes77/customer-support/contents/<path>?ref=<commit>`).

## Read

- `packages/ai-evals/src/grade/{types,judge,rubric}.ts`, `src/testing/*`, `src/errors.ts`
- `SRC/calibration/calibrate.ts`, `SRC/calibration/probes.ts` (shape only; its content is
  home-services), `SRC/calibration/calibrate.test.ts`

## Owns

- `packages/ai-evals/src/calibration/**`, `packages/ai-evals/test/calibrate.test.ts`; additive
  exports in `src/index.ts`; `THIRD_PARTY.md` rows

## Do not change

- `packages/ai-evals/src/ports.ts`, `test/judge.test.ts`, `test/score.test.ts`, `packages/server/**`,
  `vitest.config.ts`, frozen contract files, `e2e/**`.

## Interfaces

- Provides `calibrateJudge`, `probeProblems`, `GENERIC_PROBES`, `JudgeProbe` (TEVL2 adds its own probes).

## Done when

While working, run `pnpm --filter @erp/ai-evals typecheck` and the test file; run `pnpm verify` once, last.

- `pnpm verify` exits 0
- `pnpm test packages/ai-evals/test/calibrate.test.ts` passes: an agreeing fake judge agrees on every
  generic probe, a judge that misses the invented claim is reported on that probe in words, a
  throwing port gives a probe error and the run goes on
- `! grep -rniwE 'zip|plumb\w*|roof\w*|lead_field|assessLead|emergency_handling' packages/ai-evals/src` exits 0
- `THIRD_PARTY.md` has rows for `src/calibration/calibrate.ts`, `src/calibration/probes.ts` and the test

## Out of scope

- Running a calibration against a live model (TEVL2). This step does not touch tenant isolation,
  sign-in or permissions.
