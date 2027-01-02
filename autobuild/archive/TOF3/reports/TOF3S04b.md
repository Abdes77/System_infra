STATUS: DONE

# TOF3S04b · An offer with a price of its own: the signup

The second of three parts of S04. Whoever comes by an offer that names a price is shown, stores and pays that price, at once or after a trial of any length; nobody else does. Part c is staff's save (`priceId` in `trials.offers.save`); it waits for TOF2S04, whose checks of a price it uses.

Red first: packages/server/test/signup/offer-price.test.ts was written before it could run and its first run was red for its own wiring, not for the code. What each condition is worth is left to the review.

## What was added

- `billing/prices.ts` `offerPrice`; `billing/sale-price.ts`: `saleOf` and `saleUnasked` take the offer, and `Sale.ofOffer` says whose price it is.
- `procedures/signup.ts`: the price of the offer in `terms`, in the comparison with `seen` and in `start`; `withoutOffer` in both; no payment page after a refused trial of such an offer.
- `platformApi().signup_offer_price`: read from two functions that exist, no migration.
- Contract `signup`: `withoutOffer?: true` in `terms` and `start`.

## Rules

- **The offer names a price that cannot be sold here** (other mode, other plan, archived or different at Stripe): `terms` tells no price, `start` answers `no_price`, also for a trial without a card, with `seen` or without. Never the plan's price instead. While Stripe does not answer, a trial without a card starts at the price of our line.
- **Before every payment page of a signup** (`createCheckout`, by the review): a line that was never in use is sold only while the offer the signup stored names it; else `no_price`.
- **The offer goes after its price was stored:** `terms_changed`; no code, no page, no funnel event, and the id of that signup is not answered. So `signup_started` is counted after the offer is stored, in every signup.
- **The trial is refused after its code:** `signup.status` answers `terms_changed` and makes no page. With `withoutOffer` the visitor sees and takes the plan's own terms.
- **`withoutOffer`** looks up no offer, reads no code and sells only a public plan.

## Deviations

- **`terms_changed` after a refused trial:** the brief asks for the answer of an offer that is gone. `status` has no such answer of its own; this one makes the page ask for the terms again.
- **The plan may have no line in use:** an offer's price is sold also where the plan is still sold by its lookup key. Staff's save refuses that (part c).
- **The guard of 4240** leaves a version that is not a draft to 4202 when only its plan is changed.

Deploy: no migration of its own. An older page that sends no `withoutOffer` gets, after a refused trial of an offer with a price, its general text for `terms_changed`; the way on comes with S05.

Whole run: GitHub run 53176813684, every job green at cd6b2c4bf8ab2069166489d55a19b5d2814352ac

Not verified: staff's save (part c), the pages (S05), and a company that takes an offer by `billing.takeOffer` (TOF1S09b); its price is tested by the function of the database.

## Closing block

```ts
saleOf(planKey, offerId?, deps?) / saleUnasked(planKey, offerId?, deps?): { choice, price, ofOffer? }
offerPrice(planKey, offerId, deps?): PriceChoice | null | undefined   // undefined: the plan's price holds
signup.terms / signup.start  { ..., withoutOffer?: true }
signup.status: VALIDATION seen/terms_changed   // a refused trial of an offer with its own price
```
