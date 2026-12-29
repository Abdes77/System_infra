STATUS: DONE

Attempt 2. Attempt 1 left the code, tests and decision lines finished but no report. The code was not changed again. Its checks and hand trials were run again on this tree with other seeds; the numbers below are from these runs, except the full verify.

Done when:
- Fixed cases: `node autobuild/steps/tadk-checks.mjs cases spend|item|guard TADKS15B`: 195, 40 and 245 cases; `run spend item guard watch`: 596 cases answered as expected; `kept spend item guard watch`: 457 kept, 23 corrected with a reason. Exit 0 each. Compared with HEAD, exactly the 25 named cases changed and no other, every amount upward.
- `spot item watch budget turns`, `signatures ...` (5), `exports all` (17 values), `hardlimit`, `mended TADKS15B`: exit 0; `speed 4`: 0.65 and 0.67 ms.
- The simulator against `worstCase`: `packages/ads/test/raise.test.ts` (stories in `test/story-raise.ts`), per platform 1,000 stories of 1 to 4 changes and 250 of something sent again: 0 above, no look without a worst case. By hand 5,000 and 2,000 more per platform: 0 above. In flight it is looked at from the moment the platform has the change; see `Found and not changed:`.
- The test can see: it asserts stories above at Google, Meta and Microsoft for the old day of a raise, at Google and Microsoft for the old `itemAfter`. By hand, with the rule really taken out of a copy of `src`, of 2,000 stories each: 364, 243 and 368; 480 and 134. Without the pause rule 115 to 284 of 3,000 on each platform.
- 99 % of the worst case in a third of the looks: counted for this month or the next, 52 % (Meta) to 81 % (Amazon) of the looks in the 5,000 stories. **For this month alone** Meta is just under a third: 33.2 %, Google 38.0 %, Microsoft 40.6 %, TikTok 44.9 %, LinkedIn 45.5 %, Amazon 51.4 % (1,000 stories).
- Sent again never lowers: `packages/ads/test/resent.test.ts`: per platform 1,000 accounts for the budget and 1,000 for the end day, three figures, equal to the reference too: passed.
- Nothing lower than before: the line `Never lower:`. It is 0 for the same input; there is one exception for several changes in a row.
- `largestBudget` against every value: `packages/ads/test/budget-search.test.ts`: 240 more small states with a budget changed earlier that day, 80 with the present end day, one case by hand. By hand 2,079 other states: 0 wrong; with the old `partsOf` 6 wrong.
- `budget-search`, `funded-until`, `guard-limits`, `later`: pass; no case, seed or count changed, in `budget-search` only the numbers by hand, with their arithmetic.
- `time 22`: 3,824 tests, 18.8, 19.1, 17.8 s, median 18.8. `pnpm test packages/ads/`: 31 files, 3,824 tests passed. typecheck, lint, check: exit 0 each.

Verify: exit 0
Verify time: 1186 s
The full verify is the one of attempt 1 (18:45 to 19:05 UTC, 63,038 tests passed). It started after the last change of code and tests; since then only docs/DECISIONS.md and this report changed.
Never lower: 0 lower in all three figures for the same input (504,000 generated inputs, `src` of HEAD against this one), and 0 of 495,814 after one change by the `itemAfter` of each side. **After two or three changes of one moment 24 of 496,237 are lower**, all of one kind: the budget (or end day) sent again, then another budget on the same day. Before, `previousMaxMinor` was by chance 0 or equal to the new budget, so 5d counted the whole month; now it is higher and 5c counts. Microsoft, 333 sent again on 16 December 23:37, then 1,000: 37,662, it was 45,668. It follows from rule 2 as decided, and the simulator stays within it: 0 above of 30,000 stories "same, then a raise" and 30,000 "paused, same, raise, start". Another 6 of 8,022 were lower from a `since` later than the change could work, which `itemAfter` does not leave when confirmations come in order.
Cut while paused: not covered, stays the caller's rule (start on a day after `since.day`). A row of the old budget at the cut charges a paused campaign and can get the cut refused; kept in `previousMaxMinor` it lowers the cost (Google, 20 January: 4,400, not 6,200) and can refuse a healthy start. The stories do not start a campaign on the day of such a cut; without that exception 1 of 10,000 each at TikTok, LinkedIn and Amazon was above. Reasons in docs/DECISIONS.md.
Found and not changed: Q41.113 takes a change in flight as already at the platform. `w` is the day of `now` + `effectMinutes`; a change that arrives only minutes after it was sent, close to the end of a week or month, can work in a period `w` does not reach. Looked at from the instant of sending, with up to 40 minutes on the way, 25 of 30,000 stories are above the worst case: Google 6, Meta 1, Microsoft 8, Amazon 10 of 5,000 each, TikTok and LinkedIn 0. The brief says Q41.113 stays, so it was not changed, and `raise.test.ts` does not look there. **The guard judges at exactly that instant**, so the track session should decide on a rule, for example `w` = day of `now` + the longest time on the way + `effectMinutes`.
Plan changes needed: (1) five numbers of `autobuild/steps/tadk-checks.mjs` before TADKS18, each checked by hand and equal to what `spot spend guard` prints now: `SPOT.spend` E5 Google 36,400 to 36,800 (18,000 + 2,000 + 14 x 1,200); Microsoft 36,400 to 36,800 (the same); Meta without an end day 37,100 to 37,450 (18,000 + 1,750 + 6 x 1,200 + 8,400 + 2,100); Meta with one 37,400 to 37,750 (8,700 in place of 8,400); `SPOT.guard` "month end, both in January" 100,800 to 103,100 (93,000 + 4,900 + 200 + 5,000). (2) Before the histories of TADKS16: the decision on `Found and not changed:`, because a history that judges at the sending can meet it. (3) The example in Q41.112 of autobuild/SPEC.md (100 raised to 1,000 over a month end) still has 2 x 600 + 30,000 = 31,200; with 5c it is 2 x 1,000 + 30,000 = 32,000.
Rule 14: no search: the step is this package's own money rules; `fast-check` and the package's simulator are used
Settled details: (all in docs/DECISIONS.md)
- A change in flight is looked at from the moment the platform took it.
- The old rules the test must see are worked out in `story-raise.ts` from today's `src`, which no longer holds them.
- The limits of "No figures and over the month" (40,799) and "Month end, a known January is over" (100,000) stay; both verdicts are as before.
- Five guard cases outside the 25 still say "2 x 100 + 2,700" in their `why` (5,200 now); their answers are right and were not touched.
Mended: packages/ads/src/spend.ts: `afterChange` counts the day of a change by the higher budget (Q41.111, 4c, 4d, 5c, 5d)
Mended: packages/ads/src/item.ts: a budget or end day sent again, and a budget set after a pause that does not work yet (Q41.112, decision 30)
Mended: packages/ads/src/budget.ts: `partsOf` makes the present budget a part of its own
Reference corrected: Q41.111: E5 at Google 18,000 + 2,000 + 2 x 1,200 + 12 x 1,200 = 36,800, not 36,400
Reference corrected: Q41.112: `since` of a change that changes nothing, 1,000 + (31,000 - 20,000) x 1,000 / 2,000 = 6,500; rows over 0 of an item that is not active go up to the new budget
The 25 `Fixture corrected:` lines are in docs/DECISIONS.md, one for each case.
Deviations:
- `resent.test.ts` leaves out a little more than the brief names: two budgets over 0 in one week also where `since` lies before that week, not only where it is null. It is the same sentence of Q41.111 4b, and `itemAfter` leaves neither.
- The share of 99 % counts this month or the next (above); for this month alone Meta is just under a third.
- One file more than "Owns": `packages/ads/test/story-raise.ts`, the stories of `raise.test.ts`.
Skipped: none
