# TADPS09 review · [free] Budgets: one step per account and day

One defect in the arithmetic is mended: a cut that paid for another campaign's new smallest budget undid the raise of the day before, or was undone the day after. Eight planted faults that passed all tests now fail. No limit was passed before or after. One behaviour of Q41.1316 itself is left for the owner (point 3). The longer account is in `autobuild/reports/TADPS09.fable.md`.

Reviewed on: Fable

Changed after the full run: packages/server/src/advertising/policies/budget.ts, packages/server/test/advertising/policies/budget.test.ts, docs/DECISIONS.md

## Problems found

1. **High, mended: two days that undo each other.** A campaign below a new smallest budget got that budget and the others paid, in every state but `over`. In state `under` this took back a raise the day after it was made (645 to 701, then 605), or cut a campaign that was raised again a day later (446 to 396, then 475). The builder's report names this reversal and did not find its cause.
   - Now the others pay only while the sum stands still (state not `under`) and none of them was raised in the last 48 hours. Else the lift waits for room, as a raise and a start do. On course it is as DB-18 has it.
   - `packages/server/src/advertising/policies/budget.ts`: `scale` has a third argument, and `raisedLately` is new. No frozen case changed.
   - Tests: one for the two days in a row, the same with room, on course and the edge of 48 hours; one property over the 3,000 days (in state `under` nothing is cut or paused, but by Monday's move or a total below what runs); the day-after test asks one thing more. The first fails without the fix.
2. **Low, tests: 13 of 55 planted faults passed all tests.** Eight fail now, five tests were added for them: a lift or Monday's move on a day with an unknown budget, a raise that ends below the smallest budget, room given to a campaign that cannot take it, a start of `keep_course` before one that waits, a start with an open change, the order of pausing for a campaign for visits without a click, a finding of a rule that is off. The other five change nothing that can be seen or are a second guard.
3. **Medium, not changed, for the owner: Monday's move against line 3 in state `under`.** Line 4 cuts a weak campaign by up to a fifth, and line 3 raises it again one to three days later because the sum is on its way up (214 of 180,000 generated days). Its share stays the lower one and no limit is passed. Both lines are the text of Q41.1316; changing one is not a repair. Line in `docs/DECISIONS.md`.
4. **Low, not changed:** a cut for a lift exactly 48 hours after a raise is still made when the state is not `under` (8 of 180,000 days, budgets below 60 units).
5. **For TADPS07c and TADPS08b:** `planBudgets` throws `RangeError('pace: wrong id')` when an active campaign of ours has no item in `pace.items`, and a `TypeError` for a budget above 10^12 units. The reader must hand in every campaign of ours, and `decideDay` must make such a day `bad_input`.

## Checked, nothing to change

- **A rise in state `over`:** none in 180,000 generated days, each with room for 20, 0, 1, 2 and 3 changes, and none by reading. A start that already waits for `pace` is sent outside this step; `judgePace` cancels it when stale.
- **Every other bound on those days**, worked out anew from the input: the total or one campaign at its least with `rule_note`, the pace of ours, no raise with an unknown budget, the smallest budget, `mostDaily`, the 5 % rule, one row per campaign, never all paused, nothing locked changed, no throw.
- **Pausing and starting again:** 1,200 generated accounts over 75 days with the figures fed back: no campaign paused twice, none paused and started within three days.
- **`settle` ends and never leaves the sum above the goal; `fitChanges`** gives a raise a place only when every cut has one.
- **The brief:** every "Done when" item holds. The builder's weaker form of "no change above 5 % on the day after" is right: with a pace of 20 % every 48 hours the days after go on raising. `soundRows` is exported from `series.ts`, one word outside "Owns", needed.
- **Scope, secrets, licences:** no new package, nothing copied, no stub, no case and no case helper changed. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or by me.

## Commands, after the last code change

- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/budget.test.ts`: 95 passed, ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`, `frozen` (613 cases compared), `attacks --step TADPS09` (6 asked for): exit 0.
- All tests of `packages/server/test/advertising`: 987 passed, run before the last assertion was added to one test.
- `tsc` over `budget.test.ts` with a temporary config outside the repository: no error.
- The full `pnpm verify` was not run (contract section 1). `TADPS09.verify.json` records the builder's run, which is older than these changes.
