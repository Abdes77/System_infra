STATUS: DONE

Built: `packages/server/src/billing/revenue.ts` (`putInvoiceRevenue`, `putChargeRefunds`, `putDisputeRevenue`, `revenueOfEvent`, `REVENUE_EVENTS`), the call before `billing_event_once` in `packages/server/src/billing/events.ts`, the exports, and `packages/server/test/billing/revenue-webhook.test.ts` (48 cases).

## Done when

1. `node autobuild/steps/tab2-checks.mjs named 'revenue is stored before the event is marked|a killed process loses nothing|a failure in the figures still ends the past-due state|the first invoice of a new company|events repeated and out of order|a refund before its invoice' packages/server/test/billing/revenue-webhook.test.ts`: "48 tests passed, every asked name among them". In the kill case `billing_event_once` of a wrapped platform object throws after `revenue_put` returned: the rows are there and the event is not marked; delivered again, the rows are the same and `billing_set_past_due` runs once over two more deliveries.
2. The further cases are in the same run:
   - Twelve lines over two pages (MS15, the two calls counted), and 620 lines over eight pages and two batches of `revenue_put`.
   - A dispute lost, then won. Invoice, refund, lost and won dispute in all 24 orders, each event sent twice.
   - A refund that is pending, succeeds and then fails, step by step, and its four events in all 24 orders.
   - An invoice without a subscription and one of an unknown subscription (old and new shape): 0 calls to Stripe counted.
   - Stripe that answers after 6 seconds, one that takes 2 seconds for each call, and one that sends a byte every 300 ms: each event took between 4.9 and 5.9 s, and the past-due state ended.
   - A company whose balance pays a part (2000 of 3000 stored).
   - All 28 stories of `MONEY_STORIES`, planted and sent as events: the rows in the database equal the story's, with the company and the person.
3. `pnpm test packages/server/test/billing packages/server/test/billing-stage packages/server/test/isolation/billing.test.ts packages/server/test/signup`: 28 files, 483 tests passed. No existing test changed.
4. `pnpm kpi:billing --gate`: exit 0. It wrote `autobuild/kpi.json` and its lines in `docs/KPI_LOG.md`.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full `pnpm verify` through `tab2-verify.sh`: `VERIFY-END exit 0 in 998 s`.

Verify: exit 0 in 998 s

KB3: 176 notices claimed and 176 mails over 200 tenants, 50 sweeps and 5 kills; 0 claimed twice, 0 mailed twice, 0 unsent, 0 for the past; target met

Open check: nothing here has seen the real Stripe. A live event must confirm:
- `amount_paid_off_stripe`: that it is part of `amount_paid`, and what it holds when only a part was paid outside Stripe.
- Credits before tax (`total_pretax_credit_amounts`): whether they are already in `total_excluding_tax` and in the lines' `discount_amounts`. The weights do not look at them.
- A part of a dispute: whether a dispute given back only in part has a balance transaction above 0 of that part. Here `dispute_won` always gives the whole amount back (M7).
- That `invoice.lines` and `listLineItems` list the lines in the same order (the tie rule of M5 depends on it).
- That a refunded or disputed payment keeps the status `paid` on its `invoice_payment`.
- A charge without a payment intent: that its `invoice_payment` names the charge and was made within 60 days before it.

Rule 14: nothing generic. Stripe is read through the installed SDK; reporting, throttling and `waitUntil` use what the repository has (`throttledReport`, `reportError`, `afterAnswer`). `linesOf` of server-admin gave the pattern for pages; packages/server cannot import that staff package.

Settled details:
- Skipped results: a missing object (404) is `no_invoice`; a charge with only pending or canceled refunds, or a dispute without withdrawn funds, is `not_final`; an invoice that is open, 0, or paid by a balance or outside Stripe is `not_paid`.
- `dispute_won` rows are written only when the funds were withdrawn too.
- A charge that paid several invoices throws and is reported, because M7 knows one invoice for a charge.
- A charge without a payment intent is looked for among the paid invoice payments from 60 days before it to one day after. The generator of TAB2S10a makes one charge in four like this. The stand-in ignores the `created` filter of that list, so the window itself is untested.
- The report says "billing: the revenue of <event type> was not stored (<code>)", once per type and code in 10 minutes. The code is `STRIPE_TIMEOUT` when the 5 seconds ran out, the code of the database's refusal, or `error`.

For later steps:
- `RevenueDeps` has one more optional field, `stripeMs`. `revenueOfEvent` takes 5000 when it is not given. The three `put…` functions called directly have no limit of their own then (the client's: 80 s for a call, 2 retries with a real key), so a job that must end in 20 seconds should give it.
- The functions throw on a failure; only the webhook catches. An event whose object can never be stored (several invoices, unknown shape, refused batch) throws every time, so the daily reading must go on past it.
- A result with `added: 0, skipped: null` means that the rows were stored already. `unknown_company` from a `put…` function means that the database knew none of the rows.
- An invoice of more than 500 lines is stored in several calls of `revenue_put`; one that stops between them is completed by the next reading. So "has a row" does not prove that such an invoice is complete.

Deviations:
- Outside "Owns": `billing/types.ts` got an optional `report` in `BillingDeps` (default `reportError`), so that a test sees what is reported; `codeOf` of `billing/advance-job.ts` is exported and used instead of a further copy. `docs/ARCHITECTURE.md` section 12 has one more item; `docs/DECISIONS.md` has four lines.
- The invoice of a charge is also found when the charge has no payment intent; the brief names only the way by the intent.

Skipped: none. The live fields are under `Open check:`.
