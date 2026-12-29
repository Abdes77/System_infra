# TADKS15C review

No changes needed.

Checks: exit 0 (`pnpm test packages/ads/`: 4,007 passed; typecheck, lint, check: exit 0 each; `time 23`: median 17.6 s). No full verify, as TADK-common.md says for a review that changes nothing outside documents.
Every `tadk-checks.mjs` command of "Done when" ran with exit 0. Only a line in `autobuild/FABLE_OWED.md` was added. No frozen contract file was changed by the step.

## What was checked

**The four rules, read in the code.** `w` (`clockOf`), `looksAfter` in `withApplied`, the last test of `raises`, `partsOf`, `withBudget` and `endingOn`, and `touchedDays`. One look is left out only when both work on the same local day; 60 + `effectMinutes` is at most two hours, so every arrival in between has one of the two days. The item before the change always stays among the looks.

**By hand from the spec, all equal to the code and the cases:**
1. Guard, Google, to 5,000 on 5 January 22:30: `p` 1,000 + 5,000 / 2 = 3,500; 6,000 + 2,000 + 10,000 + 10,000 + 26 x 5,000 = 158,000.
2. Guard, Google, to 2,000 on 31 January 22:30: `p` 1,000 + 2,000 x 2.4 / 2 = 3,400; 6,800 + 56,000 = 62,800.
3. In flight, Amazon, to 2,000 on 31 January 22:00: 28 x 4,000 + 4,000 = 116,000.
4. Guard, TikTok, Saturday 23 January 22:00: 5,000 + 7 x 2,500 + 2,500 = 25,000.
5. In flight, Meta, Saturday 16 January 22:30, to the end: 3 x 3,500 - 3,500 + 18,000 + 2 x 14,500 + 4 x 3,500 = 68,000.
6. `fundedUntil`, Google, start in flight, moved to 28 February on 31 January 22:45: 2,000 + 2 x 2,200 + 28,000 = 34,400; the other looks at most 32,400.
7. Watch, Google 22:15: 22:15 + 105 minutes = 00:00, 3,100.

**Every correction line, by hand:** the six `Fixture corrected:` and the `Reference corrected:` are right (48,600 and 38,000; 3,100; 62,200 over 60,000; 11:05 UTC is after the midnight of Pago Pago, twice; 10:55 UTC is after that of Kiritimati and before that of Pago Pago, so could come stays 0). What two old cases showed is shown again by new ones.

**Can it cost more than was judged?** 10,000 stories of one to three changes and 10,000 with two together for each platform, with two seeds of my own (99173, 555001): 0 above in flight, 0 judged, 0 without a figure. In a copy I also looked where `tellLate` does not: after the arrival before the confirmation, and up to 72 hours after a confirmation that came up to 100 minutes after the sending (one change at a time): 0 above.

**Is anything lower?** The `src` of 6f06c656f against this one with a script of my own, half of the inputs moved to the last two hours of a day: 46,978 accounts by `worstCase` in three figures, 42,579 verdicts of one change in five figures, 46,978 of `watchSpend`, 24,000 `fundedUntil`, 48,000 `largestBudget` with and without an end day: 0 lower, 0 milder, no later day, no longer interval.

**Do the tests see it?** Four faults planted and taken out again, each red: the later look alone (2 tests), the first look only in `raises` (1), one look enough in `withBudget` (1), one look in `partsOf` (2). `late.test.ts` asserts that the rules of before are found. That stand-in, a clock of an hour ago, is sound: the guard has at least the look it had before, so it can only find less.

**`MAX_VARIANTS`:** "less than 50" is right for one change of each kind: at most 41 looks (Google, paused, a start in flight, 22:35).

**`fundedUntil` for today on the other platforms:** no story in which money is lost by it. Without the move the campaign runs on as well, and a pause would be as long on its way.

**The deviations** of the report are sound: `withChange` counts both looks where it stands, and the comparison for near clocks needs the same 60 minutes on both sides.

## Found and not changed

1. (Low, the strict side.) A change sent in the last two hours of a campaign's own last day gives tomorrow a row with the budget (`itemAfter`), so the campaign counts for a day on which it does not run. Near a limit a small cut can be refused there and passes after midnight. The effect was there before for the last `effectMinutes`; `item.ts` is frozen in this step, and nothing may become lower.
