# TADPS08b review · [free] The whole decision of a day

One wrong count in the `_day` row is mended, and four gaps in the tests are closed. No decision, change or budget came out wrong before or after.

Reviewed on: Opus 5.6

Changed after the full run: packages/server/src/advertising/policies/decide.ts, packages/server/test/advertising/policies/decide.test.ts, docs/DECISIONS.md, autobuild/FABLE_OWED.md

## Problems found

1. **Low, mended: `_day` lost a finding that led to nothing.** Point 4 of section 5 counts these findings too. The two budget rules share their rows, and the row `results_not_measured` of `move_budget` was taken as the answer to the finding of `keep_course`. So on a day of campaigns for visits only (DH-11) `no_action` was 3 and not 4. Rows that say what a rule could not judge no longer count as an answer. Test: "counts a pace finding that led to nothing beside a rule that could not judge"; it fails without the fix. Line in `docs/DECISIONS.md`.
2. **Low, tests: faults planted in `decide.ts` that passed all tests.** The code was right; these now fail:
   - blocked words given the places the budgets had taken (only a day full of pauses was tested);
   - pauses past the bound taken by id and not by certainty;
   - the most tired ad chosen by points lost and not by the share lost, and a fresh text asked for in a campaign that `keep_course` pauses today;
   - `bad_input` of the budgets under `keep_course` when that rule is off.
3. **Owed line added:** the step gave `budget.ts` the export `dayTotal` after its Fable review of TADPS09. `autobuild/FABLE_OWED.md` has the line of contract section 2. I read the export: it uses the same `runningOf` and `totalOf` as `planBudgets`, and it changes neither `planBudgets` nor `fitChanges`.

## Left as it is

- Planted faults that still pass: seven take out one sort or guard of `decide.ts` (the sorts of rows, read days, pace items and brands, two sums at one instant, places below 0), one takes out the second rounding of figures, one the rethrow of an unknown error. With the cases there are, none of them changes a result; I kept the lines as guards.
- `budgetsOf` takes every `TypeError` as `bad_input`, so a defect in `planBudgets` that throws one would look like bad figures. `findingsOf` does the same, and Q41.1315 asks for it.

## Checked, nothing to change

- The order of the answer, one alarm row per rule, Mondays only for `results_not_measured`, `figures_missing` alone, and the counts of `_day` in all TADPS08b cases, printed and read one by one.
- The bound: pauses, then cuts, then raises and starts, then words; a raise only when every cut has a place.
- Equal bytes: every list of `DayInput` is sorted by code unit before use, the input is not changed, no clock and no chance.
- Every "Done when" item has a test that asserts it. For budget cases the test compares the budget rows only, as `days.ts` defines them.
- Scope, secrets, licences: no new package, nothing copied, no stub, no case or case helper changed. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or by me.

## Commands, after the last code change

- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/decide.test.ts packages/server/test/advertising/policies`: 1031 passed, ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`, `frozen` (613 cases compared), `attacks --step TADPS08b` (4 asked for), `touched TADPS08b`: exit 0.
- `tsc` over `decide.test.ts` with a temporary config (removed): no error.
- The full `pnpm verify` was not run (contract section 1). `TADPS08b.verify.json` records the builder's run, which is older than these changes.
