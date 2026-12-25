# Review of TADKS09: fixed cases of what an item can cost

One mistake found and corrected in the reference. Twelve cases added. None of the 156 spend cases or the 26 item cases was wrong, and none was changed.

## Problems found

1. **Small: the reference counted 0 where the step's own decision says otherwise** (`packages/ads/test/reference/spend.ts`, Q41.111, 6 with Q41.110). An ended item with a daily *and* a lifetime budget cost nothing next month, although a row for tomorrow counts. That is the lower reading, and no case reached the branch.
   - `Reference corrected: Q41.111, 6 with Q41.110`: row 1,000 on 1 February at Google is 2,000; 1,500 are left of the lifetime budget; so 1,500, not 0.
   - With `dailyMinor` null nothing changes. The line is also in docs/DECISIONS.md.
   - Case added: "Google: ended over the edge of a month with a lifetime budget".
2. **Medium: branches without a case.** I put 57 single faults into the reference and 22 were caught by no case. TADKS10 and TADKS11 could have made the same faults unseen. Cases added, figures worked out by hand before the reference ran on them:
   - `f x B(today)` of Q41.113, state B, when today's highest budget is above `b*`: "Google: a higher budget earlier today, a raise in flight"
   - state A costs more than state B: "Meta: a cut in flight, state A costs more"
   - "Google: a lifetime budget only, ended and all read"
   - "Microsoft: a removed item"
   - "Google: spending read after the end day"
   - Q41.116, six cases named "Malformed: ...": two figures of one item and day; a limit over the highest amount; too much spent before (the other account has exactly the highest); an end day that does not exist; an edit that is no instant; a change in flight to a day that does not exist

   Now 48 of the 57 are caught. The nine left:
   - Four cannot show within the input contract: the upper edge of "now + effectMinutes lies in that period"; rows and figures before `from` (two faults); the row for tomorrow in the two-budgets rule.
   - Five are reachable and still have no case: a removed item in `itemAfter`; `b` above every row of the month in 5b; a `since` day that does not exist; a bad amount in flight; a create in flight whose id is already listed.

## Worked out by hand

34 cases, all three figures each, from the spec's text and the inputs, before I looked at their `expected`. All agree. I had read the reference and the spec's table before that, and `why` lines of a few cases in `accounts.json` had been on screen, so no case of that file is counted.

- Google (13): "a raise in flight", "a raise in flight that may work in the next month", "an end day moved with no budget before", "a raise sent on the 12th, confirmed on the 14th", "a budget cut and an end day moved on one day", "a raise, a cut and an end day moved on one day", "February, since on the 1st with the same budget", "February, the end day moved on the 1st", "ended by a change that works in the next month", both cases of the day of 23 hours, "E8 in flight, moved nearer", "E11 in flight"
- Microsoft (4): "two budgets in flight", "February of a leap year", both cases of the day of 25 hours
- Meta (9): "a raise that works after midnight, in a new week", "budget in flight in the last minutes of a week", "since with the same budget", "a first end day in flight", "the highest budget of a week lies in the month before", "settled days of a week lie in the month before", "a week that began before from", "since in a week that began in the month before", "a week that began in the month before, budget in flight"
- TikTok (2): "budget raised on a Wednesday", "more read than the week allows"
- LinkedIn (5): "budget raised on a Wednesday", "figures of the week", "budget in flight", "a first end day in flight", "since in a week that began in the month before"
- Amazon (1): "budget cut on the 15th". The brief asks for two per platform; the second, "figures 72 hours after a day", I worked out only after its answer had been on screen.

## Also checked

- The two months of E1 to E12 against the table of Q41.115, column by column, with `now` as the brief settles it; also LinkedIn's E2 (52,000) and Meta's E6 (22,250) on the day named.
- The reference line by line against Q41.110 to Q41.114 and Q41.116. It imports only types and `CAPABILITIES`.
- The 26 item cases against Q41.112, read with their answers.
- The key and platform of every change in flight in the spend cases (`changeKey`): all right.
- The runners compare every case; only the two cases tagged `no-end-managed` are left out of `runMonths`, as the brief says.
- The ten decision lines. There was no `Mended:`, `Fixture corrected:` or `Reference corrected:` line from the builder to check.
- No frozen contract file changed, no file was copied, no secret is in the change, `packages/ads/src` is untouched.

## For TADKS10

`itemAfter` counts an unknown old budget (`dailyMinor` null) as 0 in `previousMaxMinor`, as decided. The shape has no way to say "unknown", so that day's old budget is missing from the cost unless its row in `days` holds it. I left it: the item has no worst case until the change is made.

## Commands

- `node autobuild/steps/tadk-checks.mjs cases spend`: 168 spend cases; `cases item`: 26 item cases; `exports TADKS09`: 9 values and every type
- `pnpm test packages/ads/test/spend-cases.test.ts`: 362 passed
- `node autobuild/steps/tadk-checks.mjs time 12` (all tests of `packages/ads/`): 1781 tests in 7.9 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

Checks: exit 0

No full verify, as TADK-common.md says for a review that changes only `packages/ads` and documents. The line for the owed Fable review is in `autobuild/FABLE_OWED.md`.
