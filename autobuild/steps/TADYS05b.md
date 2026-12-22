# TADYS05b · Stripe stand-in: credit notes, refunds, disputes, control of events

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS05b > .tmp/run-TADYS05b.out 2>&1 &   # log: .tmp/tady-TADYS05b.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS05b.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS05b tools/stripe-mock/test/money-back.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

The stand-in also answers what S11a, S12 and the measures call: `creditNotes.preview`, `create` (by `lines` of type `invoice_line_item`, with
`refund_amount` and `credit_amount`), `list` by invoice; `refunds.list` by payment intent and `retrieve`; `disputes.list` by payment intent with `balance_transactions`.
`refunds.create` on a payment intent with metadata and a key. A credit note above what is left of the invoice (also when an earlier one's refund failed), or whose parts do not add up to `post_payment_amount`, is refused as Stripe refuses it.

Control routes: hold a refund (`pending`), let it succeed, let it fail or be cancelled with a reason; refuse the next credit note or refund with a given 4xx; refund from "the dashboard" (a refund without a credit note, and a
credit note without our metadata); open a dispute as an inquiry or with the money withdrawn, win it (money reinstated), lose it, for part of the payment too; let a pending refund fail with `charge_for_pending_refund_disputed`. Events: `credit_note.created`,
`refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `.funds_withdrawn`, `.funds_reinstated`, `.closed`.

Control of delivery for all events of this stand-in: `POST /mock/events { mode }` with `deliver` (default), `hold`, `drop`, `repeat` (each twice) and `reorder`; held events are
released in the order asked for. `GET /mock/ledger?customer=` gives, from the stand-in's own state only, per invoice: status, media, fee and
tax billed, money paid, credit used, refunded, disputed. S14a and S14c compare our ledger with that.

## Read

- autobuild/SPEC.md: Q41.513, Q41.520, Q41.521, Q41.527, "KPIs of this track"
- tools/stripe-mock/invoicing.mjs; tools/stripe-mock/server.mjs lines 205 to 255 (`send`)
- contract sections 11, 12, 15; docs.stripe.com, each with `.md` (save `api/events/types` to `.tmp` and `grep` the event names): api/credit_notes/preview, api/credit_notes/create, api/credit_notes/list, api/refunds/object, api/refunds/list, refunds, api/disputes/object, api/disputes/list, disputes/how-disputes-work, api/events/types

## Owns

- tools/stripe-mock/invoicing.mjs (additions; a second file `tools/stripe-mock/money-back.mjs` when it would pass 700 lines)
- tools/stripe-mock/server.mjs: at most the hook in `send` for the delivery modes
- tools/stripe-mock/test/money-back.test.ts

## Do not change

`tools/stripe-mock/test/invoicing.test.ts` and the older tests there.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- `/mock/ledger` answers `{ invoices: [{ id, chargeId, status, mediaMinor, feeMinor, taxMinor, paidMinor, creditUsedMinor, refundedMinor, disputedMinor }] }` in minor units.
- With `deliver` the order of events is as today: one at a time, before the call that caused them answers.

## Done when

- `money-back.test.ts` with titles `stand-in credit notes`, `stand-in refunds`, `stand-in disputes`, `stand-in: events held, dropped, repeated, reordered`, `stand-in: own ledger`
- a credit note of part of both lines gives the tax of that part; a second one above the rest is refused; one with `credit_amount` over an invoice that only the balance paid puts that amount back on the balance; a held refund is `pending`, then `succeeded` or `failed` with `failure_reason`
- `tools/stripe-mock/test` and `packages/server/test/billing` pass unchanged; every new route names its page and the date; the report has `Not confirmed:`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS05b tools/stripe-mock/test/money-back.test.ts` passes

## Out of scope

Any product code.

## Review

Compare the states of a refund and the balance transactions of a dispute with Stripe's pages; check that `/mock/ledger` reads nothing but the stand-in's state.

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS05b:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
