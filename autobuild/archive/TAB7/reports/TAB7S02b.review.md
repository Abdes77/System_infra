# Review of TAB7S02b

One small problem found and fixed, in the runner. No expected answer was wrong.

## Found and changed

1. **Low: a changed input could go unseen in `guard`.** `guardCall` in `packages/experiment-rules/test/cases-run.ts` puts `draw` and `check` into a shallow copy of the input. A `chooseVersion` that overwrites a member of that copy (`off`, `now`, `open`, ...) left the case itself untouched, so the check "after the call" did not see it, although section 1 says no function changes an input.
   Changed: the copy is frozen, so such a write throws and the case disagrees. `cases.test.ts` has an assertion for it ("holds the calls of draw and check against a guard case"); it failed before the change and passes after it. The other groups pass the input itself and were not affected.

## Checked

- **Expected answers.** I wrote down an answer for each case from sections 7, 8 and 9 before printing `expect`, then compared: `guard.json` 79 of 79 (answer, `draws` and `checked`), `limits.json` 86 of 86, `move.json` 97 of 97. No difference. The names of the cases were visible while I did this, and many of them hint at the answer.
- **Figures of the refusals.** The cases near the limit by hand: 9 and 10 at 50/50, 21 and 22 against 5, 12 refusals of 5 units, 3 at 5/95, the cases at exactly and just below three times. The 65/66 pair agrees with the figures printed in section 9.
- **Coverage asked for by the brief.** Every listed item has a case; the numbers are above the least ones (73 acts and 13 lists, 79, 97).
- **Choices** in `docs/DECISIONS.md`: each is a possible reading of the rules. Two that later steps should know: `fact_missing` answers the bare code also for a per-currency limit; an unreadable time throws in `nextMove` also while switched off.
- **Runner.** The comparison of the four groups of S02a is unchanged, `src/**` and their case files are not in the diff, no test was weakened, no file was copied and no dependency added.

## For S05

At 10 of 100 acts, 3 refusals to none have a chance of exactly 0.001, which is a touch by the rule. No case holds S05 to it, on purpose, so S05 has to choose a comparison that does not hang on rounding.

## Commands, run after the change

- `node packages/experiment-rules/test/run-cases.mjs --self lead verdict split forecast limits guard move`: exit 0; 73, 69, 22, 24, 86, 79 and 97, all agreed
- `node packages/experiment-rules/test/run-cases.mjs guard`: exit 1, `the function chooseVersion is missing`
- `pnpm test packages/experiment-rules`: 4 files, 79 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- No full `pnpm verify`: section 12 of the rules file excludes it for this step and its review.

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or by this review.
