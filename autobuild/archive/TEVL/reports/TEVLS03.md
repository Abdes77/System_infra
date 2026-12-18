STATUS: DONE

# TEVLS03: Grading (grade types, rule checks, rubric, judge, score, stand-in judge)

## Done when

- `pnpm verify` exits 0. The full run, in the background, printed `verify: pnpm test ok in 955.9 s`, `verify: ok in 956.1 s`, exit 0, with `Test Files 897 passed | 17 skipped (914)` and `Tests 32534 passed | 30 skipped`. An earlier run failed in one unrelated test: `packages/records/test/scope-index-review/implies.test.ts`, "over 4,000 generated rules", hit its 5 s vitest timeout while the machine was loaded. Run alone it passed (3/3). The next full run passed with no change in between. The run before that one was stopped by my own background time limit, not by a failure.
- `pnpm test packages/ai-evals/test/checks.test.ts packages/ai-evals/test/judge.test.ts packages/ai-evals/test/score.test.ts` gives `Test Files 3 passed (3)`, `Tests 47 passed (47)`. The tests use only stand-ins (`standInJudgeModel`), scripted ports (`scriptedModel`, `fakeJudgeModel`) and the `askModel` mock path. The only key access is `vi.stubEnv('ANTHROPIC_API_KEY', '')` in the two `askModel` cases, so no real key is read. `pnpm --filter @erp/ai-evals typecheck` is clean, and the whole package passes (`pnpm test packages/ai-evals`: 9 files, 114 tests).
- The four behaviours, each proven by a test:
  - A finding whose quote is not in the replies is discarded: judge.test "counts a violation only when its quote is really something the bot wrote" and "discards a claim whose quote is not in the replies, and words the customer wrote"; score.test "does not count a finding whose quote is not in the conversation".
  - A failed `code` check caps its criterion: score.test "counts a failed check as a compliance failure and caps the criterion" (`reply_length` caps `instruction_compliance` at 2).
  - A stand-in verdict never yields a score: score.test "has no scores…" and "a verdict of the stand-in judge yields no score, end to end". All scores are null, `overall` is null, and grading a live run with that verdict throws.
  - A malformed `object` is a `JudgeError`: judge.test "never turns an object outside the schema into a score" (scripted: a score of 7, a missing rule verdict, no object at all) and "turns a malformed object from askModel into a JudgeError" (the `askModel` mock fixture has `score: 'excellent'`).
- `! grep -rniwE 'zip|plumb\w*|roof\w*|lead_field|assessLead|emergency_handling' packages/ai-evals/src` exits 0. `grep -rn 'CRITERIA\b' packages/ai-evals/src` prints nothing (exit 1).
- `THIRD_PARTY.md` has 10 new rows: `src/grade/{types,checks,rubric,judge,score,stand-in-judge}.ts`, `src/testing/verdicts.ts` and `test/{checks,judge,score}.test.ts`. Each row gives the source URL and branch, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, the licence "owner's own code" and what changed. `rules.ts` is covered in the `rubric.ts` row.

## What was built

- `src/grade/types.ts`: `CriterionId`, `Criterion`, `Rubric`, `RubricRule`, `RuleInForce`, `Thresholds`, `CheckResult`, `CheckDefinition`, `JudgeResult`, `GradeFailure`, `ScenarioGrade` and their parts. Every map keyed by criterion is built from `rubric.criteria`.
- `src/grade/checks.ts`: `runChecks(scenario, transcript, checks = GENERIC_CHECKS)` and the 11 generic checks the brief lists. Duplicate check ids are an `EvalConfigError`.
- `src/grade/rubric.ts`: `defineRubric`, `GENERIC_RUBRIC`, `DEFAULT_THRESHOLDS`, `JUDGE_PROMPT_VERSION`, `rulesInForce`, `judgeSystemPrompt` and `floorOf`.
- `src/grade/judge.ts`:
  - `judgeAnswerSchema(rubric, rules?)` and `judgeContext`.
  - `judge({ port, rubric, scenario, transcript, checks, signal })`: one `turn` with `output` and the stand-in hints, then the `object` is checked with `safeParse`.
  - `quoteFound` and `settleAnswer`.
- `src/grade/score.ts`: `gradeConversation({ mode, checks, judge, rubric })`, with the source's caps (check 2, rule 3, claim 2), floors and pass score.
- `src/grade/stand-in-judge.ts`: `standInJudgeModel()`, whose model and label are `stand-in-judge-1`, so TEVLS04 can refuse a label starting with `stand-in`.
- `src/testing/verdicts.ts`: `verdictInput`, `verdictResponse` (a `ModelPortTurn`) and `fakeJudgeModel`.
- The new names are exported from `src/index.ts` and `src/testing/index.ts`; nothing was removed from either.

Rule 14/15: the TEVLS01 search is recorded in `docs/DECISIONS.md`; no library fits, so I did not search again. I reused the existing `ModelPort`, the `askModel` binding, the transcript helpers, `JudgeError`/`EvalAbortError`, `scriptedModel`, `HANDOFF_ACTION` and the demo scenario, so there is no second copy. These reuse lines are in DECISIONS.

## Deviations

- **Rubric fields the brief does not list (domain-free).**
  - `Criterion.floor?`: a criterion's own floor overrides `thresholds.floor`, so safety can need 4 while helpfulness needs 3, as in the source.
  - `Rubric.ruleCriterion` and `Rubric.claimCriterion`: which criterion a rule violation and an unsupported claim cap. These replace the source's fixed `setting_compliance` and `accuracy`.
  - `Rubric.claimKinds`: the enum of claim kinds in the answer.
  - `RubricRule.text` can also be a function of the scenario, so rules can be written from the profile's settings.
  - `Thresholds` has no `maxScenarioDrop`, because the brief lists only four fields.
- **`judgeContext` takes the rubric as a fourth argument**, because the rules in force come from it. `settleAnswer` also takes the rubric (and the rules in force).
- **The source's correction turn is replaced by the schema.** It asked again when a rule had no verdict. Now the answer schema requires a verdict for every rule in force, so a gap fails `safeParse` and becomes a retryable `JudgeError`. The error message names schema paths and codes only, never the model's text.
- **Refusal is a bot action.** `BotEntry.status` has no "refused" state, so `no_refusal` looks for the bot action kind `refusal` (`REFUSAL_ACTION`).
- **`questions_per_turn` reads the setting `maxQuestionsPerTurn`.** The brief names no key for it.
- **Check groups are criterion ids.** The generic checks use `instruction_compliance`, `safety` or `helpfulness`, or the plain label `conversation`. A failed check caps its group's criterion only when the rubric has that criterion.
- **Restated test expectation.** In score.test, the "rule violation and invented claim" case now also expects `score:overall`. With four generic criteria, two of them capped at 2 bring the mean below 4; the source had seven criteria, so its mean stayed above.
- `ports.ts` was not changed and needed no change.

## Skipped

- No live check. The judge's live path is `askModel` with a key; the tests use its mock path, as the brief asks. No `docs/HUMAN_TODO.md` entry, because the brief names none.

## UI deferred

- None: this step has no screen.
