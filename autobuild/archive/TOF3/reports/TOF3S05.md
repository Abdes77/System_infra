STATUS: DONE

# TOF3S05 · An offer's price on staff's page, and the whole way in a browser

Staff choose for an offer the plan's price or one of the plan's finished prices, read what whoever comes by the offer pays before they save, and see which offers name a price, which offers are not sold and which places are held. A visitor whose trial was refused goes on without the offer.

## What was added

- `routes/trials/offer-price.tsx`: the field "Price" after the plan, and the price in the list, with why it is not sold.
- `routes/plans/price-words.ts`: what the prices of a plan say, moved out of `plans/prices.tsx`, because both pages use it.
- `trials/{queries,versions,offer-form,offer-fields}`: the price as a value of the form and as content of a version; the refusals of a save and of `reoffer` in words.
- `plans.prices`: `offers` for each line; the plan's page has the column "Offers", and the question before "Stop" says that so many go on selling it.
- `trials.offers.figures`: `held` and `waiting` for each offer; `/trials` says them beside "Used".
- `signup.terms`: `unsold`, for an offer whose own price cannot be charged now.
- Signup: `/signup/done` leads to `/signup?withoutOffer=true`, which shows the plan's terms and starts with them.

NOT FROM BLOCKS: /trials, /plans: staff pages that exist as hand-coded pages; this step adds a field, a column and two lines. /signup stands before any workspace.

Red first: apps/admin/test/offer-price.test.tsx: 48 failed, no field "Price". apps/client/test/signup-without-offer.test.tsx: 12 failed, `/signup/done` led nowhere and `withoutOffer` was not sent. packages/server-admin/test/trials/figures.test.ts: 2 failed, no `held`. packages/server-admin/test/plans/prices.test.ts: 2 failed, no `offers`. packages/server/test/signup/offer-price.test.ts: 4 failed, no `unsold`. The case in plan-prices.test.tsx was written before its code and not run without it.

## Rules

- **What is read is what is sent.** With another plan the choice goes back to the plan's price and says so. The choices are the answer for the plan in the form; a late one for the plan before is not drawn. An untouched price goes back as it was, also when the prices cannot be read.
- **After `stale`** a price goes with the plan that stays: a plan I chose keeps the price I read beside it, also when they chose the same plan with a price (theirs is said at the field), and their plan comes with theirs.
- **A price that is archived, different or gone at Stripe, or of the other mode,** says so at its choice, in the form of the offer that has it, and in the list for a running offer. One question for each plan that has such an offer; the list does not wait for it.
- **Places:** counted by the conditions of `platform.offer_places_left` and compared with it in a test; without a limit zero; numbers only.
- **Without the offer:** the address holds only `withoutOffer`; the plan and the seats come from the copy the tab kept for that user. A plan that only the offer opened: said, and no way on. The refusal is of one person: when another one signs in on the page, the choice goes from the form and the address.
- **An offer that is `unsold`** cannot be confirmed, with a card or without. A plan without a price still can, where no card is needed.

## Deviations

- **`signup.terms` got a member** (`packages/server/src/procedures/signup.ts`, its contract). The page could not tell an offer whose price cannot be charged from a plan without a price, where a trial without a card starts; a present test holds that. Nothing else of the procedure changed.
- **Files beyond the brief's list:** `offer-terms.tsx`, `terms.ts`, `rules.ts` and `trial-code.tsx` of the signup, a few lines each. In `trial-code.tsx` a code whose answer was lost leads on as well, when its trial was refused.
- **`plans/prices.tsx` changed by more than one line,** because its words moved out. It reads the prices at each opening: `/trials` keeps the same answer, and an offer saved there changes the count.
- **The link to the plan's prices opens a new tab,** so that nothing typed is lost. The prices are read again when staff come back.
- **The workspace name and its address are typed again** after a refused trial, as on the way back from the payment page today.
- **Two present tests know the new members:** `trials.test.tsx` (`priceId: null` in what is sent), `prices.test.ts` (`offers: 0`).
- **KOF4 stores more:** its offers have a limit, and 1,000 more signups hold a place or wait.
- **The browser test** makes the prices through the staff API and the offer on the page. The offer needs a card: the stand-in ends its trial at once, and the first payment is read there. It does not draw the workspace.

## Proof

- Browser: passed three times in a row, 17.1 s, 18.3 s and 18.0 s. With the payment page made at the plan's price (one change in `checkout.ts`, put back) it is red at the payment page.
- Eight more browser files beside it: 11 of 12 tests passed. `signup-trial.spec.ts` failed and passes alone. It fails in the same way without this step's file, when it runs after `offers`, `plan-and-settings` and `plan-prices`: a fourth trial without a card from one client address is refused. This step's test uses none.
- KOF4: figures p95 45.8 ms, pages 19 ms and 15.4 ms; target met.
- First load of the client: 328.19 kB (limit 350). Of this step it holds only `asked.ts`.
- No amount, currency, seller or offer's name in the code: `git diff -U0 -- 'apps/*/src' 'packages/*/src' | grep '^+' | grep -nE "€|\bEUR\b|\bUSD\b|Vanyre|amountMinor: [0-9]"` and the same search in the two new files find nothing.

Runs on the final code: `apps/admin/test` 2,083 passed; `apps/client/test/signup*`, `packages/server-admin/test/trials` and `test/plans`, `packages/i18n`, `packages/api-contract`, `packages/api-contract-admin`, `tools/kpi` and six files of `packages/server` 3,218 passed; typecheck, lint, check and `frozen.mjs` exit 0.

After the review (`TOF3S05.review.md`), joined with TOF1S09ab: the tests of the signup pages, of `/trials`, of the catalogs and of the two staff procedures 745 passed; `tsc` of both apps, `pnpm check` and `frozen.mjs` exit 0; the browser test 16.9 s, twice. Red before the review's repairs: 6 cases.

Browser time: 18.3 s
Floor: 75

Deploy: no migration. The servers before the pages, or together: a page of staff on an older server shows no count of offers and no places, and a signup page on an older server sends `withoutOffer` to one that has it since S04b. The limits of `TOF3S04c` stay: no offer gets a price before its server runs everywhere.

Not verified: Stripe itself; only the stand-in was asked. The refused trial was not walked in a browser, only in component tests and, for the server, in those of S04b. No screen reader was used. The whole `pnpm verify` was not run.

## Closing block

```ts
OfferFigures { ..., held: number, waiting: number }        // trials.offers.figures, staff only
PlanPriceLine { ..., offers: number }                      // plans.prices
signup.terms { ..., unsold?: true }                        // start would answer planKey/no_price
/signup?withoutOffer=true                                  // Asked.withoutOffer, read by askedOf
usePriceWords(), soldTo(), unsoldWhy(data, id)             // routes/plans/price-words.ts
<OfferPriceField />, <OfferPrice />, useUnsold(offers)     // routes/trials/offer-price.tsx
```
