# TADYS06b · The invoice, in calls that can be repeated

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS06b > .tmp/run-TADYS06b.out 2>&1 &   # log: .tmp/tady-TADYS06b.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS06b.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS06b packages/server/test/advertising/funds/invoice.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

A row of `ads_charges` becomes one Stripe invoice with two lines (advertising, fee), tax worked out by Stripe and a footer that names the percentage and links Google's notice; it can be paid with the saved
card or voided. Whatever call the process dies after, the next call goes on from there: one invoice, two lines, one payment, also when more than 24 hours passed and Stripe forgot the keys. **A charge that is voided
while its attempt runs is never paid without our seeing it**: the row is void first, storing the invoice id is refused for a void row, and from then on Stripe decides which came first (contract section 6).
A draft that had to be deleted is made anew by the next try, with a new key, and never blocks the charge.
A fee of 0 still gives a second line of 0. Nothing books money yet (S07a).

## Read

- autobuild/SPEC.md: Q41.508, Q41.509, Q41.510
- autobuild/steps/TADY-contract.md sections 0 (items 7, 15), 5, 6, 14, 15
- packages/server/src/advertising/funds/ (deps.ts, charges.ts, customer.ts, text.ts, book.ts), packages/server/test/advertising/funds/support.ts
- packages/server/src/billing/stripe.ts lines 1 to 110
- packages/server-admin/src/credits/apply.ts lines 1 to 105 (look up, then create)
- tools/stripe-mock/invoicing.mjs (its routes name the pages)
- support.google.com/adspolicy/answer/9457109

## Owns

- packages/server/src/advertising/funds/invoice.ts, locales/en.json, index.ts
- packages/server/test/advertising/funds/invoice.test.ts, invoice-race.test.ts, support.ts (additions)

## Do not change

`packages/server/src/billing/**`; the stand-in (a gap in it is reported and repaired here only when it contradicts Stripe's page, with the page named).
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides `ensureInvoice` (`Stripe.Invoice`, `'void'` or `'again'`), `payInvoice`, `markVoid`, `settleVoid`. `settleVoid` books nothing: on `'paid'` it leaves the void unsettled for `syncInvoice` (S07a). `payInvoice` reads the invoice again first; paid already is `{ paid: true }`. The caller holds the lease (S08); here tests set it.
- Keys as contract section 6. Metadata of the invoice: `kind`, `tenantId`, `chargeId`, nothing else.
- Tax code: one constant per line, both `txcd_20060002` until the accountant answers (`docs/HUMAN_TODO.md`, S17). The words of the invoice come from `locales/en.json`.

## Done when

- `invoice.test.ts`: `invoice: two lines and a footer` (also with a fee of 0: a second line of 0), `invoice: a crash after each call` (thrown by `at` at each of draft, stored, both lines, finalized, opened, paid; then called again: one invoice, two lines, one payment), `invoice: after 24 hours` (the same with the clock moved on 25 hours), `invoice: a saved error is not replayed` (address missing, then corrected within 24 hours: finalised), `invoice: made anew` (a line that fails for good, wrong lines, a stored draft that is gone at Stripe, a crash between the deletion and clearing the id: the next try makes one new invoice with two lines, also within the same 24 hours), `invoice: void` (draft, open, paid meanwhile, already deleted, Stripe silent; without a stored id it is settled at once)
- `invoice-race.test.ts`: `invoice: void at each point of a running attempt` (the attempt waits at each `FundsPoint` while the charge is voided, then goes on: either void and nothing paid, or paid and `settleVoid` says so; never a payment on a void invoice id we do not know), `invoice: two processes` (two attempts at once: one invoice kept, the other draft deleted)
- no name, address or e-mail in metadata, keys or thrown messages (a test reads what the stand-in received)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS06b packages/server/test/advertising/funds/invoice.test.ts` passes

## Out of scope

Booking (S07a); reading errors, tries and messages (S08); amounts (S09a).

## Review

Write down the order of commits and Stripe calls of an attempt and of a void, and try every way to interleave them; look for a call to Stripe inside a transaction.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS06b | second look at the first own charge of a customer card: repeats, the 24-hour gap, voiding a running attempt (independent review done on Opus at high) | git log --oneline --grep '^TADYS06b' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS06b:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
