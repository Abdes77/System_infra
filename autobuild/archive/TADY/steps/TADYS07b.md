# TADYS07b · The webhook branch, service credits, and customer credit given back

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS07b > .tmp/run-TADYS07b.out 2>&1 &   # log: .tmp/tady-TADYS07b.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS07b.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS07b packages/server/test/advertising/funds/events.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

Stripe's events about advertising invoices reach `syncInvoice`, and only those: `onBillingEvent` gets one branch as its first statement,
`const funds = await onFundsEvent(event, deps); if (funds !== null) return funds;`, before `HANDLED_EVENTS` and `billing_event_once`. For every other event
`onFundsEvent` answers null and each existing line runs as today. So a failed advertising invoice no longer puts a workspace into dunning, and a
crash loses nothing: an error becomes a 500 and Stripe sends again. This is the walking skeleton: a charge made in a test is
invoiced, paid with the saved card, announced by a signed webhook through the whole app and stands in the ledger.

Service credits leave advertising invoices out: `paidInvoices` in `packages/server-admin/src/credits/compute.ts` skips `metadata.kind = 'advertising_funds'`.

An advertising invoice that Stripe marks paid without money (under its minimum, the rest from the customer's balance) keeps no customer credit and leaves no debt: `syncInvoice` puts the balance back by one credit note
(contract section 7, "The money covers the total", 1.), before it ends collection. Our own service credits are such balances.

## Read

- autobuild/SPEC.md: "Three things in that code matter to this track", Q41.513, Q41.526
- autobuild/steps/TADY-contract.md section 0 (items 6, 22) and section 7
- packages/server/src/billing/events.ts (header, `invoiceEvent`, `onBillingEvent`), webhook.ts
- packages/server/src/auth/instance.ts lines 600 to 616 (what a thrown error answers)
- packages/server-admin/src/credits/compute.ts lines 45 to 85
- packages/server/test/billing/support.ts (`billingRig`, `deliver`, `post`)
- contract section 15; docs.stripe.com/api/events/types.md saved to `.tmp`, `grep` for the twelve events

## Owns

- packages/server/src/advertising/funds/events.ts, index.ts; sync.ts (giving credit back)
- packages/server/src/billing/events.ts: the import, the branch, its lines in the header comment
- packages/server-admin/src/credits/compute.ts: the filter and its comment
- packages/server/test/advertising/funds/events.test.ts, credit-back.test.ts, support.ts (additions)
- packages/server-admin/test/credits/advertising.test.ts (new)

## Do not change

`packages/server/test/billing/**` and the existing files of `packages/server-admin/test/credits/`: they prove that nothing else changed.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- `export function onFundsEvent(event: Stripe.Event, deps: BillingDeps): Promise<boolean | null>`; null = not ours.
- Invoice events: ours by `metadata.kind` of the signed payload, then `syncInvoice(id)`. `credit_note.created`: its `invoice`. Refund and dispute events: payment intent, then
  `invoicePayments.list({ payment: { type: 'payment_intent', payment_intent } })`, then the invoice; ours by the metadata of that invoice.
- `billing/events.ts` imports `advertising/funds/events.ts`, which imports from `billing/`: import the single files, never `billing/index.ts`, so no cycle arises.

## Done when

- `events.test.ts`: `funds events: end to end` (through the app, signed), `funds events: repeated, late, reordered, dropped` (each event of Q41.513), `funds events: not ours` (a subscription invoice, a refund and a dispute of one: null, no ledger row, the old path runs), `funds events: a failure is sent again` (the first read fails, the answer is a 500 and nothing is recorded; the second delivery books), `funds events: key off` (a payment is booked all the same), `funds events: the subscription stays untouched` (a failed advertising invoice leaves `past_due_since`, the stage and the workspace as they were)
- `credit-back.test.ts`: `sync: credit given back` (total 1,000 with 970 credit: afterwards the customer has 970 credit again and no debit; without credit; a crash after the credit note, also 25 hours later: one credit note; a void charge; marked paid out of band: nothing given back, alarm; the credit note refused: alarm, collection ended)
- `credits/advertising.test.ts`: `service credits: advertising invoices` (the same credit with and without a paid advertising invoice in the month)
- all of `packages/server/test/billing`, `packages/server/test/billing-stage` and `packages/server-admin/test/credits` pass unchanged
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS07b packages/server/test/advertising/funds/events.test.ts` passes

## Out of scope

What happens after a failed payment (S08); refunds and disputes in the ledger (S11a, S12: until then their events only sync).

## Review

Read `git diff` of `billing/events.ts` line by line; for each event type of both lists say which path runs; look for a way that an advertising event marks a subscription event as seen. Follow the customer's balance through an invoice that Stripe marks paid without money: it ends where it began.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS07b | second look at the branch in the subscription webhook and at the untouched subscription path (independent review done on Opus at high) | git log --oneline --grep '^TADYS07b' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS07b:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
