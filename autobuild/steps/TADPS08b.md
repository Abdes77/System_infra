# TADPS08b · [free] The whole decision of a day
Mark: free. It needs nothing that is missing: it joins the pure parts of TADPS07b to TADPS11a.

Requirements: Q41.1315, Q41.1321, Q41.1322, Q41.1323, Q41.1326. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1315
Q41.1321 Q41.1322 Q41.1323 Q41.1326`

Beside: nothing; it is built alone.

## Outcome

`decideDay` turns one account day into its complete, ordered list of decisions, at most twenty changes, with everything staff need
to understand it. The same day always gives the same bytes.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1313, Q41.1315, Q41.1317, Q41.1319, Q41.1321 to Q41.1324, Q41.1326
- autobuild/steps/TADP-types.md sections 3 to 5
- packages/server/src/advertising/policies/*.ts
- packages/server/test/advertising/policies/cases/days.ts and days-whole.json

## Owns

- packages/server/src/advertising/policies/decide.ts
- packages/server/test/advertising/policies/decide.test.ts
- a file of an earlier free step, only for a defect that a frozen case proves: with a test, and a line in the report that names
  file and case
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/pace.ts, and
  packages/server/src/advertising/policies/{budget,pace-state,pace-sums,pace-verdict}.ts but for a proven defect: a Fable review
  has read them, so the reviewer adds the line of contract section 2
- packages/server/test/advertising/policies/cases/** — the specification for this step
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `decideDay(input)`: `figuresMissing` first; then the findings per rule in the order of `POLICY_KEYS`; pauses; budgets;
  `fitChanges` with what the pauses leave of `MAX_CHANGES`; words with what is left after that. Order of the answer and the `_day`
  row: points 4, 5, 11 and 13 of section 5.
- `notify_staff`: outcome `noted`, alarm `rule_note`, figures `metric`, `value`, `median`, `score`, `state`. `refresh_text`: the
  most tired first (largest relative drop, then id), at most `maxPerDay`; outcome `no_writer` with `refresh` filled, which the job
  turns into `asked`.
- What the bound leaves out is counted in `_day` (`left_out`) and is decided again the next day.
- The mode of the account (`automatic`, `approve`, `suggest`) is not in the input: the journal of TADS makes a proposal where it
  asks for one (Q41.1323). A test reads `day.ts` and finds none.
- Every string and list that goes into a decision is sorted by code unit, never by locale.

## Done when

- a day on which `planBudgets` throws (`RangeError` `pace: wrong id`: an active campaign of ours without an item in `pace.items`;
  `TypeError`: a budget above 10^12 units) gives `bad_input` for the budgets and leaves the day's other rules standing
  (TADPS09.review.md, point 5); a test for each
- `results_not_measured` stands at most once in a day, though both waste rules and `move_budget` can give it (TADPS07b.review.md); a test
- the complete `expect.decisions` of all day cases holds
- `canonicalJson(decideDay(x))` is equal for every case with rows, campaigns, groups, rules and entries in five other orders, and
  for a frozen input
- 30 wasteful keywords, 10 cuts and 10 raises on one day: twenty changes, pauses and cuts first, and the budgets that then run
  stay within the total
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/decide.test.ts
  packages/server/test/advertising/policies` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `frozen`, `attacks --step TADPS08b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS08b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Storing, handing over, calling the refresher (TADPS10a). `move_between_platforms` (TADPS11c).

## Review

By an agent that did not see the work, on Opus at high effort. A reviewer does not run the full `pnpm verify` (contract section
1).
