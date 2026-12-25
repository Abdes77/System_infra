# TADY · hand-over (part 41, the money: ledger, prepaid charges, renewals, refunds)

For a session that was not here. Written by chain C's track session; kept current at every step boundary.

- **Branch**: `claude/final-build-tady-c` (never push to `claude/final-build-tady`). The pushed head is complete; nothing else holds work.
- **Take over**: copy the branch, start PostgreSQL (`pg_ctlcluster 16 main start`), `pnpm install`, rebuild `erp_test`, put your branch's name and session into `autobuild/plan.json` (`branch`, trailer), then `node autobuild/ab.mjs start` and follow `autobuild/ORCHESTRATOR.md`. The rules of the run are in `autobuild/CHAIN.md`, `autobuild/CHAIN_E.md` and `autobuild/COORDINATION.md`; the design is `autobuild/SPEC.md` and `autobuild/steps/TADY-contract.md`.
- **Change of the plan between two steps**: `ab.mjs pause "<why>"` BEFORE the review gate, then the gate, then edit `plan.json` and `steps/`, `replan`, push, `resume`, `next`. `replan` refuses while a step is issued. Never leave an edited file in the tree while a step runs.

## How far

26 of 29 steps are closed; the last is TADYS14c. **TADYS15** (hardening) is built and pushed at 91b667e85 with its full verify (exit 0, 1954 s, 80,784 tests); its gate passed. Its review is done too (three more faults repaired, full verify exit 0 in 1709 s, 80,795 tests); only the gate of the review, which runs KAD15 and KAD16 on the repaired code, may be missing: `state.json` says it. The reports `autobuild/reports/TADYS15.md` and `TADYS15.review.md` settle points of the list below: the second collection of a month after a stop and a new start, a stopped tenant with hundreds of invoices, `tax_above_rest`, the rate of a dispute, invoices older than 150 days. Then TADYS16 (acceptance, Sonnet), TADYS17 (documents, Sonnet), then the closing. If a step was issued and nothing of it is pushed, `ab.mjs start` issues it again.

Readings: KAD15 0 of 10,000 tenant months, KAD16 0 minor units over 1,000 tenants, K1 0 leaks, K2 all cases (last gate of TADYS14c), full verify exit 0 with 80,733 tests.

## Reviews

Each closed step had an independent review on Opus (money steps at high). Owed: a second look on the strongest model at the money steps, one line each in `autobuild/FABLE_OWED.md` (TADY rows). A review rule holds for all: run the step's tests, plant own faults, end with the lists "ran" and "read" (board order 231).

## Open questions about money

1. **Surcharges of Google by country (484, 517, 534)**: not this track's. TADS counts them in its ceiling and in the `spendMinor` it gives to `bookSpend`; TADM raises the alarm on a platform invoice. Here only: staff compare by hand (`advertisingFunds.funds.compare`, page `/money`, not ok above 1 %).
2. **Taxes the platforms put on our own accounts (499, 502)**: nothing is held back for them in the funds; as built they are our cost. Whether a customer's prepaid money may bear a surcharge or a tax is a question for the owner's list (price, and the text the customer agrees to).
3. **Digits (499, 502, 508)**: amounts go through `currencyDigits` of `@erp/money`, never a division by 100. At the merge of main compare with the one table of pull request 216.
4. **A deletion trusts what it read at Stripe for 7 days** (`READ_DAYS`): above about 70 invoices a change there whose event was lost can be missed. TADYS15 is to try it.
5. **A stopped tenant with hundreds of invoices**: the job and staff plan all refunds at once; a run that is cut off may begin from the start. TADYS15 is to measure and repair it.
6. **A renewal paid after a stop and a new start** may be collected twice: a suspicion from reading; TADYS15 is to run it.
7. **One minor unit of tax** can be left after a loss from outside and end a refund in `tax_above_rest`; TADYS15 is to close it.
8. **A lost event about an old invoice**: a paid invoice is read for 150 days; a refund or dispute made at Stripe after that, whose event never arrives, stays unbooked. For TADYS15 to weigh.
9. **Stripe was never asked live**: everything ran against `tools/stripe-mock`. The live check exists and is described in docs/HUMAN_TODO.md TADY-6 (written by TADYS17).
10. `tenant_fn.restore_swap` does not refuse `ads_funds` (staff role only; docs/DECISIONS.md, TADYS01).

11. **A dispute in a currency with 0 digits** may be read 100 times wrong (`movedBy` in `dispute.ts`); TADYS15 is to run and guard it.
12. **The price before paying** (orders 609, 618, 648: `quote`, `setBudgetUpTo`, `openCharge`): not built here, chain E builds it after this track is in main; the places in the code are in chain C's answer on the board and in docs/DECISIONS.md.
13. **Asking TADS before each charge** (orders 677, 688; not built, TADS is not in main): every try starts in `attemptCharge` (`packages/server/src/advertising/funds/attempt.ts`). The one seam for `chargeRefusal(db, { person: false, budgetMinor })` is `mayTry` there, asked under the lock by `claimTry`, and once more in `pay` between `ensureInvoice` and `payInvoice`. Callers: `setBudget` (a person, `asked: true`) and the job's phase of tries (`job.ts`: retries and renewals). Until it is asked, a retry of a declined card can charge a tenant that staff stopped in TADS but whose funds were not stopped. Chain E keeps managed charging closed in code until then. Of the six points of order 688 this track has: 4 (`stop` can be repeated and ends collection) and the first half of 5 (never above the agreed budget); 1, 2, 3 and 6 are not built.
14. **For the owner's list**: lowering the budget and raising it again in one month charges the difference a second time and gives it back only through the next renewal (contract section 9; not changed).
15. **For TADS**: `setBudget` takes no expected fee; when staff change the fee between the page and the click the customer agrees to the new one unseen. TADS should compare the fee it showed.
16. **Gaps that stay** (sizes under `Probed:` in the report of TADYS15): a refund that comes back after a tenant was deleted; a refund made in our own Stripe dashboard on an invoice older than 150 days whose event is lost.

## Next

The steps left in order, then the closing: `autobuild/steps/CLOSING.md` (merge of main, what to compare, the ready message). Migrations of this track: 4105 to 4109; spare numbers 4172 to 4176 (orders 445, 446).

## Traps

- After a usage limit the database is usually down, and a cut agent may have left a fault it planted: read `git diff` before going on.
- A full verify takes 1,300 to 2,300 s and needs a rebuilt `erp_test`; no measure beside it.
- Unsteady tests that are not ours are named in `autobuild/FINDINGS.md` and CLOSING.md: run the file once alone, name it, change nothing.
