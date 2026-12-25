# Review of TADKS15B: The day of a raise

One problem found and mended (low); one gap of an earlier rule confirmed and not changed (medium, for the track session). The three money rules are right.

## Found and mended

1. **Low. `largestBudget` with the end day the item has already, at Google, could stop below the largest budget that fits.** The new `previousMaxMinor`
   is rounded up and counts twice, so among budgets under the present one the cost goes up and down by one unit from one budget to the next, and
   halving needs that it only goes up. Example: 9 a day since 1 January, nothing spent, 3 January, limit 315: 6 costs 316, 7 costs 315, 8 costs 316; the
   answer was 5, the largest is 7. The answer was never too high, so no limit could be passed. In states made to sit on their limit 312 of 16,296
   were wrong, by up to 10 budgets of a unit. `src/budget.ts` now searches the even and the odd budgets by themselves, in this one case only.
   After it: 0 of 16,296, and 0 of 19,422 more at 23:45. New test in `test/budget-search.test.ts`; it fails without the change.

Mended: packages/ads/src/budget.ts: `largestBudget` with the end day the item has already searched by halving over costs that go up and down by a unit

## Found and not changed

1. **Medium. A change that is still on its way to the platform, close to a month end** (the builder's `Found and not changed:`). Confirmed with my own run:
   looked at from the instant of sending, up to 40 minutes before the platform has it, 26 of 30,000 stories are above the worst case (Google 8,
   Microsoft 8, Amazon 10, the others 0). Amazon, 400 raised to 2,000 in New York, looked at on 31 March 22:54 local: April 120,000 over
   60,000. `raise.test.ts` looks only from the moment the platform has the change, so the brief's "also while the change is in flight" is proven
   from there on and not from the sending. The cause is `w` of Q41.113, which the brief says stays, so I did not change it. The guard judges at
   the sending: **decide a rule for `w` before the histories of TADKS16.**
2. The one "lower than before" of the builder (a budget sent again and then another budget on the same day) is right: the second one is a real
   change, for which 5c holds; before, `previousMaxMinor` was equal to the new budget by chance and 5d counted.
3. "Cut while paused" stays the caller's. I agree with the reason: `days` and `since` do not say what the old budget was, and a start that read
   `previousMaxMinor` as a budget would take the amount for a change sent again for one, and refuse healthy starts.

## What was checked

- **By hand from the text, equal to the code:** Google, 1,000 to 2,000 on 5 January: 6,000 + 2,000 + 4,000 + 27 x 2,000 = 66,000. The same at 23:45 to 5,000: 158,000.
  Meta on Wednesday the 13th: 10,000 + 3,500 + 3,500 + 8,500 + 29,000 + 3,500 = 58,000. Google, a quarter before February: `p` 1,000 + 2,400 = 3,400, 6,800 + 56,000 =
  62,800. The same end day on the 12th: `p` 6,500, 4,000 + 13,000 + 20,000 = 37,000. After a cut from 10,000: `p` 155,000, so the day rule, 42,000.
  Meta, the same budget on a Wednesday: 1,000 + 3,000,000 / 1,750 = 2,715.
- **The brief's two tables** against `raises.json` and `resent.json`: every number is the same.
- **Every `Mended:`, `Fixture corrected:` and `Reference corrected:` line** against the diff: the corrected cases are the named ones, every amount goes up, every
  verdict stays, and only the four cases that sit on their limit have a new limit. The reference is written from the text and shares no code with `src`.
- **The five numbers of `tadk-checks.mjs`** for the track session: worked out and equal to what `spot spend guard` prints now: 36,800; 36,800; 37,450; 37,750; 103,100.
- **Never lower, for one input:** follows from the formulas: 4c and 5c have the higher of `p` and `b` where `p` was, 4d and 5d are the higher of the old amount and one more.
  The builder's 504,000 generated inputs were not run again.
- **The simulator, other seeds:** 5,000 stories per platform (half of them something sent again): 0 above, none without a worst case; 99 % reached in 46 % (Meta) to 82 % (Amazon) of the looks.
- **`largestBudget` against every budget:** 8,589 random states each with the present end day, another one and none: 0 wrong.
- **Faults planted one at a time and taken out again:** the old day of a raise, no rule for a change that changes nothing, no pause rule, the present budget not a
  part of its own, the search without even and odd: each made tests fail.
- Frozen paths, exported shapes and `test/simulate/**` are untouched; no copied file, no secret, no stub, no frozen contract file.
- `pnpm test packages/ads/`: 31 files, 3,825 tests passed. `tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each. `tadk-checks.mjs`: `run`, `kept`, `spot item watch
  budget turns`, `signatures`, `exports all`, `hardlimit`, `speed 4` (0.93 ms), `mended`, `time 22` (median 20.0 s): exit 0; `cases spend|item|guard` passed before my change, which touches no case.
  No full verify, as `TADK-common.md` says: code changed only in `packages/ads`.

Checks: exit 0
