# TADYS15 review

Three faults found, all repaired with tests. One of them came in with this step. Eleven cases were added (`TADY dodge 52` to `62`), so `dodges.test.ts` has 62.

Verify: exit 0 in 1709 s

That is a full run on a test database rebuilt just before it (80,795 passed, 54 skipped by the suite's own rules). No source file changed after it. No frozen contract file was changed, by the step or by this review.

## Problems found

1. **Serious, came in with this step: staff could never reach the older invoices of a tenant whose newest card is closed.** A call of staff now takes a few invoices, newest first. Refunds that came back from the card stood first again in every call. With 16 invoices, the newest 8 on a card that fails, eight calls paid back nothing. Before this step one call took all of them. For a closed tenant no job helps.
   Repair in `refund.ts` (`triedLast`): staff get the charges with a refused or returned refund last, the one tried longest ago first. Which money goes back is unchanged. Test: dodge 52.
2. **Medium, came in with this step: a refund could get stuck for good.** This needs three things on one invoice: a refund that had failed, a loss outside, and a credit note one unit too high. The new refund in the place of that note was then counted as the retry of the failed one. When the retry failed again, its money looked like money for a credit note, which Stripe refuses in every later call. In the case run, 330.43 of 600.00 could not be sent any more.
   Repair in `refund.ts` (`failedParts`, `quotesOf`): what failed is summed up in the order booked, never below 0, and the refund in the place of a note is booked after the retry. While a failed part waits for staff, the job does not make such a refund. Tests: dodges 53, 54, 55.
3. **Low: a refund that comes back late could still be missed.** The job read an invoice for 60 days after a refund of ours. Such a refund can wait 45 days at Stripe and come back up to 30 days after it arrived. It is 90 days now (`job.ts`). Test: dodge 56, which failed with 60.

Rules of this step that no test held, found by planted faults; the code was right and tests were added:

- one call tries each invoice once (59)
- a refund replaces a credit note only when the note is exactly one unit too high (60), the card paid enough (61) and the whole rest goes back (62)
- refunds beyond the first 20 that wait are followed in the same call, by staff (57) and by a deletion (58)

## What I did not change

- `isPaidInto` in `sync.ts` names `first` although the comparison of months alone gives the same answer in every state that can come about. It does no harm.
- An invoice whose reading fails every time still stops paying back at its batch, as the builder's report says.
- When the time of a deletion ends while it pays back, the answer is `advertising_refund_open`, whose text does not have the new sentence. The brief allowed no other text change.

## What I ran

| What | Result |
|---|---|
| `dodges.test.ts` as delivered | 51 passed |
| `dodges.test.ts` with my cases | 62 passed |
| `packages/server/test/advertising`, `packages/server/test/billing`, `packages/server-admin/test/advertising`, `packages/server-admin/test/export-delete`, `isolation/advertising-funds.test.ts` | 62 files, 1,854 passed, after the repairs; dodges 57 to 62 were added later and ran in the full run |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each; lint failed once on the format of my test, which I corrected |
| full `pnpm verify` through `verify-proof.mjs run TADYS15` | exit 0 in 1709 s |
| `verify-proof.mjs check TADYS15 packages/server/test/advertising/funds/dodges.test.ts` | ok |
| KAD15, KAD16 | not run, as the brief says: the gate runs them |

**Attempts of `Probed:` and `Repaired:` repeated my own way** (test files of my own, removed again); all held:

| Attempt | Result |
|---|---|
| Budgets of 310, 620, 930 and 930, and the job, all at the same moment | 660.00 paid once, for 930 |
| Renewal paid late after a new start, on 27, 29 and 31 December, with the sync twice, the job and the customer at once | what is left is exactly the days of December and January, each day |
| The job twice and staff twice at once, over 11 invoices | 11 notes, 11 refunds, ledger equal to Stripe |
| A dispute that comes between the quote and the credit note, in a batch of 6 | that one refused and booked as disputed, the other five paid once |
| 20,000 random disputes in JPY, rates between smallest and between whole units | none wrong beyond rounding |

**Attempts nobody had tried:** the newest card closed (problem 1); a failed refund beside a note a unit too high (problem 2); the key taken away in the middle of paying back (the closing job paid the rest once); a new start before the first batch (the money is used for the new order, nothing goes back).

How far the tax can be off: 100,000 random cases for each of 60 mixes of tax rate, fee and number of losses. Stripe's note was never more than one unit above the ledger, so "one unit" is the right limit.

**Planted faults** (each taken out again):

| Fault | Caught by |
|---|---|
| a late renewal makes no first charge cheaper | dodges 23, 24, 26, 27 and one more |
| the cheaper charge becomes a `raise` | dodges 23, 24, 26, 27 |
| `mayTry` ignores unsettled voids | five older cases of the folder |
| `refund_after` goes with the first batch | dodges 34, 35, 36 |
| the job forgets that something is left | dodges 34, 36 |
| what already went back is ignored in a quote | one older case of the folder |
| every rate of a dispute is believed | dodges 43, 45, 46 |
| a disputed invoice is not read for longer | dodge 48 |
| a raise always becomes cheaper | dodge 33 |
| a refund replaces a note although nothing went back | two older cases of the folder |
| one call tries an invoice twice; any height above; card part ignored; part of the rest | none before; now 59, 60, 61, 62 |
| later waiting refunds not followed, by staff or by a deletion | none before; now 57, 58 |
| my own repairs taken out (order for staff, order booked, floor of 0, 90 days) | 37 and 52; 53; 53 and 54; 56 |

## What I read

- `autobuild/steps/TADYS15.md`, `autobuild/reports/TADYS15.md`, the diff of the step, section 11 and part of section 12 of `autobuild/steps/TADY-contract.md`, `autobuild/steps/verify-proof.mjs`
- in `packages/server/src/advertising/funds/`: `refund.ts`, `refund-rows.ts`, `sync.ts`, `job.ts`, `dispute.ts`, `loss.ts`, `deps.ts`, `attempt.ts`; the changed parts of `deletion.ts`; parts of `staff.ts`, `set-budget.ts`, `charges.ts`, `amounts.ts`, `renewal.ts`, `book.ts`
- callers: `packages/server-admin/src/procedures/advertising/funds.ts`, the refund lines of `packages/api-contract-admin/src/advertising/funds.ts`, the pay back dialog in `apps/admin/src/routes/money/actions.tsx`
- `packages/db/migrations/tenant/4105_ads_funds.sql`
- tests: `dodges.test.ts`, parts of `support.ts`, `refund-failed.test.ts` and `deletion.test.ts`; the first part of `tools/stripe-mock/money-back.mjs`
- Stripe's page on `exchange_rate` (https://docs.stripe.com/api/balance_transactions/object): the quotation in the builder's report is right

Also written: three lines `TADYS15 review` in `docs/DECISIONS.md` and the line in `autobuild/FABLE_OWED.md`.
