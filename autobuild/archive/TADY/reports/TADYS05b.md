STATUS: DONE

TADYS05b: the Stripe stand-in: credit notes, refunds, disputes, control of events, own ledger (`tools/stripe-mock/money-back.mjs`).

Verify: exit 0 in 1497 s

Attempt 2. The gate refused attempt 1 because two later briefs had been edited; the orchestrator says those edits were its own, and they are undone. This attempt changed no source file, so the full run of attempt 1 still stands. The code, the tests and this report were read again against the brief, contract sections 11, 12 and 15 and Stripe's pages (fetched again on 22 December 2026), and the checks of points 3, 4 and 5 were run again.

## Done when

1. **`money-back.test.ts`** through `createStripeClient`: `stand-in credit notes` (11), `stand-in refunds` (6), `stand-in disputes` (7), `stand-in: events held, dropped, repeated, reordered` (7), `stand-in: own ledger` (4), all passed; the slowest case took 145 ms in the full run.
2. **The named cases**
   - part of both lines: "a part of both lines: the preview gives its tax ..." (5,001 + 750 gives tax 1,438, total 7,189);
   - a second note above the rest: "refuses a second note above the rest, also when the refund of the first failed";
   - `credit_amount` over an invoice only the balance paid: "puts the amount back on the balance when only the balance had paid" (-750 back to -2,000), and the invoice too small to charge (30 back to -970);
   - a held refund: "a held refund is pending, then succeeds ...", "a refund fails or is canceled with its reason ..." (`failure_reason`).
3. **Older tests unchanged and green**: `node autobuild/steps/verify-proof.mjs tests TADYS05b '<the five titles>' tools/stripe-mock/test/money-back.test.ts tools/stripe-mock/test packages/server/test/billing`: 20 files, 330 passed. `git status` shows no changed test file, only the new one.
4. **Every new route names its page and the date** (38 lines with `docs.stripe.com` in the new file). Routes under `/mock/` are not Stripe's and say so.
5. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
6. **Full run** (made in attempt 1): one, last, `exit 0 in 1497 s`: 50,908 passed, 46 skipped, 0 failed. No source file changed after it began.
   `node autobuild/steps/verify-proof.mjs check TADYS05b tools/stripe-mock/test/money-back.test.ts`: run after this report was written; its result is in the last section.

## Control routes

| Route | Does |
| --- | --- |
| `POST /mock/customers/:id/next-refund` `{ pending: 'insufficient_funds' \| 'processing' \| 'charge_pending' }` or `{ refuse: 4xx, code?, type?, message? }` or `{}` | holds the next refund, or refuses the next `POST /v1/refunds` |
| `POST /mock/customers/:id/next-credit-note` `{ refuse, ... }` or `{}` | refuses the next `POST /v1/credit_notes` |
| `POST /mock/refunds/:id/succeed`, `/fail { reason? }`, `/cancel { reason? }` | settles a refund |
| `POST /mock/invoices/:id/refund { amount?, reason? }`, `/credit-note { lines?, refund_amount?, credit_amount?, memo?, reason? }` | "the dashboard": no metadata of ours |
| `POST /mock/invoices/:id/dispute { amount?, inquiry?, reason? }`, `POST /mock/disputes/:id/escalate`, `/win`, `/lose`, `/close` | disputes |
| `POST /mock/events { mode }`, `GET /mock/events/held`, `POST /mock/events/release { ids? }` or `{ order: 'made' \| 'reversed' }` | delivery |
| `GET /mock/ledger?customer=` | the stand-in's own figures |

## For the next steps

- **S11a, order of a staff retry.** Stripe's page says refunds made by the Refund API are taken off what can still be credited. Read literally, a failed refund that is retried with `refunds.create` counts twice: in its credit note and as a refund. Make the credit note for the rest before that retry; afterwards the stand-in refuses it. If the rest becomes refundable only later, it cannot go out by credit note at all, only by `refunds.create`.
- **S12, a lost dispute can return part of the money.** `disputes/best-practices` ("Disputes on partially refunded payments") says the dispute then ends as `lost` and the partially refunded amount comes back. Contract section 12 knows only "withdrawn" or "reinstated", so such a dispute would be read wrongly. The brief does not ask for it, and the stand-in cannot play it.
- **S14c, sums above the payment.** `refundedMinor + disputedMinor` can be above `paidMinor`, because a customer may dispute what was already refunded. Pending refunds count as refunded.
- **S14a, `reorder` is global.** It swaps every two events, whoever they belong to. With tenants in parallel, an order within one tenant needs `hold` and `release { ids }`.

Not confirmed:

No page read settles these; the stand-in's answer is a choice.

- How Stripe rounds the tax of a partial credit note. Here: tax of everything credited so far less what earlier notes gave back.
- Whether a retried refund counts against the rest as described above, and whether a failed or canceled refund stops counting (here: yes to both).
- The messages, and that there is no `code`, for a credit note above the rest, parts that do not add up, a refund above the rest and a payment intent without a payment. Here 400 `invalid_request_error`.
- Whether a line amount of 0 is accepted (here: yes, as the contract sends both lines), and `refund_amount` or `credit_amount` of 0 (here: refused).
- The order of `credit_note.created` and `refund.created`; that a failing refund sends `refund.updated` before `refund.failed`; that a canceled one sends only `refund.updated`; the order of `charge.dispute.closed` and `.funds_reinstated`.
- Whether `balance_transaction` of a pending refund is null, and whether the refund of a credit note has empty metadata.
- Whether a payment can be refunded after a dispute over a part of it was lost (here: refused, `charge_disputed`), and whether a credit to the balance is possible while it is disputed (here: yes).
- Whether the dispute fee comes back after a win: `disputes/how-disputes-work` says generally not, `testing` says the test evidence credits "related fees". Here it does not.
- The spelling of `reporting_category` for a dispute (`dispute`, `dispute_reversal`): `reports/reporting-categories` says there are categories for disputes and dispute reversals, but its text as served here does not give their values. Fee and exchange rate are made up.

Deviations:

- `server.mjs` changed in more than the hook in `send`: the eight new event types in `SAME_SHAPE`, without which `buildEvent` throws; `dispatch` split off from `send`, handed to `invoicing.mjs`; and comments.
- `invoicing.mjs`: a planned 409 or 429 is not saved under its idempotency key; `moveBalance` answers the entry it made.
- `money-back.mjs` has about 1,060 lines, more than the 700 the brief names for `invoicing.mjs`. About a tenth is lists of Stripe's values.
- Added beyond the brief: `escalate`, `close` and a late `win` of disputes, since Stripe's pages describe them; `GET /mock/events/held`, needed to name events for release.
- A dispute above what the payment has left is refused. `disputes/how-disputes-work` ("Disputed amount") says a disputed amount can be higher than the charge, though rarely (exchange rates, several payments in one dispute); the stand-in cannot play that.
- Refused although Stripe knows them: credit notes on open invoices, and `quantity`, custom lines, `out_of_band_amount` and linked refunds.
- Choices are in `docs/DECISIONS.md`, ten lines `- TADYS05b:`.

Rule 14:

No npm search: contract section 1 names the existing stand-in as the code to extend. Used from the repository: `invoicing.mjs` and `server.mjs` with their fixtures, and the `stripe` package through `createStripeClient` in the tests. No file copied, no dependency added.

Skipped:

No live check belongs to this step. No screen is left out.

## Proof check

`verify-proof check TADYS05b: ok` (exit 0)
