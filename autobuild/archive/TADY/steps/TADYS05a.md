# TADYS05a · Stripe stand-in: invoices, payment, clock

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS05a > .tmp/run-TADYS05a.out 2>&1 &   # log: .tmp/tady-TADYS05a.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS05a.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS05a tools/stripe-mock/test/invoicing.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

`tools/stripe-mock/invoicing.mjs` answers, as Stripe does, what S06b to S08 call through the real SDK: create, read, list and delete-draft
invoices; `POST /v1/invoiceitems` with `invoice`; the lines of an invoice; finalise with automatic tax, the customer's balance and the
minimum amount; pay; void; `GET /v1/invoice_payments` by invoice and by payment intent; the default payment method of a customer and of a
subscription; payment methods. It refuses what Stripe refuses, with Stripe's error `type` and `code`: paying a paid or voided invoice, voiding a draft,
editing a finalised invoice, tax without a usable address (`customer_tax_location_invalid`), a declined card (`card_declined`), a payment that needs the
customer (`invoice_payment_intent_requires_action`), an idempotency key with other parameters.

Control routes under `/mock/`: `POST /mock/clock { now }` (seconds; null = real time); make the next payment of a customer fail
with a code or ask for confirmation; attach and remove a card; pay an open invoice as the customer does on its hosted page. The clock is the
stand-in's own: every `created` follows it, and an idempotency key is forgotten 24 hours after its first use. On the new routes
the first answer of a key is saved **errors included**, as Stripe does once the work began (a declined card, a missing tax address), and replayed; refused parameters are not saved. The present
helper `idempotent()` stores only successes: keep it so for the old routes. Webhook signatures keep the real time.

Events `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, `invoice.voided` are sent by the existing `send`.
Each route has a comment with the Stripe page it was written from and the date read. What no page settles goes into the report under `Not confirmed:`.

## Read

- autobuild/SPEC.md: Q41.509, Q41.510, Q41.527
- autobuild/steps/TADY-contract.md sections 6 (the calls) and 7 (the money rule)
- tools/stripe-mock/server.mjs: the header comment, lines 77 to 240 (state, `send`), `idempotent`, `listInvoices`, `useBalance`, `plantInvoice`, `api`, `pages`, the returned object
- tools/stripe-mock/test/credits-routes.test.ts lines 1 to 60
- contract section 15 first; then docs.stripe.com, each with `.md` (save long pages to `.tmp` and `grep` them): api/invoices/create, api/invoices/finalize, api/invoices/pay, api/invoices/void, api/invoiceitems/create, api/invoice-payment/list, api/idempotent_requests, invoicing/customer/balance, currencies (minimum amounts), error-codes, tax/customer-locations

## Owns

- tools/stripe-mock/invoicing.mjs
- tools/stripe-mock/server.mjs: the import, one branch in `api` and one in `pages` that ask `invoicing.mjs` first, the clock, the header comment
- tools/stripe-mock/test/invoicing.test.ts

## Do not change

The existing tests of `tools/stripe-mock/test/` and every existing answer of the stand-in: other suites depend on them. `packages/server-admin/test/credits/tools.d.ts`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- `export function createInvoicing(core)` returns `{ api(req, params, path), control(req, path, input) }`; each answers a value to send, or `undefined` when the route is
  not its own. `core` holds what it needs of the server: `state`, `now`, `send`, the error helpers, the idempotency helper.
- The clock: `const now = () => state.clock ?? real` inside `startStripeMock` shadows the module's `now`, so every existing `created` follows it; `signature` and
  the module-level functions keep the real time.
- New event types have no recorded fixture: build them from an existing one with the type and object replaced, and leave `FIXTURE_TYPES` as it is.
- The returned object gains `invoicing` (S05b and the rig of S06a use it) and nothing is renamed.

## Done when

- `invoicing.test.ts`, through the product's own client (`createStripeClient`), with titles `stand-in invoices: life`, `stand-in invoices: refusals`, `stand-in invoices: tax, balance, minimum`, `stand-in: idempotency and clock`
- an invoice with two items goes draft, open, paid, and `invoicePayments.list` finds it by invoice and by payment intent; a credit balance is used; an amount due under the minimum is marked paid without a payment, also when a credit covers all but that amount (`starting_balance`, `ending_balance`); a deleted draft can no longer be read (`resource_missing`), and its key still replays it; a key is replayed within 24 hours and forgotten after; a declined payment and a refused finalisation are replayed as errors under the same key and tried afresh under another
- `tools/stripe-mock/test`, `packages/server/test/billing` and `packages/server-admin/test/credits` pass unchanged
- every route in `invoicing.mjs` names its page and the date; the report has `Not confirmed:` (or "none")
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS05a tools/stripe-mock/test/invoicing.test.ts` passes

## Out of scope

Credit notes, refunds, disputes and the control of events (S05b).

## Review

Open five of the named Stripe pages yourself and compare fields, states and error codes with the code.

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS05a:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
