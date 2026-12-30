# TADYS12 · Refunds and disputes made outside, and the live check file

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS12 > .tmp/run-TADYS12.out 2>&1 &   # log: .tmp/tady-TADYS12.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS12.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS12 packages/server/test/advertising/funds/dispute.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`, then `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, never with plain `node`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

When money leaves without us, the ledger follows: a refund or credit note made in Stripe's dashboard books `refunded`; a dispute books `disputed` when money is withdrawn and the reverse when it comes back; an inquiry books
nothing. The amount is split over media, fee and tax in proportion to what remains of the invoice, no part above its rest. **Losses from outside are compared, not counted**: for each outside refund, credit note and dispute, what Stripe has taken against what is booked for it, at every sync and by one function,
so a part that did not fit at first (because a refund of ours was under way) is booked in the same change in which that refund is booked back. Our own refunds are recognised and never counted twice. A lost dispute can return a part of the money: what counts is what was withdrawn less what came back. A dispute ends collection like a stop, raises the
alarm and tells the watchdog. All this also with the key off. The tenant may start again by paying.

A person can run the money path once in Stripe's test mode: `packages/server/test/live/ads-funds.live.test.ts`, run by `pnpm test:live ads-funds`, skipped unless `ERP_LIVE=1` and `STRIPE_SECRET_KEY` starts with `sk_test_`
(another key fails before any call). It makes a customer with a test card and an address, one charge, waits for `paid`, compares the fields and states this track relies on (contract section 15, "Not settled"), refunds by
credit note and prints what it saw. **Nobody runs it in this build** and no key is used.

## Read

- autobuild/SPEC.md: Q41.503 rules 2, 3, 5; Q41.513; Q41.521
- autobuild/steps/TADY-contract.md sections 0 (items 9, 17), 3, 7, 11, 12, 15
- "For the next steps" in autobuild/reports/TADYS05b.md; https://docs.stripe.com/disputes/best-practices.md, "Disputes on partially refunded payments"
- packages/server/src/advertising/funds/ (sync.ts, refund.ts, events.ts, ledger.ts)
- packages/server/test/live/stripe.live.test.ts, tools/test/live.mjs

## Owns

- packages/server/src/advertising/funds/dispute.ts; sync.ts (stage 3), index.ts
- packages/server/test/advertising/funds/dispute.test.ts, outside-refund.test.ts
- packages/server/test/live/ads-funds.live.test.ts
- tools/stripe-mock/money-back.mjs: the smallest control route that lets a dispute be lost with a part of the money back, with the page it was written from; tools/stripe-mock/test/money-back.test.ts: a case for it, every existing case unchanged

## Do not change

`refund.ts` except for a function it must export; `ledger.ts`, `book.ts`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Keys `refund:<re_…>:<n>`, `credit:<cn_…>:<n>`, `dispute:<dp_…>:<n>`, and for money that comes back `refund_failed:<re_…>:<n>` (an outside refund that failed), `dispute_won:<dp_…>:<n>`. `splitLoss` is in `loss.ts` (S11a).
- A dashboard refund linked to a dashboard credit note is one loss: the credit note is booked by its part that went to the balance, the refund by its amount.
- **Stage 3 leaves out credit notes with `metadata.restores`** (S07b): they are no loss.
- The target of a dispute is withdrawn less reinstated by its `balance_transactions`, not its state (contract section 12): `lost` alone decides nothing.
- A `shared` row (contract 17.1) has no charge: it changes neither the rest nor the split of a loss. Losses from outside do not ask the share port.
- A refund booked before its failure is reversed by the failure, never erased. Stage 2 (our refunds) runs before stage 3, in the same transaction.

## Done when

- `dispute.test.ts`: `dispute: withdrawn, won, lost`, `dispute: lost, and a part comes back` (after a partial refund of ours; the part back in one event with the closing and in a later one; another account currency; then won after all: all back; `left` and the parts by hand), `dispute: inquiry`, `dispute: partial, and after a refund`, `dispute: while a refund is pending` (refund of 100 booked, 100 disputed, the refund fails with `charge_for_pending_refund_disputed`: `left` 0 at every moment, the dispute booked in full, in every order of the events), `dispute: ends collection` (no renewal, the rest refunded after 30 days, `funds.refund` possible, a new `setBudget` starts again and the next daily reading of the same dispute does not end it), `dispute: key off`
- `outside-refund.test.ts`: `outside refund`, `outside refund: our own is not counted twice` (credit note and `refunds.create`, with the events in each order), `outside refund: more than is left` (an `absorbed` row, `left` 0), `outside refund: while ours is pending` (1,000 paid, ours of 800 booked and `sending`, 1,000 refunded in the dashboard, ours refused: `left` 0 at every moment, the outside refund booked in full in two rows; the same with ours failing later, with a dashboard credit note, and with a dashboard refund that then fails), `outside refund: key off`, `outside refund: every event lost` (found by the daily reading), `outside refund: restored credit is no loss`, `outside refund: a void charge that was paid` (its payment refunded or disputed later, the event lost: found too)
- the live file exists, its cases are skipped here, and one case in `outside-refund.test.ts`'s folder proves that it refuses a key that does not start with `sk_test_` (the guard is a function the test imports); the report says it was not run against Stripe
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS12 packages/server/test/advertising/funds/dispute.test.ts` passes

## Out of scope

Staff procedures; pausing campaigns (TADS).

## Review

"`left` at every moment" is read by a second connection while the change is held open, and after a crash at each point. Play a dispute after a partial refund of ours in three orders of events and add up media, fee and tax by hand. Read the live file for any way it could run with a live key.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS12 | second look at losses from outside: never twice, never missed, never above the rest (independent review done on Opus at high) | git log --oneline --grep '^TADYS12' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS12:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
