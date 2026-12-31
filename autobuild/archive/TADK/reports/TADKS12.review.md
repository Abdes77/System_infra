# Review of TADKS12

Two small faults in the guard and five gaps in its tests found and mended. No two changes were found that are allowed and together pass a limit.

## Found and changed

1. Small, `packages/ads/src/guard.ts` (Q41.121): the number of looks of an item hung on the order of its `days`: given out of order, the item as listed and the same item after a change that alters nothing were two looks. A list that just reaches 256 looks was then refused in one order and allowed in the other. The looks are now made with the days in order. Test: "the order of the days changes nothing where a list just reaches the most it may have"; it fails on the code before.
2. Small to medium, `packages/ads/src/guard.ts` (Q41.119): a pause that passed 256 looks was allowed and counted, but the next change on the item was worked out without it, so a start after it was allowed. docs/DECISIONS.md says that nothing is raised from there on. Now the item stays not computable for the rest of the list; a pause still passes. Test: "a change that was counted without being worked out leaves nothing known of the item"; it fails on the code before. In the test beside it, `expect.any(String)` for the last answer is now the answer itself.
3. Test too weak, `packages/ads/test/guard-limits.test.ts`: the funds were compared with what is still to be spent only; what was spent before was left out. It now asks `fundsNeeded` for each selection and compares it with the money received and with the verdict. It passes: the code was right.
4. Missing tests, found by putting faults into the code (they stayed unseen); added to `packages/ads/test/guard.test.ts`: a total too large next month only; a rate missing for next month only; an end day in flight more than 35 days ahead; an account whose own field is broken gives `unknown_budget` and not `no_figures`.

Two lines `- TADKS12 (review):` in docs/DECISIONS.md; the line for this review in autobuild/FABLE_OWED.md.

Checks: exit 0
(`pnpm test packages/ads/`: 3,086 tests; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full verify was not run: only files of `packages/ads` changed, documents apart, see TADK-common.md. `run guard`: 187 cases, `spot guard spend`, `signatures guardChanges`, `exports TADKS12`, `kept spend item guard watch`: 457 kept, `mended TADKS12` and `time 16`: 13.0 s pass too.)

Speed after the changes: median 4.7 to 5.1 ms over three runs of 300 calls, on an input of my own (6 accounts of 20 items, 35 days, 10 changes); the code before gave 4.5 to 7.0 ms on it. The target of 5 ms is met only just.

## Worked out by hand from the spec, then compared (all equal)

Zone UTC, budget 1,000, nothing read, 16 January 2027 at noon, unless said otherwise.

- Google, start, end 10 February: min(16 x 2,000, 30,400) = 30,400; next 30,400; funds 30,400 + 10 x 2,000 = 50,400.
- Meta, managed, start, end 10 February: 1,750 + 2 x 7,250 + 1,750 = 18,000; next 30,750 (E1); funds 1,750 + 2 x 7,250 + 7,250 + 4 x 1,750 = 30,500.
- Amazon, managed, start, end 10 February: min(32,000, 31,000) = 31,000; next 28,000; funds 31,000 + 10 x 2,000 = 51,000.
- Google, 3 January, cut to 950 with a start in flight: 1,000 read + 2,000 + 2 x 1,000 + 29 x 950 = 32,550.
- Google, 31 January 23:50, two moved end days: `previousMaxMinor` 1,000 + 1,200 = 2,200, then 3,400; February 2 x 2,200 + 28,000 = 32,400, then 34,800.
- Total: 2 x 10^11 euro cents x 10,000 = 2 x 10^15, a safe integer; next month 30.4 x 10^11 x 10,000 = 3.04 x 10^16, not one.
- 35 days after 16 January is 20 February: allowed; 21 February: `no_end_day`.
- The 8 new fixed cases of `limits.json`: arithmetic and reasons right.

## The attempt to pass a limit

Throwaway scripts, not kept; every selection of the allowed changes applied with `itemAfter` and asked of `funds.ts`:

- 16,000 lists as in the brief (nothing in flight, at most one budget change per item) and 16,000 with several budget changes per item: no limit passed, and no selection cost more than the verdict of the last allowed change says.
- 26,000 lists with changes in flight, those also applied or not: no limit passed. In 55 of them a change in flight, once applied, costs more than the verdict said. I worked one out: `itemAfter` adds the uncertain day to the old budget, while state B (Q41.113) already covers the highest real course (68,250 against 66,500 at Meta). It is a stricter figure later, not a hole; the brief says this comparison does not hold.
- 20,000 inputs with one to four broken values: nothing throws, same bytes in any order, no pause refused but for `not_ours`.
- 49 faults put into `guard.ts` one at a time: 42 were caught at once, 4 more by the new tests. The other three were not caught and change no answer that I could find.

## Checked

- The order of the rules and of the reasons against Q41.117 and Q41.118, each row of Q41.120, and what counts while judging (Q41.119).
- `Mended: packages/ads/src/calendar.ts`: right. Only days that were read are kept, under their text; a text that is no day is read each time, so no result changes.
- The deviations of the report: reasonable, and stricter than the spec where they differ from it.
- One thing left as it is: a second create of a campaign whose start is in flight is judged for money, but not for an end day more than 35 days ahead. Q41.120 says that a create is never raising, and a start by plan key after it does look at that day.
- No stub, no secret, no copied file, no new dependency, no frozen contract file changed.
