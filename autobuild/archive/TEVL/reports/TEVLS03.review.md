# TEVLS03 review

## Problems found

1. **Minor (correctness of failure classification): a live run graded by the stand-in judge threw a plain `Error`.**
   `gradeConversation` in `packages/ai-evals/src/grade/score.ts` refused this case correctly, but it threw a bare `Error`. `failureClass` sorts a bare `Error` as `harness`, which means "a bug, may be retried". The case is really a setup mistake that no later attempt can fix, and the package's own taxonomy (`errors.ts`) calls that `config`.
   - Changed: it now throws `EvalConfigError` with the same message. `EvalConfigError` extends `Error`, so existing callers and the message assertions are unaffected.
   - Test: `packages/ai-evals/test/score.test.ts`, "never grades a live run with a stand-in verdict", now also checks `toBeInstanceOf(EvalConfigError)` and `failureClass(error) === 'config'`.

No other problems found.

## What was checked

- **Faithfulness to the port source.** I compared each file with the source at commit 5e75fe36. `score.ts` keeps the source's caps (check 2, rule 3, claim 2), floors, pass score, gating of `code` checks in stand-in mode and the live/stand-in refusal. `settleAnswer` and `quoteFound` match the source (graver verdict wins, omission counts, a quote that is null or not found is discarded, minimum quote length 8). `runChecks` and the generic checks match the source's logic. One change is an improvement: the global flag is dropped from `RegExp`, so `lastIndex` does not carry state between messages.
- **Brief and "Done when".**
  - Grade types: `CriterionId` is a string, and no `CRITERIA` constant exists.
  - Checks: all 11 generic checks are present, with the setting keys as the brief names them.
  - Rubric: `defineRubric` validates ids, levels 1 to 5, floors and the capped criteria. `GENERIC_RUBRIC` has the four required criteria and a generic prompt.
  - Judge: it uses one `turn` with `output`, then `safeParse`. A missing `object` or one that fails the schema is a `JudgeError`.
  - Stand-in judge: model `stand-in-judge-1`, null scores, "Not judged" reasons.
  - `verdicts.ts` is ported.
  - Tests cover the `askModel` mock path, both the good case and a malformed `object` that becomes a `JudgeError`. The key is stubbed empty, so no test reads a real key.
  - The live `askModel` path rejects a schema mismatch with `NoObjectGeneratedError`. `failureClass` already classifies that as `judge`, so the live path ends in the same class.
- **Deviations.** The extra rubric fields, the fourth `rubric` argument to `judgeContext` and `REFUSAL_ACTION` are all domain-free, recorded in `docs/DECISIONS.md` and consistent with design part 37 section 10. `ports.ts` is unchanged.
- **Security.** In the judge context, every piece of text from a customer, the bot or the record has its tags neutralized and is inlined or indented, so it cannot close a section or pass for a transcript line (there is a test for this). A `JudgeError` names only schema paths and codes, never the model's text. Nothing touches tenant isolation, sign-in or permissions.
- **Tests are honest.** No test is weakened or skipped. The checks test asserts that every generic check has a failing case. The score and judge tests assert concrete values: scores, caps, the order of failures, and what was discarded.
- **Rule 15 (no duplicates).** The step reuses `ModelPort`, the `askModel` binding, the transcript helpers, the errors, `scriptedModel`, `HANDOFF_ACTION` and the demo scenario. No second grading or judge implementation exists elsewhere in `packages`, `apps` or `templates`.
- **Licences.** `THIRD_PARTY.md` has rows for all 7 ported source files and 3 test files, with the source URL and branch, the commit and "owner's own code". Nothing is copied from n8n or from the projects in SPEC section 4.
- **Frozen contract files.** None was changed.

## Commands run

- `pnpm --filter @erp/ai-evals typecheck`: clean.
- `pnpm test packages/ai-evals/test/checks.test.ts packages/ai-evals/test/judge.test.ts packages/ai-evals/test/score.test.ts`: 3 files, 47 tests passed before the fix. After the fix, all of `pnpm test packages/ai-evals` passed: 9 files, 114 tests.
- `! grep -rniwE 'zip|plumb\w*|roof\w*|lead_field|assessLead|emergency_handling' packages/ai-evals/src`: exit 0. `grep -rn 'CRITERIA\b' packages/ai-evals/src`: no output.
- `pnpm verify`, run after the fix: `verify: ok in 864.3 s`, exit 0, with 897 test files passed and 17 skipped.
