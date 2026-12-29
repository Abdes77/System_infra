# TWS9S10b, review

The documents were read beside the code (`packages/server/src/tenant-payments/`, both routes, the contract), the reports of the track, autobuild/kpi.json, docs/acceptance/suites.json and docs/KPI_LOG.md. Eight points were changed, all in documents. No code, no test and no frozen contract file was changed.

This report was written a second time. The gate had refused the first try because its check for removed lines counted corrections of the step's own sentences; the script took the report and the changes out, and the track session put the changes back. I made my edits again on a copy of the committed files: all four documents are the same to the byte, so `git diff HEAD -- docs` is exactly the eight fixes below. Nothing had to be repaired.

## Found and changed

1. **docs/RUNBOOK.md, "Switch off" (serious).** It offered removing `STRIPE_CONNECT_SECRET_KEY` as a way to switch every tenant off. That does not stop orders: `preparePayment` asks for the feature and the stored account, never for the key. An order begins, its payer reads that the payment cannot be made, and it ends unpaid after 65 minutes. The section says so now and names the override. The matching sentence in docs/ARCHITECTURE.md says what "switched off" means.
2. **docs/RUNBOOK.md, running payments without the key (serious).** "Anything older has to be checked in Stripe" was wrong for open payments: their look is put off by six hours for as long as the key is missing, at any age. The limits hold for payments that were paid before. Corrected.
3. **docs/RUNBOOK.md, a key Stripe does not know (medium).** The table sent the reader from `session_refused` to the platform's key. A 401 raises no alarm: payers get a 503, and only the log says `http_401`. Added, and the row now speaks of the key's access to the account.
4. **docs/HOWTO.md, lock order (medium).** TWS9S09 warned that a change that touches an order and then its payment can deadlock with an event. The HOWTO did not pass it on, and it asks for `forgetPayer` in such a change. Added for both.
5. **docs/HOWTO.md, handlers and input (small).** `refunded` can come without `paid` (a sum that differs was given back); after `acceptPayment` the sum is `p.receivedMinor`; `commandId` is a lower-case UUID.
6. **docs/ARCHITECTURE.md (small).** The rewrite lost how our ids travel to Stripe (`client_reference_id`, `metadata.erp_payment`, `metadata.erp_refund`), which the runbook relies on. Restored.
7. **docs/HUMAN_TODO.md, 12.TWS9-1 (medium).** Somebody who is not a developer could not tell where the key and the signing secret come from. Added, marked as written from memory, with the difference between test and live mode, and why no other event type is added.
8. **docs/HUMAN_TODO.md, points to tick (small).** Five `Not confirmed:` points of the reports of S01, S01b and S04 had no line to tick: the largest amount, `idempotent-replayed`, a key used again with other values, the list of configurations, refunds of a disputed payment. Added. Smaller points of S01 (which events a refund sends and in what order, the codes for an unknown account, the life of an account link) still stand only in its report.

## Does the corrected check still protect the lines of other tracks

Read: `git log -1 -p -- autobuild/plan.json` (559612860). One line changed: the base of `git diff --numstat` is f6e378fd4, the commit before the step, instead of `HEAD`. I did not edit the plan.

- **Yes, for the five files it names** (docs/HOWTO.md, docs/RUNBOOK.md, docs/HUMAN_TODO.md, docs/DECISIONS.md, autobuild/UI_DEFERRED.md). Every line that stood there before the step, whoever wrote it, still fails the check when it is removed or changed. What it now lets pass is a change of lines the step itself added. It also sees more than before in one way: with `HEAD` it could not see a removal that the step's own commit had made.
- Run by me: 0 lines removed in all five, exit 0.
- **It does not name docs/ARCHITECTURE.md and docs/BUILD_REPORT.md**, and did not before the correction either; the step may rewrite text in both. Compared by hand with f6e378fd4: in docs/ARCHITECTURE.md the 19 removed lines are all inside the track's own section; in docs/BUILD_REPORT.md the 11 are rows of the suites table, written again with other result and seconds cells (the step's report says twelve).
- The base is a fixed commit. If `main` is merged and this check is run again, lines that `main` removed would fail it; that would be a false alarm, not a gap.

## Checked, no change

- **The HOWTO example.** In the first try both code blocks were taken out of the document into temporary files, with the three named functions of the module filled in. `tsc` of `packages/server` found no error, and two tests passed against the stand-in: the test block as written; `buyTicket` twice with one command gives the same address, and `account_not_ready` with the feature off. The files were removed. The blocks have not changed since, so this was not run again.
- **TWS9S10, which had no reviewer.** Its K1 to K7 and KWS20 readings agree with autobuild/kpi.json, its suite results and times with docs/acceptance/suites.json, and the K3 to K6 and KWS20 lines with docs/KPI_LOG.md. K1 is `fail` with `timedOut` in suites.json; the time of the complete run, 245.8 s, stands only in its report, and kpi.json has its 3469 cases and 0 leaks. The figures it gives for `main` agree with kpi.json of 2e056ed73 and d156b873f. I found nothing called passed that was not run. No suite was run again.
- **Table of suites.** The changed cells and new rows are those of suites.json. The text column of `test:e2e` still says 96 passed (an older reading; the run had 191), which the track's section says of that column in general.
- States, order of looks, times of the jobs, alarm and notice codes, event types, idempotency keys, tables and the seam (`seams.ts` lines 25 and 31) are as in the code.

## For the chain session

- For TWS10, missing in the step's report: lock the payment before the order wherever one change touches both (TWS9S09). The other order can end in a deadlock with an event.

## Commands, run again on the documents as they are now

- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report`: exit 0 each
- `node tools/verify.mjs --only check`: exit 0, 60.3 s
- No full `pnpm verify`, as the brief says.
