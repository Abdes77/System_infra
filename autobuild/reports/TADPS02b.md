STATUS: DONE

The account day as types, a builder that makes a complete `DayInput` from a short text, and 100 days with their decisions: `days-waste` 24, `days-budget` 42, `days-terms` 12, `days-ads` 13, `days-whole` 9.

Verify: exit 0 in 1337 s (1559 test files)

## Done when

- **`days-cases.test.ts`: ids unique, exact members and types, complete findings, consistent inputs, the numbers, amounts within `total`.**
  `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/days-cases.test.ts`: `tadp-checks tests: ok`, 23 tests passed.
  - Shapes are strict zod objects. That a finding is there for each subject is worked out anew from the input (ours, active, open change, age, counted leads; for `keep_course` the day of the month and unread days).
  - What the brief names (each rule firing, not firing and at its limit; lines 1 to 7 of Q41.1316; the waste list) is a condition on the data of a case, not on its title.
  - Six spoilt cases (an amount too high, a finding taken out, a var taken out, a misspelt member, rows in another order, an id twice) each made one test fail; all were put back.
- **Every place with two readings, with the one taken**: section "Two readings" below; 22 lines at the end of `docs/DECISIONS.md`.
- `node tools/verify.mjs --only typecheck`: `verify: ok in 22.3 s`; `--only lint`: `ok in 3.9 s`; `--only check`: `ok in 68.3 s`.
- `node autobuild/steps/tadp-checks.mjs scope`: ok; `free`: ok; `frozen`: `495 cases compared`, ok.
- `save TADPS02b`: the line `Verify:` above, first run.

`packages/server/tsconfig.json` covers `src` only, so `--only typecheck` does not see the tests. `tsc` over `days-cases.test.ts` and `cases/*.ts` with a temporary config (removed): no error. It also showed errors in `pace-verdict.test.ts` (an amount that may be null), which is an earlier step's file; not changed.

`day.ts` equals section 3 of `TADP-types.md` but for line breaks and separators (compared by script).

## How the expected values were made

Windows, targets, totals, shares, rounding and order were worked out by hand; `why` has the arithmetic. What a signal answers (`probability`, `expected`, scores) comes from `@erp/ads-signals`, as the brief allows.

Afterwards I wrote a throw-away evaluator of a whole day from the spec's text, outside the repository, and compared it with all cases. The first comparison found one difference, DB-27: the young campaign made the account's figures stand out, so the day would also have had two anomaly rows. I changed the **input** of that case (an open change instead of a young campaign). Now 0 of 100 differ.

The evaluator has the same author as the cases. It finds slips of arithmetic, **not a misreading of the spec**: the review should still work the cases out from the input.

## Two readings (the one taken; the full text is in docs/DECISIONS.md)

1. Windows: calendar days that end with the last settled day.
2. A finding of `keep_course` or `move_budget` has the account as its subject; `move_budget` has one on every day, the budget step looks for Monday.
3. An open change of a parent takes what is below it out of the subjects.
4. A rule without `minAgeDays` uses 7 days; for a word the age of its campaign counts.
5. `results_not_measured`: one row under `stop_waste`, also for a campaign for visits alone.
6. Each row of figures is checked, not only the sum.
7. Leads that differ by less than 3: no finding at all; `insufficient_data`: a finding with `holds` false.
8. A row without a change always stands in "the rest".
9. Names in `_day`: an outcome counts under its own name; `left_out`, `budget_unknown`, `total`.
10. No finding of `keep_course`: the day counts as on course.
11. What a campaign cannot take at its bound is shared among the others.
12. Figures for the split and for "weakest" and "strongest": the last 28 settled days; a tie: the smaller id first.
13. Monday: line 5 first, then line 3, then the split.
14. "The last campaign" is the last one this step may change, also beside a person's.
15. The alarm of lines 2 and 5 is one `noted` row of `keep_course` on the account, not a member of the budget's row.
16. A cut below 5 % is made whenever the present sum is above the total.
17. "The largest first": most units more; it gives up all of the excess; below 5 % after that it is dropped.
18. A budget below the platform's smallest is never asked for.
19. A start needs room in T; one that holds room lowers raises only.
20. An unknown budget counts as 0 when the known ones are cut in state `over`.
21. The 20 changes are taken in the order of the rows, then raises are lowered again.
22. The text and `termId` of a word are made of its compared form (small letters).

Lines 14, 15 and 16 decide the most and are the ones the reviewer should look at first: 14 keeps one campaign of ours running above the total (DB-13), 16 sets "never above `fullDaily`" above "less than 5 % is not made" (DB-10).

## Open readings without a case

- `keep_course` off, a Monday, and the total too small for all smallest budgets: whether line 5 may pause under a rule that is off (nobody would start those campaigns again). For TADPS09.
- A campaign for visits takes part in the Monday split with 0 leads, as the text says. It then loses up to 20 % each Monday to campaigns for leads, and is the first that line 5 pauses. That is the literal spec; it looks unwanted, and the owner or the plan may want to exempt it.
- The literal reading 5 gives staff an alarm every Monday for each account that has a campaign for visits.

Rule 14: nothing generic to search for: types and cases of our own rules. Installed `zod` checks the shapes. No new package, no copied file.

Deviations: none from "Interfaces". `dayInput` is stricter than asked: a misspelt member, figures outside the read days and two rows of one day throw.

Provides:
- `packages/server/src/advertising/policies/day.ts`: `DayInput`, `DayCampaign`, `DayGroup`, `DayAd`, `DayKeyword`, `TermRow`, `Outcome`, `Proposal`, `DayDecision`, `Finding`.
- `packages/server/test/advertising/policies/cases/days.ts` (loads in plain `node`, no import of a test runner):
  - `dayCases(step?: DayStep): DayCase[]`: cases with their `input` built, a fresh copy per call.
  - `dayInput(patch?: DayPatch): DayInput`; types `DayPatch`, `CampaignPatch`, `GroupPatch`, `AdPatch`, `KeywordPatch`, `Figures`.
  - `COMPLETE`: per step the rules whose findings its cases hold completely; `DAY_FILES`; `addDays(day, days)`.
- How to compare: a finding with `campaignId` is complete. A part names `holds` and some `vars`; `holds: null` means the rule has **no** finding on that subject. `figures` of a decision: only what is named is compared.
- For TADPS09: `expect.decisions` is `planBudgets` followed by `fitChanges` with room for 20 (DB-30).
- `total` counts the campaigns whose budget is known.

Size: 1,182 lines (`day.ts` 130, `days.ts` 406, `days-cases.test.ts` 646), above the aim of 770; the cases are not counted.

Skipped: none.
