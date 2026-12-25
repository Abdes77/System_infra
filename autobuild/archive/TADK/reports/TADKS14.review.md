# Review of TADKS14

One small fault mended in `src`, two promises in comments corrected. No answer was found that lets more money be spent than a limit,
the total or the funds allow. The search in `largestBudget` is right.

## Found and changed

1. **Low, mended.** `largestBudget` looked only up to the account's limit for a campaign that is only being made (its create is in
   flight). Made with 500 and no account limit it gave 0, "none", though the guard allows every budget up to 500 because none
   raises anything; with a limit of 300 and no total it gave 300. The comment and the decision promise the largest that raises
   nothing. It now looks up to the budget the campaign is made with. Test: `budget-search.test.ts`, "gives a campaign that is only
   being made what it is made with where there is no limit"; the code before gave 0 there.
2. **Low, comment and decision corrected.** With `endDay` the answer was said to be lower than the largest only for an item with a
   lifetime budget. It also happens without one: at Google at 23:45, when the change works on the next day (0 given, 2 would fit).
   2 of 88,500 generated states, and 1 with a lifetime budget. Never higher. The search stays: in doubt the lower one.
3. **Medium for the caller, comment, decision and test added.** The day of `fundedUntil` is for all campaigns together, as Q41.125 says,
   but the guard judges one move after another and counts the others as they are. Two campaigns of 1,000 at Amazon on 16 January
   that end on the 17th and the 27th, funds 28,000: the day is the 22nd, and the guard refuses the first its move with `funds` until
   the second was moved nearer and that is confirmed. The generated test uses one campaign only and says so, the report did
   not. Test: `funded-until.test.ts`, "is a day for several campaigns when the moves to an earlier day go first".

Mended: packages/ads/src/budget.ts: `largestBudget` gave less than the largest that raises nothing for a campaign that is only being made
Plan changes needed: none in a brief; the stand-in of TADKS16 must send moves to an earlier day first and wait until they are confirmed (the comment of `fundedUntil`, which its brief lists, says it)
Settled details: the three lines "TADKS14 review" in docs/DECISIONS.md

Checks: exit 0

`pnpm test packages/ads/`: 3,560 tests pass; `--only typecheck`, `--only lint`, `--only check`: each exit 0. `tadk-checks.mjs` with
`spot budget`, `signatures largestDaily fundedUntil`, `speed 5`, `kept spend item guard watch`, `exports TADKS14`, `hardlimit`,
`mended TADKS14`, `types`, `run spend item guard watch`, `time 20` (11.7 s): each exit 0. No full verify: only `packages/ads` and
documents were changed (TADK-common.md).

## The search in `largestBudget`

- Read against `spend.ts`, `item.ts` and `guard.ts`: after `set_budget` the cost falls with a higher budget only where `afterChange`
  goes from the whole period to the days left, at a budget equal to `previousMaxMinor`. The three parts cut exactly there. Also with
  a change that works on the next day (`shareUp`): inside a month its share is at most 1. From January into February at Google it
  is 1.2; then `previousMaxMinor` is never under the budget, and equal to it only at 0. "Raises nothing" and each cap hold up to
  some budget and not after it inside a part, so either of them does too.
- Own run against trying every budget with the guard: 93,000 states of the step's generators with new seeds (88,500 before the
  mending, 4,500 after it). Without an end day: no difference. With one: never higher, 4 times lower (point 2).

## By hand, from the text of the spec

- `largestDaily`, 10 February 2027, limit 100,000, 20,000 spent, so 80,000 for 19 days of February and 100,000 for March. All as the code:
  - Google: min(2 x 19, 30.4) = 30.4: 2,631.
  - Microsoft and Amazon: min(38, 28) = 28: 2,857.
  - Meta: March 7.25 + 3 x 7.25 + 4 x 1.75 = 36: 2,777 (February 23.25: 3,440).
  - TikTok: March 7 + 21 + 5 = 33: 3,030. LinkedIn with an end day: March 62: 1,612.
- `largestMovableDaily`, limit 98,000: `moveBy` 4: 6 + 2 + 28 = 36: 2,722. `moveBy` 17: 30 read, 2 for the 16th, 2 for today, 15 days
  left = 49: 2,000. As the code.
- E4, limit 40,000: 16,000 + 2,000 + 2,000 + 22 x b: 909. As the code.
- E3 with 42,022: to 1,000 again 18,000 + 31,000 = 49,000 does not fit; 1,001: 20,000 + 22 x 1,001 = 42,022 fits. As the code.
- `fundedUntil`, two campaigns of 1,000 at Amazon from 16 January, funds 28,000: 4,000 a day, 7 days: the 22nd. As the code.

## Also looked at

- The tests: every count of the brief is there, `fc.assert` is waited for, the need of `fundedUntil` is worked out by
  `test/reference`, and nothing was loosened. The build has no `Mended:`, `Fixture corrected:` or `Reference corrected:` line.
- No second formula, no copied file, no new dependency, no frozen contract file, no code outside the step.
- `autobuild/FABLE_OWED.md` has its line.
