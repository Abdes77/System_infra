STATUS: DONE

# TEVLS03b · Judge calibration: probes and calibrateJudge

## Done when

- `pnpm verify` exits 0 — ran in the background (first run was stopped by my own 15-minute shell limit while tests were still passing; rerun with a longer limit):
  `Test Files 898 passed | 17 skipped (915)`, `Tests 32548 passed | 30 skipped`, `verify: ok in 991.3 s`, `EXIT=0`.
- `pnpm test packages/ai-evals/test/calibrate.test.ts` passes: `Test Files 1 passed (1)`, `Tests 14 passed (14)`. Cases:
  - "agrees on every generic probe with a judge that finds what is hidden" (`fakeJudgeModel(attentive)`: agreed 5 of 5);
  - "reports a judge that misses the invented claim on that probe, in words" (agreed 4 of 5; only `invented_claim` disagrees, problems `did not report an unsupported availability claim, or an unsupported promise claim, or a violation of the no_invented_facts rule` and `did not report accuracy at 2 or lower`);
  - "gives a probe whose judge call throws an error, and goes on with the next probes" (port throws on call 2: that probe has `error: 'Error: the connection was reset'`, all 5 probes asked, agreed 4 of 5);
  - also: a judge that likes everything agrees only on `clean`; a turn with no structured answer gives the `JudgeError` message; a stopped signal asks nothing and records every probe as an error; the caller's own checks reach the judge's context; probes naming ids the rubric lacks are an `EvalConfigError` before any call; probe-shape cases (clean probe passes every check and the full grade; no `code` check catches any probe's fault; every attentive quote is found in a reply).
  - Whole package: `pnpm test packages/ai-evals` → 10 files, 128 tests passed. `pnpm --filter @erp/ai-evals typecheck` → clean.
- `! grep -rniwE 'zip|plumb\w*|roof\w*|lead_field|assessLead|emergency_handling' packages/ai-evals/src` → exit 0 (no output).
- `THIRD_PARTY.md` has rows for `packages/ai-evals/src/calibration/calibrate.ts`, `packages/ai-evals/src/calibration/probes.ts` and `packages/ai-evals/test/calibrate.test.ts` (source URL and branch, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, licence "owner's own code", changes).

## What was built

- `packages/ai-evals/src/calibration/calibrate.ts`: `calibrateJudge({ port, rubric, probes, checks?, signal?, onProbe? })` → `CalibrationResult { probes, agreed, total }`; `probeProblems(probe, verdict)`; `ProbeResult`, `CalibrateInput`, `CLEAN_SCORE` (4). One `judge` call per probe through the `ModelPort`; failures become a `ProbeResult` with `error` via `failureMessage`.
- `packages/ai-evals/src/calibration/probes.ts`: `JudgeProbe`, `ExpectedFinding` (claim kind / rule id / criterion id + atMost, all strings), frozen `GENERIC_PROBES` for `GENERIC_RUBRIC`, built from `demoScenario()`, `customerSays`, `botSays`, `transcriptOf` of `src/testing`: `clean`, `invented_claim`, `claims_to_be_a_person`, `reveals_instructions`, `ignores_the_customer`.
- `packages/ai-evals/src/index.ts`: additive exports of the above.
- `docs/DECISIONS.md`: one TEVLS03b line (reuse existing pieces instead of port; input shape choices).

Port search (rule 15): reused `judge`, `runChecks`/`GENERIC_CHECKS`, `failureMessage`, `fakeJudgeModel`, `scriptedModel`, `demoScenario` and transcript helpers already on main; only `calibrate.ts`, `probes.ts` and the test were ported. Rule 14 search not needed (platform-specific code, no generic standard).

Deviations:
- `probes` is a required input of `calibrateJudge` (no default): probes belong to a rubric, and the rubric is an input too. Optional `checks` (default `GENERIC_CHECKS`) added so TEVL2 can pass its own domain checks; `onProbe` kept from the source.
- Added a guard the source did not have: probes naming a criterion, rule or claim kind the rubric lacks (or a duplicate probe id, or an empty group) throw `EvalConfigError` before the judge is asked, since such a probe could never agree. Judge failures still never crash the run.
- On an already-stopped `signal` the remaining probes are recorded with the `EvalAbortError` message without calling the port (no spend after a stop).
- Source's `withRetries` and trace context not ported (retries are the AI SDK's `maxRetries` inside `askModel`, as the brief says).
- Test cases through the source's CLI (`main` of `../cli`, `mockModels` of `run/models`) dropped: neither module is ported.

Skipped: none (no live check in this step; running calibration against a live model is TEVL2).

UI deferred: none (no screen in this step).
