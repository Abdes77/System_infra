STATUS: DONE

TADYS06b: the invoice of a charge: `ensureInvoice`, `payInvoice`, `markVoid`, `settleVoid` in `packages/server/src/advertising/funds/invoice.ts`.

Verify: exit 0 in 1391 s

## Done when

1. **`invoice.test.ts`**, all passed: `invoice: two lines and a footer` (also a fee of 0), `invoice: a crash after each call` (seven points, once with the same try and once with the next), `invoice: after 24 hours` (seven points, clock 25 hours on), `invoice: a saved error is not replayed` (address, declined card), `invoice: made anew` (a line that fails for good, wrong lines, a stored draft that is gone, a crash between the deletion and clearing the id; all within the same 24 hours), `invoice: void` (draft, open, paid meanwhile, already deleted, Stripe silent, no stored id).
2. **`invoice-race.test.ts`**, all passed: `invoice: void at each point of a running attempt` (seven points, with Stripe told at once and only after the attempt; also in the gaps between the last look and each call), `invoice: two processes` (both made a draft: one kept, the other deleted; and the second goes on with the first one's invoice).
   Command for 1 and 2: `pnpm test packages/server/test/advertising/funds/invoice.test.ts packages/server/test/advertising/funds/invoice-race.test.ts`; both files are in the full run too. The slowest case took under 0.4 s alone.
3. **No name, address or e-mail** in metadata, keys or messages: `invoice: what Stripe is told` reads the requests the stand-in kept beside their keys, the paths, the keys and the messages of three failed attempts.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
5. **Full run**, last: `exit 0 in 1391 s`; no source file changed after it began. It was the second one. The first (1573 s) failed in one test outside this step: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", over its limit of 120 s. It passes alone (40 of 40). The likely cause is mine: my mutation runs had left about 2,500 test tenants in the local test database. I ran `pnpm db:setup` and `tools/db/prune-test-tenants.mjs --all` (local test database only) and changed no test.
   `node autobuild/steps/verify-proof.mjs check TADYS06b packages/server/test/advertising/funds/invoice.test.ts` is run after this report is written, because it reads it.

**Mutations.** 19 single changes to `invoice.ts`; the tests caught 15. For three of the other four I added cases or assertions (a tenant with another customer, a paid charge whose invoice is gone, a void that is settled already); I did not run those three mutations again. The fourth, a currency check that could never fail, I removed.

## Order of commits and calls, for the review

An attempt (C = commit under the lock, S = call to Stripe). No S is inside a C.

1. S list the customer's invoices, S create the draft, C store the id (refused when void, or when another id stands there; then S delete the own draft)
2. S read, S advertising, S read, S fee, S read, then check the lines (wrong: S delete, C forget the id, `again`)
3. S finalise, C state `open` and the page to pay on (refused when void)
4. S read, S read the card, read the row (void: stop), S pay

A void: C `markVoid`; S read; S delete or void; when refused, S read again (3 reads at most); C settled.

What is left to timing: a void between the last look at the row and the payment. Then Stripe decides, and `settleVoid` answers `paid` and stays unsettled.

## The notes of earlier steps

- **Invoice texts** (TADYS06a): Google's page was read on 22 December 2026 and the footer rewritten. The page asks advertisers to know the total cost including the third party's fee, so the footer now says that we work as a third party, the percentage, that the fee comes on top of the budget on its own line, and links the page as Google's guide for advertisers. The two line names stay.
- **What the stand-in only assumes** (TADYS05a, TADYS05b, "Not confirmed"): the code does not rely on the messages or missing codes of refusals; it reads the invoice again. It does not reach "paying without any card". It **does rely on one unconfirmed point**: that `metadata.part` of an invoice item stands on the invoice's line. If Stripe did not do that, every draft would be deleted and answered `again`: nothing would be charged wrongly, but nothing could be charged. The live check must settle this before the key goes on.

## For the next steps

- **S07a:** `payInvoice` and `settleVoid` book nothing. After `paid` from `settleVoid`, `next_at` stays set until `syncInvoice` clears it. An invoice voided at Stripe by hand is answered with status `void`; the row is left to `syncInvoice`.
- **S08:** `again` and `void` are normal ends. `ensureInvoice` sets the state `open` on a retry of a `failed` charge and leaves `error_code` alone. `payInvoice` answers `not_open` also when Stripe took a payment but has no money yet (a card pays at once, a bank debit would not). Both throw a plain `Error` when the tenant has no customer of its own to charge.
- **S09a, S11:** the point `void_marked` is the caller's, after the commit that holds `markVoid`.
- **A customer with a coupon at Stripe cannot be charged:** the invoice inherits the discount, so the draft is deleted at every try. The product makes no coupons. The cure is `discounts: ''` when the draft is made (page `api/invoices/create`); the stand-in refuses that parameter. This is a gap, not a contradiction of the page, so I did not change the stand-in.
- An attempt that dies between making a draft and storing its id, on a charge that is then voided, leaves an empty draft at Stripe. It can never be paid by itself (`auto_advance: false`).

Deviations:

- `charges.ts` (S06a): `chargeOf` is now exported; nothing else changed.
- `index.ts` is unchanged: nothing outside the folder needs these functions yet.
- The lines also carry `customer`, `currency` and `description`, which the contract does not list.
- `support.ts` got `claim`, `claimedCharge`, `withCall` (changes one call of the client) and `invoicesAt`.

Skipped: none. The tax code for both lines stays `txcd_20060002` until the accountant answers; its `docs/HUMAN_TODO.md` line belongs to S17.

Rule 14: no new search; contract section 1 names the code to use. Used: `stripe` through `billing/stripe.ts` with its own list paging and error classes, the look-up-then-create pattern of `packages/server-admin/src/credits/apply.ts`, `changeFunds`, `fundsCustomer`, `cardOf`, `fundsText`, and the stand-in in the tests. Nothing was copied, so `THIRD_PARTY.md` is unchanged. No screen was left out.

The choices are the eight `- TADYS06b:` lines in `docs/DECISIONS.md`.
