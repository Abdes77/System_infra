# Review of TADKS09B: fixed cases of the guard and the watchdog

No answer among the 165 guard cases and 79 watch cases was found wrong, and none was changed. Some rules had no case that held them; 14 guard cases and 5 watch cases were added (now 179 and 84).

## Problems found

1. **Medium: rules without a case.** I wrote a guard and a watchdog of my own from the text of Q41.110 to Q41.123 (scratch, not committed) and put about 125 single faults into them. 30 were caught by no case, so TADKS12 and TADKS13 could have made the same faults unseen. 18 of them are caught now. Expected answers were worked out by hand before my code ran on them; all agreed.
   - Settled by the plan in the brief, but in no case: an amount that can be computed still gives its cap reason while another cannot. Added: "Over the own limit beside broken data", "No rate and over the own limit".
   - Raising by next month's cost alone (Q41.120, "in any range"): "A cut in the last minutes of a month, limit 30,879" and "... 30,880".
   - Order of the rules: "Safety: a start under a stop", "A stop goes before an account that is not in the input".
   - Rule 4: "Edit rate: a start in flight is no budget edit", "Edit rate: the same budget is not over the item's", "Edit rate: a safety cut earlier in the list counts too".
   - Rule 6: "No end day: the create in the list ends 36 days ahead", "No rate: another account that spent this month and costs nothing next month", "Below the minimum: a later end day is not checked", "Figures of three days ago, running since today", "Old figures of another account".
   - Watchdog: "Old figures, only a person's campaign runs", "A managed campaign without an end day", "A daily and a lifetime budget".
2. **Small: two readings of Q41.123 were open and not written down.** Each now has a case and a line in docs/DECISIONS.md; I took the stricter reading.
   - Funds in another currency than a managed account: counts as over, `pause` with `funds` ("Funds in another currency").
   - A paused item with only a lifetime budget: what is left still counts in what could come, as it does in its worst case ("A paused campaign with a lifetime budget only").

## The 12 faults that still show in no case

- Cannot show, or only hidden behind another reason for the same answer (9): a rate missing in the own account only; a cost over 0 next month but not this month; raising by the cost to the end day alone; an unknown budget as a reason for `near` (two faults); the own worst case or the need unknown (two faults, the total is unknown then too); a malformed managed account in the funds test (the total comes first); known converted together with what could come, taken alone (the sum of the two conversions is never lower).
- Left open by the spec (3), at most one minor unit or another reason of the same refusal, except the second:
  - whether known and what could come are converted together or apart
  - whether rule 4 compares with the item's own budget or the lowest it may have while a cut is in flight (the text says "the item's budget")
  - `edit_rate` or `unknown_budget` for an unknown budget with too many edits (refused either way)

## Worked out by hand

25 guard cases and 13 watch cases, with their figures, from the spec's text and the inputs, before I looked at their `expected` or `why`. All agree. I had read the builder's report and decision lines before that, so the readings named there were known to me, and the case names were on screen.

- Guard: "A cut while the start is in flight", "Two raises of one campaign in one list, limit 42,599", "A cut after an end day in flight, limit 35,999", "A second end day after one in flight, limit 36,000", "A raise after a moved end day in one list", "A small cut at Meta ..., limit 32,599", "The same cut at LinkedIn is not raising", "A raise at Amazon has the day rule only", "E10 ..., limit 32,999", "E8 ... nearer ..., limit 34,000", "A first end day in a managed account, Google", "A raise in the last minutes of a day", "Below the minimum: compared exactly, not rounded up", "The total in dollars, an account in yen", "A converted amount is rounded up", "Figures never read, two days after the first", "An end day 36 days ahead of the local day in Los Angeles", "Next month's total and the funds", "A closed account counts against the funds: enough", "A refund puts the present state over the funds", "Broken data: a start and a pause", "Two starts in two accounts, the total fits only the first", "Safety: a small cut in a week that costs more, TikTok", "An end day over the earliest it may have now, Microsoft", "Edit rate: a small cut that costs more is judged by money only"
- Watchdog: "Known 45,000 at 23:00", "Microsoft at 22:50 needs an hour for a pause", "TikTok: rounded up per account", "LinkedIn at 21:15 looks ahead to tomorrow", "The first hour of a month, the funds count January too", "The last evening of a month, the funds count February too", "The share of the funds is this month's", "80 % of the funds left for this month", "A lifetime budget only, over the limit by 1", "Paused today and over the limit", "A malformed account beside a sound one", "A create and its start in flight", "Meta at noon"

## Also checked

- My scratch guard and watchdog gave the committed answer in all 244 cases on their first run. They take the cost of an item from `test/reference/spend.ts` (reviewed in TADKS09), so a mistake in it would not show there; the hand work above does not use it.
- The `why` lines of the cases against their answers.
- The 13 decision lines. One is milder than the words of Q41.123: the share and the test of the funds are for managed accounts only. I kept it: nothing a connected account spends is paid from the funds, managed accounts still get 15 minutes, and read literally every tenant without managed accounts would be `near` for ever. It is said openly in the builder's report.
- One consequence for the track session, not a fault: one malformed account pauses every account of the tenant (`total`), by the stricter reading.
- `test/guard-cases.test.ts` compares whole figures with the reference and is not weakened by the new cases; `test/run/guard.ts` compares whole answers. There was no `Mended:`, `Fixture corrected:` or `Reference corrected:` line to check.
- No frozen contract file changed, no file was copied, no secret is in the change, `packages/ads/src` is untouched.

## Commands

- `node autobuild/steps/tadk-checks.mjs cases guard`: 179; `cases watch`: 84; `kept spend`: 168 kept, 0 corrected; `kept item`: 26 kept, 0 corrected; `kept guard watch`: 244 kept, 0 corrected; `exports TADKS09B`: 9 values and every type; `mended TADKS09B`: 0
- `pnpm test packages/ads/test/guard-cases.test.ts`: 472 passed
- `node autobuild/steps/tadk-checks.mjs time 11` (all tests of `packages/ads/`): 2253 tests in 8.5 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

Checks: exit 0

No full verify, as TADK-common.md says for a review that changes only `packages/ads` and documents. The line for the owed Fable review is in `autobuild/FABLE_OWED.md`.
