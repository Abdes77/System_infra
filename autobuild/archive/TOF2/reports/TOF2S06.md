STATUS: DONE

# TOF2S06: the signup keeps the price it was shown

A signup stores the price line it was shown and is charged that one: at once, after coming back to the
payment page, or at the end of a trial without a card, whatever staff did to the plan's price meanwhile.

## What was built

- `billing/sale-price.ts`: `saleOf(planKey)` answers the choice and the price of one read, checked at
  Stripe as before every sale; `salePriceOf` wraps it. `saleUnasked` is the same without a request: a line
  is known here. `priceOfLine` says a line as the signup says prices.
- `procedures/signup.ts`: `signup.start` reads the price once and uses that answer to compare with `seen`,
  for `no_price` and to store. `keepPrice` stores it directly after the signup and its region, before the
  funnel event, the offer, the code and the payment page. `signup.terms` names the seller of the line.
- `billing/checkout.ts`: `createCheckout` takes the stored line (`storedPrice`), without one the price of
  now; `createTenantCheckout` asks `priceFor`. Both pass through `chargedPrice`.
- `tools/kpi/plans.mjs` chooses, `plans-price.mjs` and `plans-worker.ts` measure TOF2-KOF3.

## Done when

| Point | Where |
| --- | --- |
| The amount charged is the one shown, with a card, without one, by an offer, after each change | `test/signup/price.test.ts`, "the amount charged is the amount shown"; the 14 days are the title with O4 |
| A change between comparing and storing: `terms_changed`, and no funnel event, mail, page or use of an offer (counted) | the same file, "a change between the comparison and the storing", for no offer, with a card, without one |
| A takeover at that moment: stored at the same terms, else `terms_changed`; the price is read once | "a price by lookup key that staff take over"; "the price is read once" |
| A trial begun before the takeover pays its amount after two later changes; the service away; another tax | the same file |
| Another plan at its price of now; the other mode, archived, different: not sold; a company that had a subscription: price of now; an open page is replaced | `test/billing/checkout-price.test.ts` |
| Plans without a line as before | the 65 older files of `test/signup/` and `test/billing/` pass unchanged (1,451 tests) |

KOF3: (written as TOF2-KOF3) 200 of 200 payment pages ask for what `signup.terms` told last, over 20 changes and 21 prices; 27 times `terms_changed`, for all 20 signups whose price changed between the terms and the start (`node tools/kpi/plans.mjs --only TOF2-KOF3 --gate`, exit 0, row in `docs/KPI_LOG.md`).

## Deviations

- `Sale.choice` is null when `chargedPrice` refuses the line, so that nothing that is not sold is stored.
- `createCheckout` reads a signup without a price once more when a line is in use: a takeover between the
  two reads gave the signup its line in the same transaction.
- A trial without a card that sends no `seen` asks the payment service nothing, as before; the line is
  stored all the same.
- The reading is written as `TOF2-KOF3`: `KOF3` in `autobuild/kpi.json` is a KPI of the offline track, and the first commit of this step had replaced its entry. It is back as it was.

Deploy: nothing to run. No migration, no variable. Migration 4220 must be applied first (it is in this branch).

Not verified: nothing was asked of Stripe itself; the stand-in only. The four shards of `packages/server`, `packages/server-admin` and `apps` are left to the shared run on GitHub.

## Closing block

Verify: not run whole; typecheck, lint, check and frozen exit 0; signup, billing and the KPI's tests green
Browser time added: none
States: no screen changed; the signup page shows the seller, which it already could
Keyboard: no screen in this step
Plan changes needed: none
For the chain session: one line to the parent about the takeover by staff (S03b)
