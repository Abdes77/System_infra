STATUS: DONE

# TOF3S04c · An offer with a price of its own: staff's save

The last of three parts of S04. Staff name a price of the plan in an offer; the signup sells it since part b.

## What was added

- Contract: `priceId` in `trials.offers.save`; `priceId` and `price` in every answer with an offer.
- `prices/offer-price.ts` `offerPriceProblem`: whether an offer of the plan can be sold at the line. It uses TOF2S04's `checkLine`, so an offer and `plans.priceUse` ask the same.
- `procedures/trials.ts`: the question to Stripe before the transaction, the comparison under the lock, the column, the staff log. `row-version.ts`: the price is content.

## Rules

- **Another price is another version;** a draft is changed in place. Left out it stays, `null` takes it away.
- **Refused at `priceId`:** `invalid_id`, `unknown_price`, `other_plan`, `payments_not_set_up`, `other_mode`, `not_ready`, `price_differs`, `take_over_first`, `not_answered`.
- **A published version that gives what it gave** is not asked about: its numbers and its end stay open to staff when its price was archived.
- **A draft that moves to another plan** brings a price of that plan or none, in one statement.
- **The log** has the ids under `changed` and what they come to (amount, currency, interval, tax) under `price`.

## Deviations

- **The errors of 4240 are not translated.** Plan, mode and Stripe's id of a finished line never change and no line is removed (4220), so what was checked before the transaction holds in it, and the save never changes the price of a published row. An answer of 4240 here would be a fault, and stays one.
- **`trials.offers.reoffer` asks nothing about the price**, as before about the rest of a version. One whose price was archived answers `no_price` at the signup.

Deploy: no migration of its own; 4240 first. An older staff page sends no `priceId` and so keeps it.

Not verified: the page (S09).

## Closing block

```ts
trials.offers.save { ..., priceId?: string | null }
TrialOffer.priceId / TrialOffer.price { id, amountMinor, currency, interval, tax, inUse } | null
offerPriceProblem(planKey, priceId): OfferPriceProblem | null
```
