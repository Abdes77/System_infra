STATUS: DONE

TAB2S05a: the Stripe stand-in answers invoice (with lines), invoice payment, charge, refund, dispute and event calls, and has the control routes to plant and change them. No product code and no existing test changed.

## Done when

1. `node autobuild/steps/tab2-checks.mjs passed 12 tools/stripe-mock/test/revenue-routes.test.ts`
   `tab2-checks: 13 tests passed`
   `node autobuild/steps/tab2-checks.mjs types tools/stripe-mock/test/revenue-objects.ts`
   `tab2-checks: the types of tools/stripe-mock/test/revenue-objects.ts hold`
2. `pnpm test tools/stripe-mock packages/server/test/billing packages/server-admin/test/credits packages/server/test/billing-stage`
   `Test Files  29 passed (29)`, `Tests  422 passed (422)`; `git status` shows no existing test changed.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full `pnpm verify` through `tab2-verify.sh`: `VERIFY-END exit 0 in 1316 s`.
4. The lines below.

Verify: exit 0 in 1316 s

Rule 14: nothing generic. The routes and state extend the stand-in already in the repository; the object shapes follow the installed SDK's types (stripe 23.2.0).

Settled details:
- Every invoice the stand-in makes also carries `status_transitions` (`paid_at` set when paid, else null).
- A paid `POST /mock/invoices` invoice counts as made by the stand-in and gets a payment intent, a charge and an invoice payment. The payment intent is an id only (no route reads it).
- revenue-objects.ts holds the invoice payment, charge, refund, dispute, balance transaction and the five events. Invoices and lines of the stand-in come from the old fixtures and keep their reduced fields.
- A list filtered by an unknown `invoice` or `charge` answers 404 `resource_missing` when nothing matches; an unknown `payment_intent` gives an empty list.
- Invoice lines keep the invoice's order (they have no time); planted lines follow, and replace a line of the same id.
- `amount_refunded` counts every refund that is not `failed` or `canceled`, so a pending one counts. A refund above what is left answers 400.
- A dispute opened as `withdrawn` is `needs_response`; `reinstated` adds the positive balance transaction to the latest withdrawn dispute of the invoice's charge, sets `won`, and answers 400 when there is none.
- `state.events` entries now also hold `event`; `state.eventLog` (by id) holds what `GET /v1/events` lists. `type` there matches exactly (no `*`).

For later steps:
- `POST /mock/objects { invoices?, lines?, invoice_payments?, charges?, refunds?, disputes?, events? }`: each a list of whole objects with `id`; `lines` may also be `{ [invoiceId]: line[] }` (the shape of `History.stripe.lines`). `History.stripe.invoicePayments` must be sent as `invoice_payments`. An unknown key or an object without id answers 400 and nothing is planted. Objects need `created` to sort in lists. Answers the count per kind.
- `GET /v1/invoices?customer=` still answers 404 for a customer the stand-in does not have, also for planted invoices.
- `POST /mock/refunds { invoice, amount?, status?, notify? }` answers the refund.
- `POST /mock/refunds/:id { status, notify? }` answers the refund.
- `POST /mock/disputes { invoice, amount?, outcome: 'withdrawn' | 'reinstated', notify? }` answers the dispute.

Deviations: none. `notify` is also taken by `POST /mock/refunds/:id`.

Skipped: none. Every check runs against the stand-in.

Open check: the field sets and the 404 for an unknown id in a list filter have not been compared with the real Stripe.
