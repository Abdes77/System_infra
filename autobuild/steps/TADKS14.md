# TADKS14 · Budgets and funded days

## Outcome

The planner and the runner can ask for the largest daily budget that fits (`largestDaily` for a new
campaign, `largestMovableDaily` for a new one whose end day will be moved, `largestBudget` for a running one) and for the last day the money pays for (`fundedUntil`),
and the guard agrees to the unit.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 583 to 625 (Q41.124, Q41.125) and 512 to 525 (case E4)
- docs/DECISIONS.md, the lines of the steps whose cases judge this one: `grep -n "^- TADKS09B\|^- TADKS13[AC]" docs/DECISIONS.md`.
  Some answers go beyond the spec's words; those lines say how and why
- docs/design/part-41.md lines 256 to 264 and 2002 to 2006
- packages/ads/src/spend.ts, src/funds.ts, src/guard.ts, src/item.ts; the lines `Provides:` of
  autobuild/reports/TADKS11.md and TADKS12.md

## Owns

- packages/ads/src/budget.ts, src/index.ts, test/budget.test.ts, test/hard-limit.test.ts, test/exports.test.ts;
  docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package
- packages/ads/test/fixtures/**/*.json except as TADK-common.md allows

## Interfaces

- `largestDaily`, `fundedUntil`: signatures of design 14.5. `largestBudget(input, accountId, objectId,
  endDay?)` and `largestMovableDaily({ platform, limitMinor, spentThisMonthMinor, startDay, moveBy })`:
  signatures and meaning of Q41.124.
- **Honest comments.** On `largestDaily`: at Google the end day of a campaign with this budget cannot be moved;
  to plan one that runs on, ask `largestMovableDaily`. On `largestBudget`: without `endDay` the same holds; with
  it, both changes fit when they are made on one day. On `largestMovableDaily`: what `moveBy` promises, and
  that total and funds are not looked at.
- `largestDaily` is for an item with an end day: Meta 1,751 and 1,951, not 1,804 and 2,016.
- `fundedUntil` at Google counts what moving the end day itself costs (`itemAfter`), or the guard would refuse
  the day it gives; the need can fall when `D` is the present end day, so look from the latest day down.
- Since TADKS13A `sumsOf(ledger, costs, accountId)` in `src/guard.ts` takes the ledger, not the input, and gives `month` and `next`
  (a number or null), `isLeft` (that month is one others have left), `lacksRate`, `isTooLarge`; `Ledger` has `turn`. Since TADKS13C
  the guard judges next month as the dearest month for campaigns without a near end day: `largestBudget` follows
  it because it asks the guard's functions; `largestDaily` is for a campaign with an end day and does not change.
- All four ask the functions of TADKS10 to TADKS13C. No second formula. If halving needs the cost to
  grow with the budget and somewhere it does not (a changed budget starts a new allowance), prove the
  answer is still the largest that fits, or search so that it is; a budget too high is the mistake
  that costs money, so in doubt the lower one.

- **Accounts in two months** (Q41.114, Q41.118, Q41.124): while the total of the account's month is not known, `largestBudget` gives
  the largest budget that is not raising. Its comment says that the caller changes and pauses nothing because of
  that answer, but asks again when all accounts are in one month. `largestDaily` and `largestMovableDaily` know no other
  account: their comments say that a start in those hours is held by the guard. `fundedUntil` is not touched by it:
  funds have no month.

## Done when

- `node autobuild/steps/tadk-checks.mjs spot budget`,
  `... signatures largestDaily fundedUntil`, `... speed 5`, `... kept spend item guard watch` and `... exports TADKS14` pass
- property over at least 1,000 generated limits, days and platforms: the guard allows a start with
  `largestDaily` and refuses it with one minor unit more (limits large enough for the smallest budget)
- `largestBudget` equals the result of trying every value for limits up to 300 minor units, on at least
  200 generated states with changes in flight, some at a month end with accounts in two months, with E4's shape and with a budget equal to `since`'s `p`
  (the jump TADKS10 shows). For a change to it the verdict holds none of the four caps and not `funds`,
  and for every higher value up to the limit it holds one of them. `allowed` is expected only where
  nothing else applies: such small budgets are `below_minimum` in `USD`, so those cases use an account
  and a total in another currency. Keep the states small (one or two accounts) and split them over
  several tests: that is some 60,000 guard answers
- `test/hard-limit.test.ts` of TADKS13 also covers `largestDaily`, `largestMovableDaily`, `largestBudget` and `fundedUntil`, and
  `node autobuild/steps/tadk-checks.mjs hardlimit` passes
- the report has the line `Plan changes needed: ` (this step closes the money half: which later brief no
  longer fits the code, or `none`)
- `largestMovableDaily`: the numbers of Q41.124; property over at least 500 generated limits, months and
  spending patterns at Google: with its budget the guard finds no cap for the end day moved on any of the days
  1 to `moveBy`, and with one unit more it finds one for the greediest pattern; at the other platforms it
  equals `largestDaily`
- `largestBudget` with `endDay`: after a change to it, applied, the guard allows the move to `endDay` on the
  same day as far as caps and funds go
- `fundedUntil`: the need on its day is covered and on no later one; each null of Q41.125 has a case;
  no answer is later than 35 days; several accounts in different zones; and the guard finds no `funds` for a
  `set_end_day` to that day, at Google too
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- Deciding when to change a budget (tracks TADS, TADP).

**Fable owed**: independent review of the four functions (money), above all the search in
`largestBudget`.
