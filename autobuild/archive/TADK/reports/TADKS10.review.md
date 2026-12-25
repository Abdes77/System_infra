# Review of TADKS10: cost of an item

One money fault found and mended: in one situation a platform that keeps its published rule could spend more than `accountRange` said. Everything else that I checked holds.

Checks: exit 0

(`pnpm test packages/ads/`: 2,575 tests; `node tools/verify.mjs --only typecheck`, `lint`, `check`; and of `tadk-checks.mjs`: `cases item`, `cases spend`, `spot item`, `run item`, `kept`, `exports`, `mended`, `time 13`: 7.7 s. No full verify, as TADK-common.md says. After the last run only this report was written.)

## Problems found

1. **High (money): a change in flight just after a cut that works after midnight.** Mended.
   - A cut confirmed in the last minutes of a day works after midnight, so tomorrow's row still holds the old budget (Q41.112). When another change is then in flight, state B counted `f x b*` for what tomorrow can spend before it. The platform may spend `f` x the old, higher budget.
   - Microsoft, 31 January 23:40, 9,000 cut to 500, a raise to 1,000 in flight at 23:45: February was 30,000 (32,000 by state A), and 18,000 + 28,000 = 46,000 can be spent.
   - Google, 10 January, same amounts: 49,000 before; now 18,000 + 18,000 + 21,000 = 57,000.
   - Meta, Sunday 17 January, same amounts, end day the 23rd: now 15,750 + 15,750 + 6,250 = 37,750.
   - It can happen in ordinary use: at Google a cut followed by a moved end day of the same campaign is enough. No rule of the spec makes a caller wait until the first change has worked.
   - Changed: `withChangeInFlight` in `packages/ads/src/spend.ts` takes the higher of `b*` and the day's own row. The reference has the same rule. The three cases above are tests in `packages/ads/test/spend.test.ts`; all three fail on the code as built. No fixed case changed.
2. **Small: a correction without a test of its own.** An ended item with only a lifetime budget (Q41.111, 2 with 6) was held by the comparison with the reference alone. Three direct cases added.

Reference corrected: Q41.113, state B, a change that can work after midnight: `f` x the higher of `b*` and that day's own row, not `f x b*`; arithmetic above and in docs/DECISIONS.md.

Plan changes needed: the builder's report asks for four stricter rules in autobuild/SPEC.md (Q41.112, Q41.113). This is a fifth: in state B, "plus `f x b*`" becomes "plus `f x max(b*, B(that day))`", also for a day after midnight inside the present week or month. No number of `tadk-checks.mjs` changes.

## How I looked for more

I wrote a day-by-day model of a greedy platform (scratch, not committed): one item, zone UTC, up to five changes of budget, status and end day, lost answers, late figures, many changes in the last minutes of a day.

- Code as built: breaches at Microsoft (5 of 40,000; one of them 63,000 spent against 47,000) and at Google (2 of 40,000), all of the kind above.
- Code as mended: 0 breaches in 80,000 histories per platform, for this month and next.
- Limits: it assumes that changes work in the order sent, and that one in flight works no later than `now` + `effectMinutes`. It is no proof; that is KAD1.

## Worked out by hand

All agree with the code.

- Google, budget 999 on the 20th: 18,000 + 2,000 + 2,000 + 12 x 999 = 33,988; budget 1,000: 20,000 + min(24,000, 33,000) = 44,000
- Meta, the same with 999: 34,736.75, so 34,737
- Paused, `b` 1,000 over rows of 500: 18,000 + min(2,000, 12,400) = 20,000
- `itemAfter`, Google, sent 28 February, confirmed 2 March, 100 to 1,000: `previousMaxMinor` 600, then 2 x 600 + 30,000 = 31,200
- The three cases of problem 1

The builder's five `Reference corrected:` lines, each checked by hand, are right and stricter than the text or equal to it:

- Q41.112, `x` for a month begun in between: 31,000 - 30,000 = 1,000
- Amazon in flight: 31 x 3,000 = 93,000
- Google, a change that may work on 1 March: 2,000 + 31,000 = 33,000
- Google, a change after the midnight of 1 January: 2,000 + 2,000 + 30,000 = 34,000; Meta on a Sunday 9.75 budgets
- An ended item with a lifetime budget only: min(2,000, 1,500) = 1,500

`Mended:` (the calendar of the reference keeps its texts): speed only, no answer changes.

## For later steps, not changed

- A `create_campaign` in flight has no row for the days before today, as Q41.113 writes it. If a create and its start are still in flight on the next day, the caller must list the campaign with its rows, or yesterday's spending is not counted until it is read. The builder wrote this in docs/DECISIONS.md; the step that keeps the items has to do it.
- I did not open the vendors' pages again; the quotes in `spend.ts` agree in substance with the spec and the comments in `capabilities.ts`, but their exact words at Google (the sentence on a changed budget), Microsoft, LinkedIn and Amazon rest on the builder's reading.

No frozen contract file was changed by the step or by this review. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. The line for the owed Fable review is in `autobuild/FABLE_OWED.md`.
