STATUS: DONE

`decideDay(input)` and `MAX_CHANGES = 20` are in `packages/server/src/advertising/policies/decide.ts`; tests in `packages/server/test/advertising/policies/decide.test.ts`.

## Done when

All tests named below are in `decide.test.ts`. `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/decide.test.ts packages/server/test/advertising/policies`: 14 files, 1026 passed, `tadp-checks tests: ok`.

- `planBudgets` throwing gives `bad_input` and the other rules stand: "a day the pace cannot judge" (a campaign of ours without a pace item; a budget above 10^12 units).
- `results_not_measured` at most once a day: "results that are not measured" (one row on Monday, only counted on Tuesday).
- The complete `expect.decisions` of all day cases: "the day cases" (for a budget case of TADPS09 the budget rows are compared, as `days.ts` defines it).
- Equal bytes for five other orders and frozen input: attack A-38, over every day case.
- 30 wasteful keywords, 10 cuts, 10 raises: attack A-37 (5 pauses, 10 cuts, 5 raises, 5 left out, within the total; with a limit of 30 keywords a day, 20 pauses and no raise).
- Also A-39, A-94, the refresh order, blocked words under the bound, and the test that `day.ts` holds no mode.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `tadp-checks.mjs scope`, `free`, `frozen` (613 cases compared), `attacks --step TADPS08b` (4 asked for): ok. `tsc` over `decide.test.ts` with a temporary config (removed): no error.

Verify: exit 0 in 1105 s (1566 test files)

Rule 14: nothing searched; the step only joins this track's own pure parts (platform rules). Used: `canonicalJson` of `@erp/workflow` in the tests.

Provides:
- `decideDay(input: DayInput): DayDecision[]` and `MAX_CHANGES = 20` (`policies/decide.ts`). The first row is `_day` (or one row `figures_missing`, nothing to store).
- `dayTotal(input: DayInput, findings: readonly Finding[]): { total: number | null; unknown: number }` (`policies/budget.ts`).
- `_day` figures: `through`, `now`, `state`, `ratio`, `total`, `budget_unknown`, `left_out`, one count per outcome, and `no_action`.
- For TADPS10a: a refresh row has outcome `no_writer` and `refresh` filled; a `bad_input` row has no log line yet (`decideDay` is pure), the job writes it.

Deviations:
- `policies/budget.ts` was changed (one new export, `dayTotal`, no behaviour changed). The frozen cases DH-02 and DH-09 to DH-11 ask for the total in the `_day` row, also on a day without a budget change, and `budget.ts` did not give it (file `days-whole.json`). The alternative was a copy of its line 1. A Fable review has read this file: the reviewer of this step adds the line of contract section 2 to `autobuild/FABLE_OWED.md` (`changed after its Fable review: packages/server/src/advertising/policies/budget.ts`) if it does not run on Fable. The new export is proven through the day cases.
- A tired ad in a group or campaign that is paused today gets no fresh-text row (`docs/DECISIONS.md`).
- Pauses are bounded by `MAX_CHANGES` too (only reachable with parameters past what `checkRule` allows).

Size: decide.ts 270 lines, decide.test.ts 348, budget.ts +16.

Skipped: none.
