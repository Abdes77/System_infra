STATUS: DONE

# TOF3S04c · An offer with a price of its own: staff's save

The last of three parts of S04. Staff name a price of the plan in an offer; the signup sells it since part b.

Red first: packages/server-admin/test/trials/trials.test.ts: the exact answer of an offer had no `price` and `priceId`. The new file was written beside the code, so what its conditions are worth is shown by the mutations below.

## What was added

- Contract: `priceId` in `trials.offers.save`; `priceId` and `price` in every answer with an offer.
- `prices/offer-price.ts` `offerPriceProblem`: whether an offer of the plan can be sold at the line. It uses TOF2S04's `checkLine`, so an offer and `plans.priceUse` ask the same.
- `procedures/trials.ts`: the question to Stripe before the transaction, the comparison under the lock, the column, the staff log. `row-version.ts`: the price is content.

## Rules

- **Another price is another version;** a draft is changed in place. Left out it stays, `null` takes it away.
- **Refused at `priceId`:** `invalid_id`, `unknown_price`, `other_plan`, `payments_not_set_up`, `other_mode`, `not_ready`, `price_differs`, `take_over_first`, `not_answered`.
- **A published version that gives what it gave** is not asked about, nor is Stripe: its numbers and its end stay open to staff when its price was archived or Stripe is silent.
- **What is offered again is asked about:** an offer that ended and is opened again, and a version given to `trials.offers.reoffer` (the issue stands at `id`).
- **A draft that moves to another plan** brings a price of that plan or none, in one statement.
- **The log** has the ids under `changed` and what they come to (amount, currency, interval, tax) under `price`, of a save and of `reoffer`.

## Deviations

- **The errors of 4240 are not translated.** Plan, mode and Stripe's id of a finished line never change and no line is removed (4220), so what was checked before the transaction holds in it, and the save never changes the price of a published row. An answer of 4240 here would be a fault, and stays one.

Deploy: no migration of its own; 4240 first. An older staff page sends no `priceId` and so keeps it. An older staff server does not know the price: a new version it makes has none. So no offer gets a price until the new server runs everywhere, and after a step back to an older release no offer with a price is changed.

Mutations: 17 of 17 red in `offer-price.test.ts` before the review; `everInUse` only after a case was added for it. Those of the review are in `TOF3S04c.review.md`.

Not verified: the page (S05).

## Closing block

```ts
trials.offers.save { ..., priceId?: string | null }
TrialOffer.priceId / TrialOffer.price { id, amountMinor, currency, interval, tax, inUse } | null
offerPriceProblem(planKey, priceId): OfferPriceProblem | null
```
