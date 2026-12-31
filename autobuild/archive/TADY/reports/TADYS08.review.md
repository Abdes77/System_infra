# TADYS08 · Review

Verify: exit 0 in 1757 s

Reviewed: `git diff b81bdbea9 54f506a5f` (the step's own changes; the rest of the range is a merge of main). Two problems found and fixed.

## Found and changed

1. **The card was tried again after the bank asked for confirmation (serious, Q41.517).** If the process died after the bank's answer and before it was stored, the job tried the card again when the lease ran out. The same happened, by the plan, when only Stripe's answer was lost and the try ended as `stripe`. The builder named the first case and said that nothing on our side knows the answer. Stripe does know: it keeps it on the payment intent of the invoice.
   - `packages/server/src/advertising/funds/invoice.ts`: `isConfirmationAsked` reads the open payment of the invoice with its payment intent. True for `requires_action`, or a last error `authentication_required` (code or decline code).
   - `packages/server/src/advertising/funds/attempt.ts`: from the second try on, a try no person asked for reads that first. If the bank asked, the try ends as `action_needed` without a payment: plan ended, event and one message written.
   - `tools/stripe-mock/invoicing.mjs`: the list of invoice payments takes `expand[]=data.payment.payment_intent`, written from Stripe's pages; other expansions are refused.
   - Tests: four cases in `attempt.test.ts` (process dies, three forms of the bank's request; answer lost), which fail without the fix; one that a decline that was not stored is still tried again; one in `tools/stripe-mock/test/invoicing.test.ts`.
   - `docs/DECISIONS.md`: the builder's line on this gap is replaced. The paragraph "One gap" in `TADYS08.md` no longer holds.
2. **A title that could be read as a demand for money (small).** `action_needed` said "A payment for your advertising is waiting for you". It now says "A payment for your advertising could not be made without you"; its body and label follow. No new test: the existing test on words for owing covers the new texts.

## Left as it is, for S09a

- An unpaid charge keeps the percentage it was made with. If a person then agrees to a lower one, `attemptCharge` still charges the higher one, because the claim of contract section 6 compares only the budget. Nothing reaches this today. `setBudget` must replace such a charge, also when the budget is the same.
- If a person saves another card after a bank request that was not stored, the job does not try it; it is used when a person asks.

## Checked without a finding

Claim and lease (two at once, a late loser, paid or void meanwhile), unsettled voids, plan of tries, agreement and lower fee, transaction of state, event and message, `renewed` told in the sync, amounts by currency, recipients.

## Not proven

That Stripe itself shows the bank's request on the payment intent this way comes from its pages and was tested only against the stand-in, not against a live account.

## Commands

- Full run after the last source change: exit 0, 58,354 passed, 48 skipped. `verify-proof.mjs check TADYS08 …/attempt.test.ts`: ok.
- The gate's `verify-proof.mjs tests` command, `notify-only.mjs`, `--only typecheck`, `--only lint`, `--only check`: exit 0 each.

No frozen contract file was changed. Nothing was copied, so `THIRD_PARTY.md` is unchanged. The line in `autobuild/FABLE_OWED.md` is added.
