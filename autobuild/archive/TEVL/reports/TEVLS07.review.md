# TEVLS07 review

Reviewed `git diff f895aec..cb68738`: the new sections of `docs/ARCHITECTURE.md`, `docs/HOWTO.md` and `docs/BUILD_REPORT.md`, plus `THIRD_PARTY.md` rows. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed. No code changed.

## Problems found and changes made

1. `docs/HOWTO.md`, "Evaluate an AI feature with @erp/ai-evals", step 4 (low). The recipe named `defineRubric({ version, criteria, rules })` but left out the required `systemPrompt`, so a builder following it would hit a type error. Inserted one line under step 4: `systemPrompt` is required; `thresholds`, `ruleCriterion`, `claimCriterion` and `claimKinds` are optional. (First review; kept.)
2. `docs/BUILD_REPORT.md`, "Final build, track TEVL" (low). The reviews line listed only TEVLS01 to 05. Inserted one line saying the TEVLS06 and TEVLS07 reviews also ran on Opus. (First review; kept.)
3. `docs/ARCHITECTURE.md`, "AI evaluation toolkit (track TEVL)" (low; this repair pass). The section did not point to the how-to recipe. Appended one paragraph at the end of the section, "**How to use it.**". It names `docs/HOWTO.md` "Evaluate an AI feature with @erp/ai-evals", sums up the recipe, and records that `askModel(input: AskModelInput): Promise<ModelTurn>` (packages/server/src/adapters/model.ts:247) fits `ModelPort.turn` through `{ label: 'askModel', turn: askModel }`.

Only lines were inserted. `git diff --numstat HEAD` shows 0 removed lines for ARCHITECTURE, HOWTO, BUILD_REPORT and DECISIONS.

## Note for the chain session: the check is wrong for the review phase

This "Done when" check compares with HEAD:

`grep -q 'howto-example.test.ts' docs/HOWTO.md && git diff -U0 HEAD -- docs/ARCHITECTURE.md | grep '^+' | grep -q 'ai-evals'`

During review, the builder's ARCHITECTURE lines are already committed in HEAD. The check therefore fails unless the reviewer adds a new uncommitted line that mentions `ai-evals`. That is why the first review failed it twice. Fix item 3 is true and useful, and it also makes the check pass now. The check should compare with the step's base commit, for example `git diff -U0 <base> -- docs/ARCHITECTURE.md`, not with HEAD. Neither the plan nor the check was changed here.

## Checked

- `pnpm verify` gave exit 0: 905 test files passed, 32606 tests, in 791 s.
- All three headings exist exactly as named. `docs/HOWTO.md` names `howto-example.test.ts`. The check above now gives exit 0.
- `THIRD_PARTY.md` names `packages/ai-evals/src/scenarios/matrix.ts`, `src/grade/judge.ts`, `src/run/baseline.ts`, `src/calibration/calibrate.ts` and `src/report/html.ts`. `pnpm check:licences` passes inside verify.
- `node tools/checks/owner-docs.mjs` gives exit 0.
- No document lost a line written by another track.
