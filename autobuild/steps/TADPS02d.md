# TADPS02d · [free] Days with campaigns for visits
Mark: free. It needs nothing that is missing: `DayInput` already says which campaign's leads count.

Requirements: Q41.1315, Q41.1316. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1315 Q41.1316`

Beside: nothing.

## Outcome

The spec judges no campaign for visits by leads (Q41.1315), yet compared it by leads in steps 4 and 5 of Q41.1316. The chain
session decided on 24 December 2026, by the rule "nothing is measured, so nothing is judged". This wins over the spec's text:

1. Step 4 (Monday's `move_budget`): campaigns of a plan with goal `visits` are left out and keep the result of step 3. Their sum
   is taken off the total before `splitBudget` is called, exactly as the locked ones of step 2 (it throws otherwise), so the
   campaigns for leads share only their own sum of step 3: no money moves between the two kinds in either direction.
2. An account that has only `visits` campaigns: `move_budget` has no finding (`results_not_measured`, the weekly `rule_note` of
   Q41.1315, not a second alarm).
3. Step 5 (pausing the weakest when T is too small), the order of pausing: first the campaigns for leads without a lead in the
   window, then the `visits` campaigns, then the campaigns for leads by fewest leads per spending. Among `visits` campaigns:
   fewest clicks per spending first, then id. Starting again runs in the reverse order. The last campaign of the account is never
   paused, whichever kind.
4. Nothing else changes: pace, limit, guard, the 5 % rule, the 20 changes. No amount is raised by this.

The cases say so, and the steps after this one are built against them.

## Read

- autobuild/steps/TADP-contract.md, all of it
- autobuild/steps/TADP-types.md sections 3 and 5
- autobuild/reports/TADPS02b.md and TADPS02b.review.md
- packages/server/src/advertising/policies/day.ts
- packages/server/test/advertising/policies/cases/days.ts, days-budget.json, days-waste.json, days-whole.json;
  packages/server/test/advertising/policies/days-cases.test.ts

## Owns

- packages/server/test/advertising/policies/cases/days-{budget,waste,whole}.json,
  packages/server/test/advertising/policies/days-cases.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- The other case files, `days.ts`, `day.ts`: if one member is really missing there, say so in the report and stop as BLOCKED.
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- New cases in the shape of `days-budget.json` (complete findings, `total`, `why` with the arithmetic by hand), step TADPS09, at
  least eight: a mixed account on a Monday; the same with `visits` spending most of the money; only `visits` on a Monday; one
  campaign for leads beside `visits` on a Monday (nothing to compare it with); a mixed account with T too small where the order of
  point 3 decides between all three groups; two `visits` campaigns by clicks per spending, and a tie by id; a `visits` campaign
  that is the last one; starting again in the reverse order.
- Look through **all** existing days for one that the decision changes (a `visits` campaign in an account with a split or a pause
  by line 5). Such a case is corrected and its id named in the DECISIONS line, else the `frozen` check refuses it.
- One line in docs/DECISIONS.md states the decision as a correction of Q41.1316, with its date and that the chain session took it.

## Done when

- `days-cases.test.ts` passes and asks for the eight kinds above
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/days-cases.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `frozen` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS02d` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Any function that decides.

## Review

By an agent that did not see the work, on Opus at high effort: work out every new or changed case from the input alone, then
compare. A reviewer does not run the full `pnpm verify` (contract section 1).
