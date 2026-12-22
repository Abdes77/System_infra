# TADYS11a · Refund by credit note

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS11a > .tmp/run-TADYS11a.out 2>&1 &   # log: .tmp/tady-TADYS11a.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS11a.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS11a packages/server/test/advertising/funds/refund.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

What is left can go back to where it came from: one credit note per paid invoice, newest first, with both lines and Stripe's own tax. **The ledger falls before Stripe is called**, so money can never be spent and refunded.
A refund may wait for weeks and may fail; then the part that did not reach the card is booked back, staff are told, and nobody tries again by itself. A refund that Stripe refuses outright ends as `failed` too and never hangs.
Trying again after a failure uses `refunds.create`, because the credit note already took its amount off the invoice (contract section 0 item 18). After a crash or a lost answer the credit note, or the refund, already made is found at Stripe where it was made, and not made twice. A refused refund is booked back by a sync,
so that a refund made outside (S12) can be booked in the same change.

## Read

- autobuild/SPEC.md: Q41.520
- autobuild/steps/TADY-contract.md sections 0 (items 8, 9, 18), 7, 11, 12 (`splitLoss`, whose a refund is), 15
- packages/server/src/advertising/funds/ (sync.ts, book.ts, charges.ts, ledger.ts, invoice.ts)
- tools/stripe-mock/ (the routes of credit notes and refunds)

## Owns

- packages/server/src/advertising/funds/refund.ts, loss.ts, index.ts; sync.ts (stage 2: our own refunds)
- packages/server/test/advertising/funds/refund-plan.test.ts, refund.test.ts, refund-failed.test.ts

## Do not change

`ledger.ts`, `book.ts`; the stand-in (a gap is repaired only with the Stripe page named in the report).
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides `refund.ts` of contract section 11, `splitLoss`, and `refundableMinor(db): Promise<number>`, `openRefunds(db): Promise<RefundRow[]>`.
- `adjusted` money is never paid out: refundable = the lower of `left` and the rest of the paid invoices.
- Never `out_of_band_amount`; `email_type` is not set (Stripe's mail follows the account's setting).
- `findRefund` is the only look-up: `via: 'credit_note'` among the credit notes, `via: 'refund'` among the refunds of the payment intent. `syncInvoice` gains `opts.refused` (contract sections 7, 11).
- `continueRefund` moves one refund on from Stripe's truth and is called by `syncInvoice`, by the job and by staff. `beginRefunds` with cause `staff` plans with `retry`.

## Done when

- `refund-plan.test.ts`: `refund plan` (newest first, part and whole, all of the fee with all of the media, gifts left out, the `failed` part left out without `retry` and sent by `refund` with it; sums never above any rest: property with 300 runs), `loss: split` (parts add up, none above its rest, media never rounded down: property)
- `refund.test.ts`: `refund: paid back`, `refund: the ledger falls first` (a spend booked between the two calls cannot use the money), `refund: a crash at each point`, `refund: waiting`, `refund: credit balance`, `refund: after 24 hours`, `refund: of a void charge that was paid`
- `refund-failed.test.ts`: `refund: failed` (in full; with a balance part: only the card part comes back; `canceled` counts as failed; alarm; not tried again), `refund: tried again` (after a failed full refund: `refunds.create`, never a second credit note; twice failed, then paid; part spent meanwhile), `refund: an answer lost` (a credit note, and a retry by `refunds.create`, made at Stripe while the answer was lost; looked at at once and 25 hours later, with something and with nothing left to refund: paid once, `done`, nothing booked back), `refund: refused by Stripe` (a lost dashboard refund, a disputed payment, changed tax: `failed`, booked back, alarm; a network error or 500 stays `sending` and goes on later)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS11a packages/server/test/advertising/funds/refund.test.ts` passes

## Out of scope

Stop, the job and the closing job (S11b); losses from outside (S12); staff (S13a).

## Review

Look for any order of crash, webhook, job and staff call that pays the same money twice, books back money the customer has, or leaves it neither refundable nor spendable.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS11a | second look at paying out: order of ledger and Stripe, repeats, failed and refused refunds (independent review done on Opus at high) | git log --oneline --grep '^TADYS11a' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS11a:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
