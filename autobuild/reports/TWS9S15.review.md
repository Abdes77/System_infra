# Review of TWS9S15

Three problems found and fixed in `tools/kpi/payments.mjs` and `tools/kpi/test/payments.test.ts`, one line added to `docs/DECISIONS.md`. No product code was touched, no frozen contract file changed, nothing was copied from elsewhere. The product shows 0 for all five counts after the fixes too.

## Found and fixed

1. **Medium: the order of looks was measured for disputes only, not for refunds.** With `takesRefunds = money` in `facts.ts` (an older look may lower or raise what was given back) a run of 150 gave 0. Two causes:
   - The reading compared only the sum of the `refunded` effects. A total that falls and rises again has the right sum. Now more told as come back than the refunds that failed is `effectWithoutPayment`.
   - No history made such a meeting. The step "a look overtaken" now also gives a part back by hand after a dispute that was won, before the older look is stored. It is a happening of its own, so a recording run without it records nothing. The story always ends its dispute as won; lost ones still come by chance.

   The same fault then gave 2 and 5 (seeds 901 and 902). One new test.
2. **Medium: "every kind of history met" failed now and then.** Beside typecheck, lint and check (seed 96135) the run of 150 exited 0 but printed `never met: a sum that differs given back in full; accepted when the money came back`. Refunds and decisions whose process was killed were sent again at most five times, without a pause. All lanes share three apps, so one kill ends many requests, and a repeat could meet the process that was just ending. A debug run of the seed showed a story using up its tries. Now ten repeats, 100 ms apart. The five runs of 150 since then met everything, two of them beside the other checks. No unit test: the class is not exported.
3. **Low: rules of the reading without a test.** I changed the reading in 53 places, one at a time. 12 changes passed the tests, among them the sum in an effect, `differs` or `waiting` told after the money, each condition of the disputes, two calls that accept at once, and which failed refunds by hand are taken off a look. Tests were added; now all 53 are noticed. No rule was wrong.

## Not judged, and left so

- **A sum accepted while a refund of ours is reserved and not yet at Stripe.** With the check `refund_under_way` taken out of `accept.ts` a run of 150 gave 0. The brief judges by what the books showed, and they show nothing yet. Only the product's own test covers it (`packages/server/test/tenant-payments/accept.test.ts`).
- **Two refunds for one of our rows that lived together, of which one failed later.** The brief says "live", and the end looks right. `refundedBeyond` still counts it when both together exceed what came in.
- **The second guard, `isBehind`, taken out alone** gave 0 (run before fix 1, not repeated). It matters only when two looks read the list in the other order than they began, which the harness does not force.
- `--dry --gate` exits 0 also when a kind was never met; only a recording run refuses. The line `never met` has to be read.

## For TWS9S08b

Read in the code, not seen in a run: `isBehind` (`facts.ts`) knows a failed refund only when it is one of ours. When a refund by hand fails between the list readings of two overlapping looks, and the one that began later read first and is stored last, the total rises again until the next look. The new rule would count it.

## Checked and right

- Nothing of the old reading became softer. `account_closed` excuses a refund only on an account the books show as revoked. `expired` for a revoked account needs that no money came in. The report says two refunds for one row counted before "also when one had failed"; the old code ignored failed ones too, so nothing changed there.
- The new rules take what is right from the books of the stand-in. "Accepted" comes from the harness's calls and the time in the id of the effect.
- A history that breaks off throws and ends the run without a reading.
- Moving the clock and ageing runs that nobody has in hand skip only waits.

## Faults put in (a copy outside the working tree, deleted; 150 histories each)

| Fault | Result |
| --- | --- |
| acceptance ignores a dispute | `effectWithoutPayment` 2 |
| acceptance does not look first | `effectWithoutPayment` 3 |
| another currency accepted | `effectWithoutPayment` 10, `wrongState` 4 |
| `waiting` told at every look | `effectWithoutPayment` 111 |
| a failed refund still counts | `effectWithoutPayment` 10, `wrongState` 24 |
| payments of a revoked account never end | `wrongState` 3 |
| order of looks not kept for refunds | 0, after fix 1: 2 and 5 |
| `isBehind` taken out alone | 0, see above |
| accepted while a refund is under way | 0, see above |

I did not repeat the builder's own four faults.

## Commands, on the final code

- `pnpm test tools/kpi/test/payments.test.ts`: 56 passed.
- `tws9-par.sh` with typecheck, lint, check and the run of 150: four times `ok`, `never met: nothing`, all counts 0.
- `--histories 1000 --dry --gate` (seed 864401): exit 0 in 160 s, `never met: nothing`, all counts 0; 200 kills, 90 waited, 178 differed (71 accepted), 377 with a refund or dispute made in Stripe, 82 refunds failed later. Not a recorded reading.
- SIGINT after 22 s (before fix 2, which does not touch the clean-up): exit 1. No process, database `erp_payments_kpi` or folder left, also after the last run.
- `autobuild/kpi.json` and `docs/KPI_LOG.md`: same md5 as before.
- The full `pnpm verify` was not run, as the brief says for the reviewer.
