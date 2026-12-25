# TAB2S05c · Revenue from the webhook, before the event is marked as done

## Outcome

When Stripe says that an invoice was paid, a charge refunded, a refund done or failed later, or a dispute took or gave back money, the right rows are in `platform.revenue_entries`, however often and in whatever order the events come, and also when the process is killed between storing the revenue and marking the event. Everything the webhook did before works as before: **a fault in the figures never keeps a paying company locked out.**

This step needs nothing of the tracks TAB1 and TAB7. Nothing is charged or refunded here; the product only learns what happened.

## Read

- autobuild/steps/TAB2-common.md, autobuild/steps/TAB2-money.md
- packages/server/src/billing/{events,webhook,types,store,stripe,revenue-amounts}.ts; packages/server-admin/src/credits/compute.ts lines 55 to 105 (`linesOf`: every line of an invoice; the pattern for pages)
- packages/server/test/billing/support.ts (`billingRig`, `paidTenant`, `recorded`), test/billing/webhooks.test.ts lines 1 to 140; tools/stripe-mock/server.mjs, its head comment (the new routes of TAB2S05a)
- `revenue_put` in packages/db/src/contract.ts

## Owns

- packages/server/src/billing/revenue.ts (new); packages/server/src/billing/events.ts (`HANDLED_EVENTS`, `onBillingEvent` and its head comment); exports in packages/server/src/billing/index.ts and packages/server/src/index.ts
- packages/server/test/billing/revenue-webhook.test.ts (new)

## Do not change

- The stories, the generator, `revenue-amounts.ts`, `revenue-window.ts` and the stand-in; existing tests of billing. One of them that must change is a sign that behaviour changed: report it.

## Interfaces

```ts
export interface RevenueDeps { stripe: Stripe; platform: PlatformApi; db?: AuthDb }
export interface RevenueResult { added: number; skipped: null | 'not_paid' | 'no_subscription' | 'unknown_company' | 'no_invoice' | 'not_final' }
export function putInvoiceRevenue(deps: RevenueDeps, invoiceId: string): Promise<RevenueResult>;
/** Every refund of the charge: `refund` rows for a succeeded or failed one, `refund_failed` rows beside them for a failed one (M7). */
export function putChargeRefunds(deps: RevenueDeps, chargeId: string): Promise<RevenueResult>;
export function putDisputeRevenue(deps: RevenueDeps, disputeId: string): Promise<RevenueResult>;
/** The one way from an event to rows, for the webhook, the daily reading and the command. Null: not an event of revenue. */
export function revenueOfEvent(deps: RevenueDeps, event: Stripe.Event): Promise<RevenueResult | null>;
export const REVENUE_EVENTS: readonly string[];   // invoice.paid, charge.refunded, refund.updated, refund.failed, charge.dispute.funds_withdrawn, charge.dispute.funds_reinstated
```

- **The event only names an id.** Its payload is written in the API version of the endpoint, so the objects are read again with the SDK's pinned version: `invoices.retrieve`, then the lines beyond the first page with `invoices.listLineItems`; for a charge `refunds.list({ charge })` and `charges.retrieve`; for a dispute `disputes.retrieve`. The invoice of a charge comes from `invoicePayments.list({ payment: { type: 'payment_intent', payment_intent } })`.
- **First ask who it is.** For `invoice.paid` the subscription in the payload (`invoiceRefs` knows both shapes) goes to `findSubscription`: unknown means no call to Stripe and no row. The **first** invoice of a new company always arrives before `checkout.session.completed` has made the company, so the webhook stores nothing for it; the daily reading (TAB2S05d) does, or the reading before a deletion (TAB2S05e). Do not add a call to the signup path for it.
- A bank refund may be `pending` for days (`not_final`, no row yet) and may fail after it succeeded: `refund.updated` and `refund.failed` bring it, by the charge they name. What is written depends on the refund's state alone, so the order of these events does not matter.
- A refund or dispute puts the rows of its invoice first (idempotent), then its own, so that an order "refund before invoice" needs no second look. A dispute counts as withdrawn when it has a balance transaction below 0, as won back when it has one above 0: both states may be read from one event, then both kinds of rows are put.
- **Before `billing_event_once`.** `onBillingEvent` calls `revenueOfEvent` for the six events first, then marks the event and does the rest as today. The five new events have no other work; they are marked and answer true.
- **Never in the way.** A failure in this part (Stripe out of reach, a refused batch, an object of an unknown shape) is caught, reported with `throttledReport` (a code and the event's type; no id of a customer, no amount), and the event goes on: a past-due state is ended as before. The daily reading makes it good. The calls to Stripe of one event have 5 seconds together, no network retry, and run out into the same path. An event of another kind costs nothing.
- `UNKNOWN` objects (404 `resource_missing`) are skipped, not reported again and again.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'revenue is stored before the event is marked|a killed process loses nothing|a failure in the figures still ends the past-due state|the first invoice of a new company|events repeated and out of order|a refund before its invoice' packages/server/test/billing/revenue-webhook.test.ts` passes. The kill is a real one: `billing_event_once` of a wrapped platform object throws after `revenue_put` returned; the event delivered again leaves the same rows and does its work once
- more cases: twelve lines over two pages; a dispute lost, then won; a refund that is pending, succeeds and then fails, its events in every order; an invoice without a subscription and one of an unknown subscription (no call to Stripe is made: count them); Stripe that answers after 6 seconds; a company with a balance that pays a part; every story of `MONEY_STORIES` planted in the stand-in and sent as events gives its rows in the database
- `pnpm test packages/server/test/billing packages/server/test/billing-stage packages/server/test/isolation/billing.test.ts packages/server/test/signup` passes with no existing test changed
- `pnpm kpi:billing --gate` exits 0 (KB3: billing notices as before; run it in the background)
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `KB3:`, `Open check:` (each field of a real Stripe answer that only a live event can confirm: `amount_paid_off_stripe`, credits before tax, a part of a dispute), `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- The daily reading (TAB2S05d), the command and the deletion (TAB2S05e); adding the events at Stripe (HUMAN_TODO 43-2, written by TAB2S05e). No review follows this step: the money review of TAB2S10b covers it.
