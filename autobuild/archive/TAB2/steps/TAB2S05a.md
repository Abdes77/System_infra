# TAB2S05a · The Stripe stand-in learns charges, refunds, disputes and events

## Outcome

`tools/stripe-mock` answers the calls that reading revenue needs, with objects planted by a test or made by its own "Pay" and renewals. Everything it answered before stays as it is.

This step needs nothing of the tracks TAB1 and TAB7. No product code changes.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-money.md: rules M1, M2, M7 and the section "Stripe's fields" (with its `grep` for anything else; do not read the SDK's type files whole)
- tools/stripe-mock/server.mjs: the head comment, `listPage`, `listInvoices`, `invoiceFor`, `invoiceOfLines`, `plantInvoice`, `send`, `api`, the control routes; tools/stripe-mock/test/credits-routes.test.ts (the style of its tests)
- packages/server/test/billing/revenue-stories/shapes.ts (full objects in the SDK's types)

## Owns

- tools/stripe-mock/server.mjs (added routes and state, its head comment), tools/stripe-mock/fixtures (new fixtures for the new event types), tools/stripe-mock/test/revenue-routes.test.ts and tools/stripe-mock/test/revenue-objects.ts (new; the second holds one typed literal per object the stand-in makes, and imports nothing but the SDK's types)

## Interfaces

New answers, each a list with `limit` (10, at most 100), `starting_after` and `has_more` through `listPage`, an unknown id 404 `resource_missing`:

| Call | Filters |
| --- | --- |
| `GET /v1/invoices/:id`, `GET /v1/invoices/:id/lines` | an invoice object carries its first ten lines and `has_more`; the list has all |
| `GET /v1/invoice_payments` | `invoice`, `payment[type]`, `payment[payment_intent]`, `status` |
| `GET /v1/charges/:id` | |
| `GET /v1/refunds`, `GET /v1/refunds/:id` | `charge`, `payment_intent`, `created[...]` |
| `GET /v1/disputes`, `GET /v1/disputes/:id` | `charge`, `created[...]` |
| `GET /v1/events` | `types[]`, `type`, `created[...]`, newest first |

Control routes for tests:

- `POST /mock/objects { invoices?, lines?, invoice_payments?, charges?, refunds?, disputes?, events? }` plants whole objects as given (by id; planting again replaces). The generator of TAB2S10a plants its histories this way.
- `POST /mock/refunds { invoice, amount?, status?, notify? }` makes a refund of the invoice's charge (default: all that is left, `succeeded`), marks the charge, keeps and, unless `notify` is false, sends `charge.refunded`; `POST /mock/refunds/:id { status }` changes it and sends `refund.updated`, for `failed` also `refund.failed`; `POST /mock/disputes { invoice, amount?, outcome: 'withdrawn' | 'reinstated', notify? }` the same with `charge.dispute.funds_withdrawn` and `charge.dispute.funds_reinstated` (a balance transaction with the negative or positive amount).

- Every paid invoice the stand-in makes gets a payment intent, a charge and an `invoice_payment`, when more than 0 was paid.
- `state.events` keeps, beside what it has (`id`, `type`, `status`), the whole event for `GET /v1/events`; `GET /mock/events` answers what it answered before. An event withheld by a test (the `deliver` option answers without passing it on) is in the list all the same: Stripe keeps events nobody received.
- The five new event types get fixtures and join `FIXTURE_TYPES`; `buildEvent` works for them.

## Done when

- `node autobuild/steps/tab2-checks.mjs passed 12 tools/stripe-mock/test/revenue-routes.test.ts` passes. Its calls go through the installed SDK (`createStripeClient({ mockUrl })`), so a wrong path or parameter fails: each row of the table with a filter, a second page, an unknown id; 12 lines over two pages; a refund in two parts, a pending one that succeeds, one that fails afterwards; a dispute withdrawn and reinstated; planted objects come back unchanged. The objects the stand-in makes itself have exactly the fields of the literals in revenue-objects.ts, whose types `node autobuild/steps/tab2-checks.mjs types tools/stripe-mock/test/revenue-objects.ts` checks
- `pnpm test tools/stripe-mock packages/server/test/billing packages/server-admin/test/credits packages/server/test/billing-stage` passes with no existing test changed
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (the exact control routes)

## Out of scope

- Any file under packages/*/src; tax or discounts in "Pay"; the arithmetic of revenue.
