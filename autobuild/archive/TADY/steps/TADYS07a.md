# TADYS07a · Money counts when it is paid: syncInvoice

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS07a > .tmp/run-TADYS07a.out 2>&1 &   # log: .tmp/tady-TADYS07a.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS07a.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS07a packages/server/test/advertising/funds/sync.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

`syncInvoice(invoiceId)` reads the truth from Stripe and books what the ledger lacks; it is the only code that books `received`. It believes nothing but
Stripe's answer and our own row: the tenant comes from the invoice's customer, the metadata must name the same tenant, the charge must be
that tenant's with this invoice or this `chargeId`, the two lines and the currency must equal the row, the status must be `paid` and
the money paid plus the credit used must cover the total. Anything else books nothing and raises an alarm. Calling it twice, late, or
from two processes at once changes nothing. All that one sync finds is booked in one change.
**A void charge that is paid all the same** stays void, its money counts, and the charge that replaced it becomes cheaper by it in the same transaction (contract section 7, stage 1): this rule stands here only, and
`setBudget`, the job and the webhook get it by calling `syncInvoice`.
With `alarm.ts` (contract section 5) and `windDown` in `stop.ts` (section 11), the one way in which collection ends.

## Read

- autobuild/SPEC.md: Q41.512
- autobuild/steps/TADY-contract.md sections 0 (items 16, 17, 21, 22), 4, 5, 6 ("Voiding"), 7, 8 (budget in force), 11 (`windDown`), 15
- packages/server/src/advertising/funds/book.ts, charges.ts, invoice.ts, deps.ts
- packages/server/test/advertising/funds/support.ts
- docs.stripe.com/api/invoices/object.md (`grep` the amounts and balances)

## Owns

- packages/server/src/advertising/funds/sync.ts, alarm.ts, stop.ts, index.ts
- packages/server/test/advertising/funds/sync.test.ts, support.ts (additions)

## Do not change

`billing/events.ts` (S07b); `ledger.ts`, `book.ts`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides `syncInvoice`, `SyncResult`, `fundsAlarm`, `setFundsAlarm`, `windDown`. `synced_at` is stamped by every sync. Keep the stages as separate functions over one read of the facts (`readInvoiceFacts`): S11a adds our refunds, S12 the losses from outside.
- `received`: key `paid:<invoice>`, media and fee of the row, tax = total less total without tax, `chargeId`. `applyPaid` in the same change; for a void charge the four steps of contract section 7 instead.
- Giving customer credit back (contract section 7, 1.) is S07b; leave the place for it before the transaction.
- A closed tenant's invoice is booked like any other.

## Done when

- `sync.test.ts`: `sync: a paid invoice` (ledger, charge, budget in force, event), `sync: repeated and at once`, `sync: refused` (metadata naming another tenant; an invoice of another tenant with this `chargeId`; lines, fee or currency that differ; not paid; a shared customer), `sync: which money counts` (credit balance in full and in part, a debit on the balance, a payment out of band, an amount under Stripe's minimum: alarm, row void, collection ended: `renew` false, `refund_after` set), `sync: void and paid` (100 in force, raise A to 200 for 50 voided for raise B to 300 for 100, A paid: 200 in force, B void, a raise to 300 for 50; the replacement not above A: nothing left to pay; `first` replaced by `first`; an unpaid renewal is voided and not made here; two renewals of one month; lowered since: the budget stays low; after a stop; the webhook before and after `settleVoid`: the same result; again: nothing), `sync: after a stop`
- each refusal leaves no ledger row and calls the alarm listener once with ids only
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS07a packages/server/test/advertising/funds/sync.test.ts` passes

## Out of scope

Webhook routing and service credits (S07b); refunds and disputes (S11a, S12).

## Review

Work out by hand what a tenant pays in all when A is paid after it was replaced, for a raise, a `first` and a renewal: never more than without the replacement. Try to make the ledger receive money that Stripe never took: other customer, edited metadata, credit balance, partial payment, an invoice paid out of band.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS07a | second look at "money counts when it is paid": the match of tenant, charge, lines and money (independent review done on Opus at high) | git log --oneline --grep '^TADYS07a' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS07a:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
