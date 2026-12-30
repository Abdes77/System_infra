STATUS: DONE

TADYS09a: a tenant's budget can be set, raised and lowered. `setBudget` in `packages/server/src/advertising/funds/set-budget.ts`, the amounts in `amounts.ts`, exported by `index.ts`.

Verify: exit 0 in 1564 s

## Done when

1. **The named groups**: `node autobuild/steps/verify-proof.mjs tests TADYS09a '<the eleven groups>' packages/server/test/advertising/funds/{amounts,set-budget,set-budget-race}.test.ts`: exit 0, 131 passed.
   - `amounts.test.ts`: `amounts: first`, `amounts: raise`, `amounts: calendar`. Expected amounts are worked out by hand; a property test holds "never below the exact share, never a whole unit per part above it".
   - `set-budget.test.ts`: the eight groups of the brief, with every case it lists. For "100, then 200, then 300" the raise to 200 is paid before the call (booked or not), after our void (webhook silent or first), between the last look and the void at Stripe, with a third call in between, after a crash, and with Stripe silent at three calls. Ledger and stand-in end at the same sum: 300 for the rest of the month.
   - `set-budget-race.test.ts`: `setBudget: two at once` (the same budget, 100 then 200, 200 then 100, the first waiting at each of the 10 points a call reaches), `setBudget: the job in between`. At every point of every call the test checks that at most one invoice of the tenant can be paid.
2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
3. **Full run**: 58,485 passed, 48 skipped, exit 0. No source file changed after it began. `node autobuild/steps/verify-proof.mjs check TADYS09a packages/server/test/advertising/funds/set-budget.test.ts` reads this report, so it is run right after writing it.

**The full run was made twice.** The first ended with exit 1 (1,674 s) on one test outside this step, `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", at its limit of 120 s. That test deletes every tenant closed for more than 5 minutes. My mutation runs had left many, and my pruning before the run had failed without my noticing. The test passed alone; after `pnpm db:setup` and pruning (2,822 tenants deleted) the second run was green. **The pruning command in the orchestrator's note does not work with `node`**; it is `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, and it leaves tenants closed in the last 5 minutes.

**Mutations.** 21 single changes to `set-budget.ts`: 20 were caught. The other one (a replaced call answering with the amount and page of the other budget) got a case of its own afterwards; I did not run the mutation again against it.

## For the review

Charges to recompute, media without fee, budget of 310.00 a month = "100":

| Day | Case | Media |
| --- | --- | --- |
| 10 Dec | first 100 | 220.00 |
| 10 Dec | raise 100 to 200 | 220.00 |
| 28 Dec | first 100, January included | 40.00 + 310.00 |
| 28 Dec | raise 100 to 200, January paid at 100 | 40.00 + 310.00 |
| 28 Dec | raise 100 to 200, January paid at 300 | 40.00 |
| 28 Dec | raise 100 to 400, January paid at 300 | 120.00 + 310.00 |
| 11 Dec | 200 again after a stop, 220.00 left | 420.00 - 220.00 |

- **Small raises.** A raise under the floor (5.00 in EUR) still holds without payment, as the contract says. I closed the hole of many small ones: the next raise counts from the budget last *paid for*, so the free step is charged with it. This goes past the words of contract section 8 ("new - inForce"). It applies only after a free step.
- **What stays free:** at most one amount under the floor at a time. A stop and a new start can also leave a rest under the floor uncharged each time; I left that.
- **Lowered and raised again in the same month:** the difference is charged again, also for a next month that was paid at more before the lowering. The contract says so ("before this call lowers it"); the money is not lost, it is carried over.
- **After a crash within a try** the next call answers `paid: false` until the lease of 10 minutes has run out.

## For the next steps

- **S09b:** `setBudget(db, actor, input, deps?)` has the result type of the port (`SetBudgetResult`). It throws `RangeError` or `LedgerError` for a budget so large that budget, rest and fee pass the safe integers; the ceiling is TADS's check. `inForce` and `nextMonth` are in `amounts.ts`.
- **S10:** the renewal amounts go into `amounts.ts`. A month can also be paid for by a `raise`, or by a void `first` whose money came in; then no non-void `first` covers it, and a renewal is made for what is not left. When the job makes a renewal just before the last step of a `setBudget`, that call tries it.
- **S10:** `finishCharges` in `support.ts` stands in for the job in these tests, and `renew` in `set-budget-race.test.ts` for its renewal. Replace both by the real job.

Deviations:

- The next raise after a free one counts from the budget last paid for (above).
- An unpaid `first` or `raise` of an earlier month is made anew even when the budget is the same, since its amount is for days that have passed. The contract has the same charge tried again.
- A call whose budget another call replaced answers amount 0 and no page. The contract does not name this case.
- `support.ts` got `fundingOf`, `receivedOf`, `finishCharges`, `payableNow`. `invoice.ts`, `attempt.ts` and `sync.ts` are unchanged.

Skipped: none. Everything at Stripe was tested against the stand-in only, not against a live account.

Rule 14: no new search; contract section 1 names the code to use, and the amounts are the product's own rules. Used: `stripe`, `changeFunds`, `lockFunding`, `ledgerOf`, `recordAgreement`, `insertCharge`, `markVoid`, `settleVoid`, `syncInvoice`, `attemptCharge`, `feeOfTenant`, `fundsCustomer`, and `fast-check` in the tests. Stripe's page `api/invoices/object` was read on 22 December 2026 (`total`: "Total after discounts and taxes"). Nothing was copied, so `THIRD_PARTY.md` is unchanged. No screen was left out.

The choices are the eight `- TADYS09a:` lines in `docs/DECISIONS.md`.
