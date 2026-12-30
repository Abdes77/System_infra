STATUS: DONE

TADYS07b: the webhook branch (`onFundsEvent` in `packages/server/src/advertising/funds/events.ts`, two lines in `packages/server/src/billing/events.ts`), service credits without advertising invoices, and customer credit given back in `sync.ts`.

Verify: exit 0 in 1660 s

## For the review: an existing behaviour changed

**Alarm for unpaid invoices.** Until now every sync of an unpaid invoice raised `invoice_mismatch`. This step connects `invoice.payment_failed`, so each declined card would have alerted staff. Now:

| Invoice | Facts right | Facts wrong |
| --- | --- | --- |
| draft, open, uncollectible | nothing booked, no alarm | `invoice_mismatch` |
| paid, total covered | booked | `invoice_mismatch` |
| paid, total not covered | `paid_without_money` | `invoice_mismatch` |

- **Clause:** Q41.512 says "Anything else books nothing and raises the staff alarm"; contract section 7 says "A mismatch books nothing, raises `invoice_mismatch`". I read "not paid yet" as no mismatch. Taken literally, Q41.512 says otherwise, so please judge this. It is recorded in `docs/DECISIONS.md`.
- **Drafts:** one with fewer than two lines is still being made, so its lines and total are not compared. `ensureInvoice` compares them before it finalises.
- **Tests:** in `sync.test.ts`, "not paid" now expects no alarm; it still checks that nothing is booked and that the void stays unsettled. New: an uncollectible invoice and unfinished drafts raise nothing, and five kinds of wrong unpaid invoice raise the alarm. The six describe names are unchanged.

## Which path each event takes

| Event | Advertising invoice | Anything else |
| --- | --- | --- |
| `invoice.paid`, `invoice.payment_failed` | `syncInvoice`; id not recorded | old path, recorded once; the branch makes no call to Stripe |
| `invoice.payment_action_required`, `invoice.voided` | `syncInvoice` | old path answers false, as before; no call |
| `credit_note.created` | `syncInvoice` | one read of the invoice, then false as before |
| `refund.created`, `.updated`, `.failed`; `charge.dispute.created`, `.funds_withdrawn`, `.funds_reinstated`, `.closed` | `syncInvoice` | the payment's invoices are looked up, then false as before |
| `checkout.session.*`, `customer.subscription.*` | cannot occur | old path; no call |

An advertising event returns before `billing_event_once`, so it cannot mark any event as seen.

## Done when

1. **`events.test.ts`**, 36 cases in the six named groups, passed. All twelve events are covered. For the refund, dispute and credit note events the `invoice.paid` before them was lost, and that one event books the payment.
2. **`credit-back.test.ts`**, 14 cases in `sync: credit given back`, passed: every case of the brief, plus two syncs at once, a debt from before, a fee of 0%, an invoice paid wholly from credit, a mismatch, and Stripe not answering.
3. **`credits/advertising.test.ts`**, `service credits: advertising invoices`, passed: the same credit with and without the advertising invoice; another one-off invoice still counts.
4. **`packages/server/test/billing`, `billing-stage`, `packages/server-admin/test/credits`**, existing files unchanged: `npx vitest run` on these and `packages/server/test/advertising/funds`: 37 files, 851 tests passed.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Typecheck first failed on my new credits test; I corrected it and ran typecheck and lint again. `check` ran before that correction and again inside the full run.
6. **Full run:** the second one, 56,302 passed, 48 skipped, exit 0; no source file changed after it began. `node autobuild/steps/verify-proof.mjs check TADYS07b packages/server/test/advertising/funds/events.test.ts` reads this report, so it is run right after writing it.

**The first full run failed** (exit 1 in 1798 s) in one test outside this step: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", over its limit of 120 s. It passes alone (40 of 40). The same test failed in TADYS03 and TADYS06b, when thousands of closed test tenants had piled up. I ran `pnpm db:setup`, then `tools/db/prune-test-tenants.mjs --all` (2,863 deleted, local test databases only), and changed no file before the second run.

## Known and left as it is

- **Two alarms for one invoice.** Our own credit note makes Stripe send `credit_note.created`; that syncs again and raises `paid_without_money` a second time. Holding it back could lose the alarm when a process dies before raising it. S08 may want to merge them.
- **A cycle of imports exists.** `funds/customer.ts` (S06a) uses `billing/change.ts`, which imports `billing/events.ts`, which now imports this folder. The brief expected none. Only functions called later cross it; I loaded eight entry files each on its own without an error. Moving `subscriptionFields` out of `billing/events.ts` would end it.
- **When Stripe answers the credit note with a 500**, that answer is saved under the key for a day. Until then each sync fails and is sent again, and the charge stays unpaid.
- **Live check still open** (contract section 15): whether `starting_balance` and `ending_balance` of a too small invoice behave as the stand-in does, and whether the credit note restores the balance.

## For the next steps

- **S11a, S12:** our restoring credit note has `metadata.restores`; the later stages must leave it out. Until then refund and dispute events only sync.
- **S10:** syncing an unfinished charge raises no alarm any more.
- **Tests:** `fundsRig({ webhooks: true })` sends every event of the stand-in through the app; `rig.deliver(event)` signs and posts one; `rig.appDeps` is what the app uses.

Deviations:

- Invoice events are recognised by the signed payload (contract section 0, item 6, and the brief), not by the invoice read again as the table of Q41.513 says.
- `invoice.ts` exports `isRefusal`, and `packages/server/src/index.ts` exports `FUNDS_INVOICE_KIND` for the credits filter. Both are outside "Owns"; the alternative was a second copy.
- `sync.test.ts` is changed as described above.
- `rig.deliver` posts through the whole app, not through `onBillingEvent` alone as contract section 14 says.
- The credit note leaves out a line of 0; the contract says "both lines".

Skipped: none.

Rule 14: no new search; contract section 1 names the code to use. Used: `stripe` with its list paging, `billing/webhook.ts`, `invoiceAt`, `syncInvoice`, and the stand-in and helpers in the tests. The twelve event names were checked in `docs.stripe.com/api/events/types.md` on 22 December 2026. Nothing was copied, so `THIRD_PARTY.md` is unchanged. No screen was left out.

The choices are the seven `- TADYS07b:` lines in `docs/DECISIONS.md`. The line in `autobuild/FABLE_OWED.md` is the reviewer's to add.
