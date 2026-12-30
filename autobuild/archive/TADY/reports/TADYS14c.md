STATUS: DONE

KAD16: 0 minor units of difference in 0 of 1,000 tenants, target met (exit 0, 446 s, seed 20261224)

K1 self-test: exit 0 on the whole suite, 3,073 cases: green without a leak, red with each of the four. It asked for no entry in `FAULT_CASES` or `LEFT_OUT`, so `k1-selftest.mjs` is unchanged.

Verify: exit 0 in 1727 s

The full verify ran on a rebuilt test database: 1,975 files and 80,733 tests passed, 54 skipped by themselves (29 files), none failed. No source file changed after it.

## Done when

1. **`node tools/kpi/ads-funds.mjs --only KAD16 --gate`**: exit 0.
   - 5,170 invoices, 2,175 of them lost in part. Events: 17,972 made, 19,060 delivered, 3,645 repeated, 4,524 late, 2,557 lost.
   - Tenants by history (each kind needs 50):

     | Kind | Tenants | Kind | Tenants |
     | --- | --- | --- | --- |
     | first charge | 1,000 | dispute lost with a part back | 181 |
     | raise | 713 | dispute while our refund was pending | 163 |
     | lowering | 806 | dispute of what was refunded | 442 |
     | renewal | 975 | refund whose answer was lost | 99 |
     | declined card | 595 | dashboard refund while ours was pending | 73 |
     | stop | 1,000 | void charge paid, then disputed | 96 |
     | refund that waited | 497 | paid by credit without money | 122 |
     | refund that failed | 338 | paid by credit in full | 82 |
     | refund refused | 221 | budget raised for next month | 405 |
     | refund tried again | 252 | key away over 7 days, collection ended | 100 |
     | dashboard refund | 490 | lead finding used money before the refund | 100 |
     | dashboard credit note on one line | 96 | late spending | 544 |
     | dispute | 644 | spending after the refund | 100 |
     | dispute won | 339 | lost events | 914 |
     | rounded amounts | 240 | | |

   - Below 1,000 tenants, or with a kind below 50, there is no reading and nothing is written: tests in `ads-funds ledger`.
   - The sample in `pnpm test` is `ads-funds ledger sample`: 17 histories, one or two for each plot, about a second each.
2. **`advertising funds: attack cases`**: 12 cases `TADY attack 1` to `12`, all pass. Each takes the `fingerprint` of every row of both tenants before and after; `ads_funding.alarms` is read by itself in 2, 3, 4 and 8.
   - Nothing at all changes in either tenant: 2, 3, 6, 7, 9, 10, and 4 when the event comes again.
   - 4, first time: nothing in the tenant named; the customer's own tenant keeps only the note that staff were told.
   - 1, 5, 8, 11, 12: nothing changes in the other tenant. The tenant whose own invoice is read again gets a new time of reading and an audit row (1, 5, 8), and one that staff read gets an access row (11, 12). Its money is compared row by row in 1 and 8; in 5 it loses exactly its own refund, once.

   Each guard taken out by hand and put back:

   | Taken out | Cases that fail |
   | --- | --- |
   | the tenant is the customer's, not the metadata's | 2, 3, 4, 6 |
   | a customer of two organizations leads to none | 6 |
   | the tenant named holds the invoice (`holderOf`) | 2, 3, 4, 6 |
   | a deleted tenant is no error | 3 |
   | a refund is ours only by our own row | 5 |
   | `advertising.money` on the four procedures | 9 |
   | the signature of the webhook | 7 |
   | a shared customer is not charged | 6 |

   Cases 1, 8, 10, 11 and 12 did not fail in any of these. I did not take out a guard made for them, so that they can fail is not shown.
3. **K1 and K2**: `pnpm kpi:k1 --gate` exit 0, `pnpm kpi:k2 --gate` exit 0.
   - K1: 0 leaks, 3,073 cases, tables 110 of 110, procedures 250 of 250, jobs 56 of 56. Platform functions: 141 have cases.
   - Of this track: tables `ads_funds`, `ads_charges`, `ads_funding`, `ads_refunds` (4 cases each), function `ads_fee_of` (4), jobs `advertising.funds` and `advertising.funds-closeout`, and the 8 staff procedures `advertisingFunds.*` (8 cases of 401, 4 of 403). The track has no tenant procedure.
   - K2: 100%, 19,063 of 19,063 cases.
4. **The comparison can fail**: `one row of the ledger changed by hand in the database is found` changes the tax of one row by 1 in PostgreSQL after a history; the comparison answers one fault of 1 minor unit. On made-up data each part by itself, a missing row, a double row and money that never came are found too.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. They ran before my last small change to `ads-funds-ledger.mjs`; the full verify, which holds all three, ran after it. `verify-proof.mjs check` is run right after this file is written, since it reads the line `Verify:`.

## Found and repaired

- **A lost dispute with a part back could be a minor unit off** (`dispute.ts`, `withdrawnBy`). The ledger took the proportion of dollar amounts that Stripe had rounded. Now each transaction is read at its own exchange rate. Named tests in `dispute.test.ts`: `what came back is read at the rate of its own transaction, to the unit` and `a lost dispute of an odd amount with a part back takes what Stripe took, to the unit`; both fail with the old code. When the rate has moved between the withdrawal and the return, the old way was off by far more than a unit.
- **Two readings of KAD16 missed the target before the last three met it** (3,544,185 minor units, 2 tenants; they stand in `docs/KPI_LOG.md`). That was my measure, not the product: an event about a dispute names only the payment, and the measure did not know whose it was and dropped it silently. Now it knows, and an event of nobody ends the run.

## Limits

- **A lost event about an old invoice.** The job reads a paid invoice for 150 days after the charge was made. A dashboard refund or the decision of a dispute after that is not booked when Stripe's event never arrives (Stripe tries for three days). KAD16 therefore loses no event about an invoice older than 100 days, because it runs the job less often than daily. For TADYS15 to weigh.
- **Exchange rates below 1.** Then the part that came back cannot always be told to the unit from what Stripe answers.
- **Rounded amounts.** Stripe tells only the sum of a loss, so for 240 tenants the parts are worked out by the contract's rule, written anew in the measure. The rule may give another exact result when the ledger learned of two losses only together; in this run that was so for 0 invoices.
- Other seeds, as samples of 320 tenants without a reading, before the last small change to the measure: 5150 and 90210, 0 faults each. 90210 first stopped on a dashboard credit note the stand-in refuses; the measure now passes over it, as the dashboard would.

## Rule 14:

Nothing generic was needed, so nothing was searched on npm or GitHub and no file was copied. Used: the seeded generator, lanes and processes of KAD15, the Stripe stand-in with its `signature`, the funds rig, and `fingerprint` and `changed` of the isolation suite.

## Deviations:

- KAD16 is in two new files next to the owned one: `tools/kpi/ads-funds-ledger.mjs` and `tools/kpi/ads-funds-base.mjs` (what both measures share). `ads-funds.mjs` had 1,561 lines.
- `withdrawnBy` no longer follows the letter of contract section 12 (the proportion of the sums); that stays as the way out when a transaction names no rate. The contract file is unchanged.
- The attack cases use tenants of the funds rig, not of `createWorld`: they need money at a stand-in.
- After the refactoring of `ads-funds.mjs` I ran KAD15 only as a sample (20 tenants, 3 periods, 0 faults) and through its tests; its reading in `kpi.json` is that of TADYS14b.

All choices are in `docs/DECISIONS.md`, lines `TADYS14c`.

## Skipped:

None.
