# TADYS07b: review

Verify: exit 0 in 1732 s

One problem found and fixed. The webhook branch and the subscription path needed no change.

## Fixed

**Customer credit could be given twice after a refusal (medium: money, rare).** `packages/server/src/advertising/funds/sync.ts`
When Stripe refused the restoring credit note, the row became void and settled, and staff were told to put the balance right by hand (contract section 7). Every later sync of that invoice still tried the credit note again. Once Stripe had forgotten the key (24 hours), a late or resent event would have made the note on top of the repair by hand.
Now no restoring note is made once the row that holds the invoice is void and settled. The row is settled only after the note was made or refused, so a crash in between still ends with exactly one note.
Test: `credit-back.test.ts`, "refused, then put right by staff: a later sync does not give it back a second time". It failed before the fix. One line added to `docs/DECISIONS.md`.

## Which path each event takes (`billing/events.ts`, read line by line)

| Event | Advertising invoice | Anything else |
| --- | --- | --- |
| `invoice.paid`, `invoice.payment_failed` | `syncInvoice` | old path as before, no extra call to Stripe |
| `invoice.payment_action_required`, `invoice.voided` | `syncInvoice` | false as before, no extra call |
| `credit_note.created`, three `refund.*`, four `charge.dispute.*` | the invoice is looked up, then `syncInvoice` | looked up, then false as before |
| two `checkout.session.*`, two `customer.subscription.*` | does not occur | old path as before, no extra call |

- An advertising event returns, or throws, before `billing_event_once`. It cannot mark any event as seen and never reaches `billing_set_past_due`.
- New for foreign refunds, disputes and credit notes: if Stripe cannot be read, the answer is 500 and the event is sent again; before it was 200. That is right, because it is not yet known whose the event is.

## The customer's balance when Stripe marks an invoice paid without money

- Credit 970, total 1,000: -970, then 30, then -970 after the credit note. Without credit and with a debt from before it also ends where it began.
- Paid wholly from credit counts as money. Marked paid out of band gives nothing back and raises the alarm.
- Two syncs at once make one note. A conflict (409) is not taken for a refusal: the SDK makes `StripeInvalidRequestError` only from 400 and 404.

## Judged, no change

- **No alarm for a right but unpaid invoice** (the builder asked for a judgement): accepted. Q41.512 lists "not paid" among what raises the alarm, but declined cards are now synced on every event and later every 15 minutes, and Q41.517 has its own way for them. Wrong facts still raise `invoice_mismatch` while unpaid. The changed expectation in `sync.test.ts` still checks that nothing is booked, and new cases cover the wrong unpaid invoices.
- **`paid_without_money` raised twice** through our own `credit_note.created`: harmless, and holding it back could lose it.
- **Import cycle** through `funds/customer.ts` and `billing/change.ts`: only functions called later cross it.
- **Service credits:** the filter leaves out only this kind. No other product code outside this track lists Stripe invoices.
- Only the live check can show whether real Stripe sets `starting_balance` and `ending_balance` as the stand-in does (contract section 15).

## Checks

- `packages/server/test/advertising`, `packages/server/test/billing`, `packages/server/test/billing-stage`, `packages/server-admin/test/credits`: 37 files, 852 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full run made again because `sync.ts` changed: 56,303 passed, 48 skipped, exit 0, first try. `verify-proof.mjs check TADYS07b packages/server/test/advertising/funds/events.test.ts`: ok.
- Frozen contract files changed: none. Copied files: none, so `THIRD_PARTY.md` is unchanged. No secrets in the diff.
- The line for the second look is in `autobuild/FABLE_OWED.md`.

Rule 14: no search needed for the fix.
