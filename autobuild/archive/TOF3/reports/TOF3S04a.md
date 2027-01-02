STATUS: DONE

# TOF3S04a · An offer with a price of its own: the database

The first of two parts of S04. A version of an offer can name a price line of its plan; a signup stores it because the version names it; a company that came by an offer, or went on with one, holds the right price. Part b is the server: `saleOf`, `signup.terms` and `start`, `withoutOffer`, and staff's save with `priceId`.

Red first: packages/db/test/platform/offer-price.test.ts was written beside the migration and could not be run before the merge of TOF2 stood, so it was not seen red against a tree without `4240`: column and functions do not exist there. What each condition is worth is left to the review, which breaks them one by one (done: `autobuild/reports/TOF3S04a.review.md`, "What was run").

## What was added

- `4240_offer_price.sql`: `trial_offers.price_id`; the trigger `trial_offers_price_guard` (a finished line of the offer's plan, never changed on a row that is not a draft); `offer_price`; `signup_set_offer_price`; `tenant_held_price` replaced from the body of 4220.
- The wrapper and its types, the grants, the isolation inputs and their two tests, the row of `docs/THREAT_MODEL.md`.

## Deviations

- **The trigger refuses a change to none too.** Since the review a draft may get another price, as `4202` of TOF1S06b lets a draft change in every other column; on any other row the refusal is the one of `4202`: `OFFER_VERSION_FIXED`, a `check_violation` with the detail `price_id`.
- **The line has to be finished at Stripe** in the database, and not only in staff's procedure.
- **`signup_set_offer_price` also compares the address** of a prospect offer. The brief does not name it.
- **`tenant_held_price`:** "the company is on another offer by now" was read by the family. The review reads it by the version (its finding 1): a company is on another version only by `tenant_take_offer`, and then holds what that version names.
- **`signup_set_offer_price`** answers false for a version that is out of time too (the review's finding 2).
- **`plan-prices-migrate.slow.test.ts` (TOF2)** leaves `4240` out together with `4220`: it names the table `4220` makes.
- **With the merge of TOF1, TOF2 and main:** `platformApi().provision_tenant` (TOF1S06aa) used variables that main had moved. It uses the wrapper's own transaction now. Over a transaction that is open already (`platformApiIn`) the two statements run in that one.

Deploy: one additive migration, `4240_offer_price.sql`, after `4220`, before the new server. A server of before ignores the column. Staff cannot set a price on an offer before part b.

Whole run: GitHub run 53176813684, every job green at cd6b2c4bf8ab2069166489d55a19b5d2814352ac

Not verified: everything at the payment page (part b); `packages/db/test/platform/offer-fixed.test.ts` of TOF1S06b has to name `price_id` once it is in this branch.

## Closing block

```ts
offer_price(offerId): PlanPrice | null                       // null: none of its own, or a draft
signup_set_offer_price(signupId, offerId, priceId): boolean  // false: nothing written
tenant_held_price(tenantId, livemode): PlanPrice | null      // given by the offer taken, else by the signup
// raised by an insert or update of trial_offers: OFFER_PRICE_PLAN, OFFER_PRICE_NOT_READY, and on a row
// that is not a draft OFFER_VERSION_FIXED (check_violation, detail `price_id`)
```

## The gate

On the joined tree before the review: typecheck, lint, check exit 0; db, contracts and server-admin passed; server parts 1, 3, 4 and 6 passed; parts 2 and 5 had one red test each (`assistant/grounds.test.ts`, `billing/ended-unpaid.test.ts`), which are not of this track, pass alone, and are repaired by chain E and in main `954aa3f539`. After the review's repairs: 114 files with 3,497 tests of platform, signup, billing, isolation and trials passed, and typecheck, lint and check again. The whole packages run again with S04b.
