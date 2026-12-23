# After the merge of T18L and T15I (for the orchestrator; no build step)

1. **Pause before the last gate of T18AS06a is judged** (`node autobuild/ab.mjs pause waits for T18L and T15I`): after it the run would hand out T18AS03b, and a step that blocks skips every step behind it.
2. Merge T18L and T15I (or `main` once it has both) into this branch, repair conflicts, `pnpm db:migrate` on every target.
3. Start one opus agent (high) that saw none of this. It compares every name below, answers the questions and **corrects the waiting briefs and `plan.json`** (`autobuild/CHAIN.md` step 3): the merged name wins, the behaviour of the design stays. Its table and answers go to the end of this file.
4. `node autobuild/ab.mjs validate`, commit, `node autobuild/ab.mjs replan`, `node autobuild/ab.mjs resume`.

Known merge points: the `restore` count of `packages/db/test/tenant-tables.test.ts` (each branch raised it), `client-role.extras.json`, `FEATURES` and its three lists, `packages/server/package.json` with the lockfile (`@erp/ledger` twice), tenancy.md §1.4 with its record lines, the section order of `docs/DECISIONS.md`.

## Go on when (step ids of the needs' plans of 23 December 2026)

- **Start (T18AS03b, T18AS10, T18AS04, T18AS05, T18AS06b, T18AS07):** done on claude/final-build-t18l: T18LS06, T18LS07b, T18LS09, T18LS10, T18LS12b, T18LS13; done on claude/final-build-t15i: T15IS01b, T15IS02b, T15IS06, T15IS09, T15IS10. They bring T14K, T15D, T15K and T12D with them.
- **Before T18AS08a, T18AS08b, T18AS11, T18AS09, T18AS12:** also T18LS08b, T18LS14, T18LS15, T18LS16, T18LS23 and T15IS12, T15IS13, T15IS15 (merge the needs again).
- **Before T18AS13 and after:** both tracks closed, best of all in `main`.

The first check of T18AS03b asks for `autobuild/archive/<track>` of both needs: when starting before they close, the agent of point 3 replaces it by a check of these steps' files. While a wait lasts, the session's two reminders are switched off (chain session, 23 December 2026); it writes "T18A, go on". Then: switch the hourly check-in trig_01GGyzWjYUPt1ffpxaQWvheR on again, and start with point 2.

## Names to compare

| From | Names in the briefs |
| --- | --- |
| T18L | `createSystemEntry`, `SystemEntryInput`, `reverseSystemEntry` and its options, `ledgerTypes`, `ledgerSettings` (`auto_post`, `autopost_from`, the role map), `accountsByIds` and how an account's pack is read, the `chart` applier's file and function, `contract/ledger.ts` and the handler file, the hook member `ledger` and its provider, `verifyBalances`, `ledgerSums`, `tools/ledger/verify-balances.mjs`, `isolation-inputs/ledger.ts`, `vat_role`, the key `(tenant_id, source_id, kind)`, migration 1802, the test files `ledger/reverse.test.ts`, `balances.test.ts` |
| T15D | `SystemCtx`, `readChildren`, `lockDocument`, `writeSystemColumns`, `assertPeriodOpen` |
| T15I | `invoicingTypes`, the columns of `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax`, `tenant.invoicing_payments`, `postInvoice`, `creditInvoice`, `recordPayment`, `voidPayment`, the topics `invoicing.document.posted`, `invoicing.payment.recorded`, `invoicing.payment.voided` and their payloads, migrations 1520 and 1521, `templates/crm/objects/product.json`, `invoicing/upgrade.test.ts`, the role `finance` |
| T14K, T15K, T12D | `entityPack`, `definePackApplier`, `requirePack`, the folder `packages/server/test/packs`; `packCodesAt`, `taxFind`; `store.allows` |
| All | the test helpers they left; every path in the `checks` of `plan.json` |

## Questions

1. Does the merged `recordPayment` refuse a payment on a credit note? If not, T18AS05 keeps its issue `payment_on_credit_note`; if it does, the sentence and its test go.
2. Does `reverseSystemEntry` take `extraLines`? If not, T18AS05 adds the option to T18L's function with a test.
3. May `voidPayment` void a payment that was never posted to the ledger (expected: yes)?
4. Does `rt_invoice.open_amount` include credits (expected: yes)? What are `open_amount` and `payment_state` of a credit note itself?
5. Is `exchange_rate` null or 1 for an invoice in the base currency? Which rate does a credit note get: the invoice's, or that of its own day?
6. Can `status` be `reversed` for anything but a fully credited invoice?
7. Does the merged pack format already have a place for one-stop-shop accounts (T18AS08b adds the optional member `chart.oss`)? Does `packages/server/test/packs` or T15K pin the Swedish pack's version?
8. Does anything the design asks for turn out impossible with the merged code?

## Answers

(filled by the agent of point 3)

### From T15I's session, 23 December 2026, 12:28 UTC (its plan, T15IS09 and T15IS10; not built yet: check against the merged code)

- Question 1: `recordPayment` refuses a payment on a credit note with `not_payable` and writes nothing.
- Question 4: a posted credit note has `open_amount` 0 and `payment_state` `paid` (design part-15 says `open_amount = total`). It settles on the invoice it credits, whose `credited_amount` goes up in the same change. Derive no open receivable from the credit note itself.
- On an invoice `open_amount = total - credited_amount - paid_amount`, `paid_amount` being the sum of the payments not voided. It can be negative between a credit and its refund.
- A refund is a negative payment on the credited invoice, never on the credit note, up to what the customer is owed (`refund_exceeds`).
- Recording and voiding each write the payment row and the header's amounts in one `commitChange`.
- Question 2 was sent to T18L's session (12:28 UTC) as a request; no answer yet.

### From T15I's session, 23 December 2026, 16:06 UTC (planned there, not built yet)

- Question 6 and T18AS04, T18AS09: an invoice with status `reversed` is credited in full by its total, but the tax rows of the invoice and its credit notes need not sum to zero per rate. Book each document from its own tax rows; never infer zero VAT from `reversed`. T18AS04 gets a named test and T18AS09's generator this case: 1,000.00 at 25 % and a discount of 400.00 at 12 % (total 802.00, VAT 202.00), credited by 802.00 from the 25 % line only (641.60 net, 160.40 VAT): the receivable is 0, 41.60 VAT stays.
- Without a discount at a rate of its own, the last credit takes exactly what remains of each tax row, base amounts included, and everything sums to zero.
