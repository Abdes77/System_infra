Reviewed on: Fable

# Fable review of TADPS09: the budgets of one account day

`planBudgets` and `fitChanges` keep the total, the pace and the bound of 20 changes on every day I could generate. One defect is fixed: a campaign was cut so that another one reached a new smallest budget, and that cut undid the raise of the day before or was itself undone the day after. It is the reversal the builder's report names without its cause. Eight planted faults that passed all tests now fail. One behaviour of Q41.1316 itself is left for the owner (point 3).

Changed: `packages/server/src/advertising/policies/budget.ts`, `packages/server/test/advertising/policies/budget.test.ts`, three lines at the end of `docs/DECISIONS.md`.

## Found and changed

1. **Serious, fixed: two days that undo each other, through a new smallest budget.** When a new rate lifts the platform's smallest budget above what a campaign has, the builder's code gave it the smallest budget and let the others pay, in every state but `over`. DB-18 asks for that on course. In state `under` it went wrong in two ways:
   - **A raise taken back the next day.** Monday: the pace has room for 56, `c1` goes from 645 to 701. Tuesday: the 48 hours of `c2` (667, smallest budget 763) are over, a waiting start holds the room of the pace, so `c1` pays the 96: 701 to 605. `c1` ends below where it began, in an account that spends too little.
   - **A cut given back the next day.** `c4` is cut from 446 to 396 so that `c1` gets its 861; a day later the waiting start no longer fits, its room is free, and `c4` goes from 396 to 475.
   - Without a finding (the first days of a month) the same happened after Monday's move: raised by the move, cut a day later for a lift.
   - Fix, in `scale` and its call: the others pay for a lift only while the sum stands still (state not `under`) and while none of them was raised in the last 48 hours. Else the lift waits for room as a raise and a start do: it is made when what all have now and the lift fit the total and the pace. DB-18 and every other frozen case are unchanged.
   - Tests: `nobody is cut for the new smallest budget of another one in state under or after a raise` (the two days in a row, the same with room, on course, and the edge of 48 hours to the second), and a property over the 3,000 days: in state `under` nothing is cut or paused, but by Monday's move or by a total below what runs. The day-after test now also asks that a cut for a lift is never in state `under`. Without the fix the first test fails.
2. **Minor, tests added: 13 of 55 planted faults passed every test.** Eight now fail:
   - a campaign lifted to a new smallest budget on a day with an unknown budget (a raise on a day that may have none);
   - a raise that ends between what a campaign has and the smallest budget (110 with a smallest budget of 119);
   - room given to a campaign that cannot take it, instead of to the others;
   - a start of `keep_course` taken before a start that already waits;
   - a start of a campaign with an open change;
   - a campaign for visits without a click paused before one for leads without a lead;
   - Monday's move made on a day with an unknown budget;
   - a finding of a rule that is off read all the same.
   The other five change nothing that can be seen or are a second guard: the pace bound of the sum on a day with an unknown budget; a lift below 5 %; a start with `keep_course` off (there is never room then); which of two equal raises is lowered first; and the rule above in state `under` when a raise of the day before stands beside it (it has its own assertion now).

## Left as the spec has it, for the owner

3. **Monday's move and line 3 pull one campaign in two directions while the account is `under`.** Line 4 moves up to a fifth from a weak campaign to the strong ones; the sum is on its way up, so line 3 raises the weak one again as soon as the pace lets it: 253 to 203 on Monday, 243 on Tuesday, 291 on Thursday. It happened on 214 of 180,000 generated days (30 on the next day, 178 two days later, 6 three days later). The share of the weak campaign stays the lower one and no limit is passed, so the move is not undone; but the campaign gets a cut and a raise within days. Both lines are the literal text of Q41.1316. Not cutting below the present budget while `under` would leave the move without effect whenever the pace gives no room: a change of line 4, not a repair. Line in `docs/DECISIONS.md`.
4. **A cut for a lift exactly 48 hours after a raise** is still made when the state is not `under` (8 of 180,000 days, all with budgets below 60 units). The raise and the cut have different causes and are two days apart.

## Looked for and not found

- **A day on which the sum rises although the state is `over`.** None in 180,000 generated days, each with room for 20, 0, 1, 2 and 3 changes. By reading: in `over` every campaign's upper bound is its present budget, no lift is a candidate, a start needs room above the present sum, and the floor of line 5 is never above the present budget. Outside this step a start that already waits for `pace` is sent when the pace lets it, whatever the state; `judgePace` cancels it as `stale_decision` after its days, and the next account day cuts.
- **The same days, every other bound**, worked out anew from the input: no throw; what will run is at most the total, or one campaign is left at its least with `rule_note`; with too few places the sum never passes the higher of the total and the present sum; ours within `mostAccount`; no raise and no start with an unknown budget; one row per campaign; never all paused; nothing locked is changed; no amount below the smallest budget; no raise above `mostDaily` or below 5 %; no cut below 5 % unless `over` or the total is below what runs. The generator is wider than the test's: budgets from 1 unit, raises 1 to 60 hours old, sums with a gap, campaigns held by safety, `keep_course` off, a full daily budget below the limit's.
- **Pausing and starting again and again.** 1,200 generated accounts over 75 days, each campaign spending its budget and the figures fed back: no campaign paused twice, no pause and start within three days, no change taken back the next day. A month passed its limit only in accounts that hold campaigns of a person alone.
- **`settle`**: every round moves an amount towards what the campaign has, by at least one unit, so it ends; the sum at its end is never above the goal (by reading, and by the days above).
- **`fitChanges`**: cuts go first, so a raise gets a place only when every cut has one. That is exactly "as far as the cuts taken pay for them".

## For later steps

- **TADPS07c, TADPS08b:** `planBudgets` throws `RangeError('pace: wrong id')` when an active campaign of ours has no item in `pace.items`, and a `TypeError` of `splitBudget` for a budget above 10^12 units. The reader must hand in every campaign of ours; `decideDay` must decide what such a day is (`bad_input`, not a failed job).
- **TADPS08b:** on a day with more cuts than places the raises are left out and, on course, do not follow the next day: the total is then the lower present sum. This is the safe side and needs more than 20 campaigns in one account.
