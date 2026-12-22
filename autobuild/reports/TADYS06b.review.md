# Review of TADYS06b

Verify: exit 0 in 1657 s

One problem found and fixed; two points for the live check. No frozen contract file was changed.

## Found and fixed

1. **Medium: an attempt could try to delete the invoice that another try had already opened.** Try A makes a draft and stalls past its lease before it stores the id. Try B finds that draft in the customer's list, stores it and opens or pays it. The charge is then voided. A comes back, storing is refused (`void`), and A called `del` on the invoice the row holds. Stripe refuses that for an open or paid invoice, so `ensureInvoice` threw `StripeInvalidRequestError` instead of answering `void`. No money was lost, but a normal end looked like a failure of Stripe.
   - Fix in `packages/server/src/advertising/funds/invoice.ts`: after a refused store the row is read again, and the draft is deleted only when the row does not hold that same id. A void row's invoice is ended by `settleVoid`.
   - Test: `another try took over the draft and came to stored / opened / paid` in `invoice-race.test.ts`, under `invoice: void at each point of a running attempt`. `opened` and `paid` failed before the fix; `stored` passed before it too.

## Not fixed here: for the live check and S17

2. **Could be serious, not settled by Stripe's pages: the items of a deleted draft.** `api/invoices/delete`, `api/invoiceitems/delete`, `invoicing/overview` and `invoicing/integration/workflow-transitions` do not say whether the two items go with the draft or become pending items of the customer. `billing/invoices/subscription` says that pending items not tied to a subscription are billed with the next invoice of any active one, so the advertising money could be charged there as well. The stand-in deletes them with the draft and has no `DELETE /v1/invoiceitems`, so a defence cannot be tested here. The live check must delete a draft with lines and list the customer's pending items **before the key goes on**. If they stay, the items must be deleted before the draft. Written in `docs/DECISIONS.md`.
3. **Low: a customer with a coupon.** The report names this gap. Besides `discounts: ''` on the draft, `discountable: false` on both items (`api/invoiceitems/create`) looks like a cure. The stand-in refuses either parameter. I found no coupon or promotion code in the product's code.

## Order of commits and calls, and the interleavings

Read from the code. C is a commit under the lock, S a call to Stripe. No S is inside a C: every `changeCharge` callback only reads and writes the row.

- Attempt: S list, S create, C store id; S read, S item, S read, S item, S read; S finalise; C open; S read, S card, read row, S pay.
- Void: C void; S read, S delete or void (again after a refusal, 3 reads at most); C settled.

| Void committed | Result |
| --- | --- |
| before the id is stored | store refused; the attempt deletes its draft (now only its own); no payable invoice |
| after a crash between create and store | an empty draft stays at Stripe, `auto_advance: false`; never finalised by us |
| between store and finalise | settled first: the next call is refused, read again, gone, `void`; settled later: the invoice is opened, `storeOpened` is refused, `settleVoid` voids it |
| between open and the last look | `payInvoice` does not pay |
| between the last look and pay | Stripe decides: pay is refused, or `settleVoid` answers `paid` and stays unsettled |
| during a payment, or Stripe silent | `settleVoid` throws and stays unsettled |

Two attempts: with two drafts the row keeps the first stored and the other is deleted; with one draft the item keys are per invoice, so there are two lines; a second payment is refused or seen as paid by the read.
After 24 hours the list, the lines and the status are read before each write, so no forgotten key matters.

## Also checked

- Error classes against the installed SDK (`generateV1Error`): 400 and 404 are refusals; 409 and 5xx are `StripeAPIError`. What is thrown on or treated as lasting fits that.
- Tenant boundary: only `fundsCustomer` is charged, and draft and payment both compare the invoice's customer with it.
- Metadata, keys and messages carry ids only; the test reads what the stand-in received.
- Tests assert states at the stand-in, not only calls; nothing was weakened, and there are no stubs. `charges.ts` only exports `chargeOf`.
- Nothing was copied, so `THIRD_PARTY.md` needs no row. No new screen.

## Runs

- The two invoice test files: 85 of 85 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full run made again because a source file changed: exit 0 in 1657 s (56,192 passed, 48 skipped). `verify-proof.mjs check TADYS06b packages/server/test/advertising/funds/invoice.test.ts` was run after it and passes.
- The line for the second look is added to `autobuild/FABLE_OWED.md`.

Rule 14: one web search and Stripe's own pages, for point 2; no code was needed.
