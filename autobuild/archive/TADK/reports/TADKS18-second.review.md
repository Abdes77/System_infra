Verdict: the changed lines of e46e6c659 are right for every state a real account can be in; two gaps in hostile states were found and mended, both to the stricter side; both proofs show 0 violations on the mended tree.

"Honest rule" below means: the same formulas with `previousMaxMinor` unlimited (over the maximum, the days from the
change on count by the rule of a single day). E = 3,225,806,451, the highest budget of which 31 days are not over the maximum.

## What each change does to a verdict

1. `readable` in `item.ts`, called in `sentAgain` and after any other budget or end day. Up to 100,000,000,000: no
   effect, every answer equal to the old code. Over it, with every row and the budget at most E: the amount becomes
   100,000,000,000 and the account can be computed, where the old code called it malformed.
   - `guardChanges`: raises that were refused with `unknown_budget` are judged by the caps; a cut that passed because
     nothing could be compared is judged too.
   - `watchSpend`: no `pause`, `blind` for that cause alone any more. `worstCase`: figures in place of null.
   - `largestBudget`: the largest that fits, in place of the largest that raises nothing.
   With a row or budget over E it stays unreadable, as before.
2. `MOST` in `spend.ts`: only exported and described; the value is the same, and so is every check that uses it. Not in `index.ts`.
3. `MOST_DAYS` = 31 is right for weeks and months: the bound is the maximum times the factor of a day, and no period has more
   days from the change on. Rows of all months, the new budget and the rows for days to come are looked at, so it errs to the safe side.
4. `decide` in `guard.ts` answers as the loop body did. `count` now runs after `worstCaseOf`; it only replaces
   `ledger.costs` and never changes the map or the sums the verdict was made of. The order of the members is the same.
   In 9 of 10 generated states all answers of old and new code were the same bytes, lists of 4 changes among them; no verdict
   that had figures in the old code got other figures.
   Asked alone, `decide` leaves only memories (`book.alone`, `ages`) that do not depend on the change.

**Can a figure become lower?** Not against the old code: where it had a figure, the figure is the same. Against the honest
rule, no at the moment `itemAfter` writes; the claim "the rule of a single day is the lower one with either amount" is right there.
It is not right for ever:
- After a raise on the same day to more than E, the amount stays at the maximum and the figure can be lower. It is then
  at least the factor of a day times the maximum (1.25 to 2 x 100,000,000,000), over any limit an account can have, so the caps answer
  the same. Seen only in that size.
- When far more was read than the rule of a day allows, the same holds. One exception: a Meta week that began in the
  month before. 1,000 a day, sent again on 26 April, 100,000,000,000 read on each day: 21,750 for May in place of 23,500. A value
  sent again ONCE gives 21,750 in the old code too (Q41.111, 4c), so it is the spec's figure; left as it is.

## Findings

1. **Low, mended: a broken amount was made a sound one.** `NaN <= MOST` is false, so `readable` went on and answered the
   maximum. `since.previousMaxMinor` NaN, undefined, Infinity or 100,000,000,000.5 with a budget of 1,200 on the same day: the old code kept
   the value (account not computable, Q41.116), e46e6c659 wrote 100,000,000,000 and raises could pass.
2. **Low, mended: a doubt was lost.** `isInDoubt` compares `previousMaxMinor > row`. When the amount stopped at the maximum and the
   row of that day is the maximum too (sent again and again, then the largest budget on the same day), that is false, and a cut
   or a nearer end day passed as "raises nothing" in an account over its limit, where the honest rule refuses. 13 such verdicts in
   450,000 generated states, and 3 times a `largestBudget` higher than by the honest rule. It needs a budget
   of 100,000,000,000 a day and never let more be spent.
3. **Low, mended: the call after another value had no test.** With `readable` taken out there, all 4,312 tests passed.
4. **Note:** a whole number over the maximum in a `since` that is handed in is limited as well at the next change of that day. The old
   `itemAfter` wrote such numbers itself, and the rule of a day holds with it, so I left it.
5. **Note:** mend 2 is also stricter for a campaign whose budget truly was 100,000,000,000: 145 verdicts of 390,000 states went
   from allowed to refused with the same figures. A pause is not touched.

## Compared with the first review and docs/DECISIONS.md

Read after my verdict stood. I agree with the finding (values sent again make an account unreadable), with the bound and
with `decide`. I differ in one sentence: "so no figure changes" / "no figure gets lower" is true when the amount is written, not after
a later raise on that day (above). Its planted faults named `readable` off and always on; the one call without a test,
the broken amounts and the lost doubt are not in it.

## Planted faults, one at a time, each taken out again (sum of `git diff` the same after)

In `test/hostile.test.ts` unless another file is named; * marks a test written in this review.

| Fault | Red | Seen by |
| --- | --- | --- |
| `readable` never limits | 11 | "the same value sent again and again ...", * "an amount too large to read is kept when ..." |
| `readable` always limits | 24 | the same *, `raise.test.ts`, `spend.test.ts` |
| rows not looked at | 8 | * "... a day of another month / a day to come", `spend.test.ts` "agree with the reference" |
| budget not looked at | 11 | * "... the budget of a paused item", `raise.test.ts` "sent again it never costs less" |
| `MOST_DAYS` 30 | 4 | * only, all four cases |
| limited to the highest budget, not to `MOST` | 5 | * "an amount too large to read ..." and one more |
| not called in `sentAgain` | 10 | "the same value sent again and again ..." and * |
| not called after another value | 0, then 1 | no kept test; * "another value after one sent again and again ..." |
| `MOST` ten times as high | 15 | `guard.test.ts` "a new budget of 1000000000000, also when it is lower", * |
| `MOST` a tenth | 73 | `guard.test.ts` "a sum of two amounts that is too large" and others |
| mend 1 out | 1 | * "an amount of `since` that is none is not made one" |
| mend 2 out | 1 | * "the largest amount leaves it in doubt ..." |
| refused changes counted | 18 | `guard.test.ts` "no selection of the allowed changes passes a limit" |
| `worstCase` from the costs before the change | 206 | `guard.test.ts` "the fixed cases of guardChanges" |

## Readings of the proofs, on the mended `src`

- KAD1: 0 violations in 100,000 histories, seed 19 (0 without the watchdog); 941,729 months and 55,716,071 moments; a raise allowed in 87.3 %,
  refused in 94.3 %; `not_explained` 0; 583 s. The counts are those of the kept reading, so the mends change no answer there.
- Independent proof: 0 violations in 20,000 histories, seed 41; 448,880 guard calls; all six spoiled guards found
  (histories 261, 117, 180, 138, 1672 and 9); 161 s.

Mended: packages/ads/src/item.ts: `readable` leaves what is no whole number as it is (finding 1)
Mended: packages/ads/src/guard.ts: `isInDoubt` takes the largest amount for a doubt always (finding 2)
Reference corrected: Q41.116: `readable` in test/reference/spend.ts leaves NaN, Infinity and fractions as they are; no amount in any case differs

Frozen contract files changed: none. Copied files: none.

## Ran

- old code (3473d654d), new code and the honest rule against each other in generated states: 1 to 22 changes, most of them the same value sent again,
  up to three days late, six platforms, four zones, month ends and weeks over a month edge, budgets 0 to the maximum and E-1, E, E+1, null budgets, lifetime
  budgets, rows for days to come, budgets changed outside `itemAfter`, changes in flight that worked or got lost, reads up to the maximum a day.
  As committed: 450,000 states, findings above. Mended: 600,000 and 390,000 states (partly the same seeds): where the old code had figures, the
  same figures; no single change allowed that the honest rule refuses; no `largestBudget` over the honest one; no different act of `watchSpend`; no throw
- the 14 planted faults above
- `node tools/kpi/ads-kernel.mjs --histories 100000 --seed 19`: exit 0; `autobuild/kpi.json` and `docs/KPI_LOG.md` put back
- `node --import tsx packages/ads/test/independent/run.ts --histories 20000 --seed 41`: exit 0
- `pnpm test packages/ads/`: 4,313 passed, 29 files, 21.9 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- not run: the full `pnpm verify`

## Read

- e46e6c659 in `packages/ads`; `item.ts` and `spend.ts` whole; `guard.ts` from the looks to the end; `budget.ts` from `largestDaily` on; the answers of `watch.ts`
- `test/hostile.test.ts`, `test/guard-inputs.ts`, parts of `raise.test.ts`
- SPEC.md Q41.110 to Q41.113, Q41.116, Q41.117 (rules 1 to 7), decision 30; the index lines of Q41.114 to Q41.125; TADK-common.md
- after my verdict: TADKS18.review.md and the TADKS18 lines of docs/DECISIONS.md
