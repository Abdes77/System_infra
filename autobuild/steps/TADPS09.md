# TADPS09 · [free] Budgets: one step per account and day [REVIEW ON FABLE, see PLAN_NOTES]
Mark: free. It needs nothing that is missing: `splitBudget` is in `main`, the pace is ours, and `fullDaily`, the smallest budgets
and the account's limit are numbers of the input. The tenant's budget is not read.

Requirements: Q41.1316, Q41.1322. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1316 Q41.1322`

Beside: TADPS08a and TADPS11a (disjoint files).

## Outcome

Each account day gives at most one new budget per campaign, computed together, so that the month's limit is used and not passed.
What does not fit is paused, weakest first, and started again when there is room.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1316, Q41.1322, Q41.1303, Q41.1306, Q41.1315
- autobuild/steps/TADP-types.md, all of it
- packages/server/src/advertising/pace.ts, packages/server/src/advertising/policies/{pace-sums,pace-verdict,day,format,series}.ts
- packages/server/test/advertising/policies/cases/days.ts and days-budget.json
- packages/ads-signals/src/{split,pacing,number}.ts

## Owns

- packages/server/src/advertising/policies/budget.ts
- packages/server/test/advertising/policies/budget.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/pace.ts, packages/server/src/advertising/policies/pace-*.ts
- packages/server/test/advertising/policies/cases/** — the specification for this step
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- A tie when campaigns start again: the smaller id first, as docs/DECISIONS.md says (TADPS02d.review.md); no frozen case has it,
  so `budget.test.ts` gets one.
- **Campaigns for visits** (decided 24 December 2026; it wins over the spec's text; cases of TADPS02d):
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
- `planBudgets(input, findings)` is lines 1 to 6 of Q41.1316, `findings` those of `keep_course` and `move_budget`; it is called on
  every account day, also without a finding. `fitChanges(input, decisions, room)` is the last sentence of line 6: cuts first, then
  raises and starts only as far as the cuts taken pay for them, at most `room` in all.
- Points 8 to 10, 12, 14 and 15 of section 5 of TADP-types.md settle what the spec leaves open. **What line 5 pauses or starts
  carries `keep_course`, on a Monday too**; else nobody starts it again.
- Locked: a person's campaign, one younger than `minAgeDays` of its rule, one with an open change. Their sum comes off the total
  before `splitBudget` or any share is computed; a call that would throw is a defect.
- The total for what is ours is also at most the higher of `mostAccount(input.pace)` and what ours have now: the pace holds raises
  back and cuts nothing.
- Every amount is a whole unit; rounding by largest remainder, ties by id; whoever is rounded, the sum never passes the total.
- `figures` of a row: `state`, `ratio`, `total`, `before`, `after`; the same members in each.
- Property test over 3,000 generated days (from `dayInput` with random amounts): the budgets that will run add up to at most the
  total, or are the one campaign at its smallest budget with alarm `rule_note`; no raise above `mostDaily`; no amount below
  `smallestMinor`; never the last campaign paused; at most one row per campaign; on the day after, with its result as input and
  nothing else changed, no change above 5 % (no swinging); 60 days in a row with a steady spender end within the account's limit.

## Done when

- every day case with `"step": "TADPS09"` passes
- the properties above hold
- a limit lowered from 60,000 to 20,000 is followed on the next account day; a start that can never fit does not hold back the
  raises
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/budget.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `frozen`, `attacks --step TADPS09` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS09` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Limits of accounts, the tenant's budget, moving money between platforms (TADPS11c). The claim.

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required because this code moves money. Look
for a day on which the sum rises although the state is `over`, and for two days that undo each other. Look at: the arithmetic that
raises, cuts, pauses and starts by budget (Q41.1316). Both report files and the line `Reviewed on:`: contract section 2. A
reviewer does not run the full `pnpm verify` (contract section 1).
