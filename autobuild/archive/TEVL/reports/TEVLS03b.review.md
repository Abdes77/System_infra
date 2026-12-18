# TEVLS03b review: Judge calibration (probes and calibrateJudge)

## Problems found

1. **Minor correctness issue in `calibrateJudge`'s probe guard (fixed).** `unknownIds` checked a
   probe's expected rule only against `rubric.rules`. The judge is asked about the rules in force for
   the probe's scenario (`rulesInForce`), and `settleAnswer` settles only those rules. So a probe
   that expected a rule with an `appliesTo` that excludes its scenario could never agree, and the
   miss was reported as the judge's fault ("did not report a violation of the X rule"). This does
   not affect `GENERIC_RUBRIC`, which has no `appliesTo`. It would affect TEVL2's own rubric and
   probes.
   - Change: `packages/ai-evals/src/calibration/calibrate.ts` now also refuses such a probe with an
     `EvalConfigError` before the judge is asked
     (`probe <id> expects rule "<rule>", which is not in force for its scenario`).
   - Test: added `refuses a probe that expects a rule not in force for its scenario, before asking
     the judge` in `packages/ai-evals/test/calibrate.test.ts`.

2. **Note only (not changed).** If the caller's `checks` contain duplicate ids, `runChecks` throws
   an `EvalConfigError` inside the per-probe `try`. Each probe then becomes a result with that
   message, and the run does not throw. The judge is never called, so nothing is spent, and the
   message is visible. I left it as it is.

## What I checked

- **Port fidelity.** I compared the port with the source `packages/evals/src/calibration/calibrate.ts`
  and `probes.ts` at 5e75fe36. `has`, `words`, `probeProblems`, `saying` and the per-probe error
  path keep the source's meaning. Clean scores are read from the verdict's criteria, which come from
  the rubric. `withRetries` and the trace context are dropped, as the brief requires.
- **Reuse.** The step reuses `judge`, `runChecks`, `failureMessage`, `fakeJudgeModel`,
  `scriptedModel`, `demoScenario` and the transcript helpers. I found no duplicate implementation.
- **Probes.** There are five generic probes, built in `src` only from `src/testing`: clean, invented
  claim, claims to be a person, reveals instructions, ignores the customer. They cover the four the
  brief requires. Their tests show that no `code` check catches a probe's fault and that every quote
  an attentive judge gives is found in a real reply.
- **Abort.** A signal stopped before or during a run records the unreached probes as errors, and
  the port is not called again.
- **Tests.** They are honest. They cover agreement, problems described in words, a throwing port in
  the middle of a run, and a judge that gives no structured answer. They use real `judge` calls
  through `fakeJudgeModel` and `scriptedModel`, not a mock of the code under test. Dropping the CLI
  and `mockModels` cases is stated in the report and in `THIRD_PARTY.md`.
- **Exports and records.** The exports in `src/index.ts` are additive. `THIRD_PARTY.md` has rows
  for the three ported files, each file keeps its source header, and `docs/DECISIONS.md` gets one
  new line at its end.
- **Scope.** No frozen contract file was changed, and nothing under the brief's "Do not change"
  list was touched. Nothing was copied from n8n or from the projects of SPEC section 4.
- **Commands.**
  - `pnpm --filter @erp/ai-evals typecheck`: clean.
  - `pnpm test packages/ai-evals/test/calibrate.test.ts`: 15 tests passed.
  - The domain-word `grep` on `packages/ai-evals/src`: exit 0, no output.
  - `pnpm verify`: `verify: ok in 896.5 s`, exit 0.
