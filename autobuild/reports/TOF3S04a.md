STATUS: DONE

# TOF3S04a · An offer with a price of its own: the database

The first of two parts of S04. A version of an offer can name a price line of its plan; a signup stores it because the version names it; a company that came by an offer, or went on with one, holds the right price. Part b is the server: `saleOf`, `signup.terms` and `start`, `withoutOffer`, and staff's save with `priceId`.

Red first: packages/db/test/platform/offer-price.test.ts was written beside the migration and could not be run before the merge of TOF2 stood, so it was not seen red against a tree without `4240`: column and functions do not exist there. What each condition is worth is left to the review, which breaks them one by one.

## What was added

- `4240_offer_price.sql`: `trial_offers.price_id`; the trigger `trial_offers_price_guard` (a finished line of the offer's plan, never changed on a row); `offer_price`; `signup_set_offer_price`; `tenant_held_price` replaced from the body of 4220.
- The wrapper and its types, the grants, the isolation inputs and their two tests, the row of `docs/THREAT_MODEL.md`.

## Deviations

- **The trigger refuses a change on a draft too,** and a change to none: a draft with another price is another version as well.
- **The line has to be finished at Stripe** in the database, and not only in staff's procedure.
- **`signup_set_offer_price` also compares the address** of a prospect offer. The brief does not name it.
- **`tenant_held_price`:** "the company is on another offer by now" is read by the family, so another version of the same offer is the same offer.
- **`plan-prices-migrate.slow.test.ts` (TOF2)** leaves `4240` out together with `4220`: it names the table `4220` makes.
- **With the merge of TOF1, TOF2 and main:** `platformApi().provision_tenant` (TOF1S06aa) used variables that main had moved. It uses the wrapper's own transaction now. Over a transaction that is open already (`platformApiIn`) the two statements run in that one.

Deploy: one additive migration, `4240_offer_price.sql`, after `4220`, before the new server. A server of before ignores the column. Staff cannot set a price on an offer before part b.

Whole run: owed, shared with S01 and S03a.

Not verified: everything at the payment page (part b); `packages/db/test/platform/offer-fixed.test.ts` of TOF1S06b has to name `price_id` once it is in this branch.

## Closing block

```ts
offer_price(offerId): PlanPrice | null                       // null: none of its own, or a draft
signup_set_offer_price(signupId, offerId, priceId): boolean  // false: nothing written
tenant_held_price(tenantId, livemode): PlanPrice | null      // given by the offer taken, else by the signup
// raised by an insert or update of trial_offers: OFFER_PRICE_FIXED, OFFER_PRICE_PLAN, OFFER_PRICE_NOT_READY
```
