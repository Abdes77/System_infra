# Spec of track TOF2: prices as lines of our own, and who keeps which

Part 42, plans, prices and offers (`docs/REQUIREMENTS.md` sections 9, 17; board orders 974, 1264, 1270; the owner's answers C10 and C15). Design: `docs/design/part-42.md`; **read sections 1, 3.1 to 3.3, 3.6, 5, 6 and 7 of it**, and `docs/design/part-43.md` 10.2 (O1 to O8, which this track must meet).

Step ids `TOF2S01` and so on. Migrations: platform `4220` to `4239`. Branch `claude/final-build-tof2`.
Needs: nothing for S01 to S05; **S06 to S10 need the first part of TUI26 in `main`** (migrations 5990 to 5995 and the customer's billing page; not its staff page or its deletion), S06 also TOF1S01. **S01 is built (its own pull request) and is needed to go live; S02 to S10 are needed before a price is changed for the first time.** Until they are in `main` nobody changes a price or moves a lookup key at Stripe (S01 writes that into `docs/HUMAN_TODO.md` 5.3). **Nobody may put a second price in use before S07 is in `main`**: S02 to S10 are merged as a whole, or S04 waits for S07. Corrections of the independent review (`docs/design/part-42-review.md`) are in this text.

## Where the track starts

- A plan's price today is the active Stripe price whose `lookup_key` is the plan's key: `priceObjectOf(stripe, planKey, { fresh })` in `packages/server/src/billing/checkout.ts` (kept five minutes). No amount is stored. `platform.plans.stripe_price_id` is unused.
- `createCheckout` (a signup) and `createTenantCheckout` (a company without a subscription) take the price of now. A company's session carries `planKey` and `priceId`. `checkoutParams` asks Stripe for `automatic_tax`: the tax of a sale is Stripe's, by the price's `tax_behavior`.
- `billing.status` and `billing.checkout` name the feature `core`; `billing.plans`, `preview` and `change` name `billing.self_service`, which the seed puts in no plan.
- `checkPlanChange` (`billing/change.ts`) takes the price of now **also when the plan stays the same**: a company that adds a user is moved to the new price. S01 ends that. `applyPlanChange`, its token and its order of steps stay as they are.
- `keepSubscription` (`billing/events.ts`) lets the plan follow `price.lookup_key ?? boughtPlan`; `isPriceOf` and `strangePurchase` compare by lookup key, else by product; `pluginPlans` (`billing/plugin.ts`) lists plans by lookup key.
- `judgeSale` (`billing/sale.ts`) is the one rule of what is sold. A company on a plan that is not public can already change its seats (`tenant_own_plan`, 5988).
- `billing.plans` shows the price of now also for the company's own plan. `priceView` gives minor units.
- Staff: `packages/server-admin/src/procedures/plans.ts` (`list`, `get`, `save` with `expectedVersion`, `setFeature`, `setLimit`); `/plans/$planKey` in `apps/admin/src/routes/plans/{page,plan-form,plan-limits,queries}`.
- The stand-in `tools/stripe-mock/server.mjs` answers `GET /v1/prices` (by lookup key) and `GET /v1/prices/:id`; it makes no price and no product.

## Rules that hold for every step

- **The price shown is the price charged. The amount of a line never changes. Who holds a price keeps it.**
- No procedure of the client takes an amount to charge or a price id. An amount the client sends is only compared.
- The seller is a value of the price line (`platform.sellers`, one row now), never a constant in code or in a text.
- Every read of a price names the mode. Lines of the other mode do not exist for the reader.
- **Nothing calls Stripe, in test or live mode, and nothing is bought.** The stand-in only. No key in a file; `docs/HUMAN_TODO.md` 5.3 item 2 gets the new steps.
- No lookup key is moved, removed or set. No Stripe price is archived.
- Platform tables only through `platform_api.*` for the client: `security definer`, fixed `search_path`, revoked from public, granted by name, with rows in the isolation inputs, `client-role.extras.json`, `packages/db/src/{platform-api,contract}.ts`.
- `42xx` runs before `59xx` on a new database: use no table of 59xx, replace no function.
- Money in the minor units of `@erp/money`; Stripe's own units only through `adapters/stripe-decimals.ts`. Times in UTC. Ids from `newId()`.
- A missing key or an unreachable Stripe stops no app from starting; the price then reads "not available".
- Gates: `autobuild/COORDINATION.md` section 7. Fix the code, never weaken a test.

## Requirements

- **Q42.207 (S01, built) Seats keep the price.** In `checkPlanChange`, when `planKey` is the company's own plan (`tenant_own_plan`), the price is `current.item.price`, whatever is in use, active or not, with or without a lookup key; preview and change follow. **Never decided by the lookup key of the item's price**: a price made as a line has none, and its company must not get the price of now with its next user. A test: a subscription on a price without lookup key adds a user and keeps it. Another plan: its price in use. A change of plan and seats together is a change of plan. The refusals for another currency and `metered_interval` stay.
- **Q42.201 to 203 (S02) `4220_plan_prices.sql`**: tables, trigger, indexes, columns and functions of design 3.1. `plan_price_use` runs in the transaction it is given, locks the plan's row, and is undone with it. `plans.sale_currency` is that of a line in use: `plan_price_use` and `plan_price_stop` set it by one rule (design 3.1). `plan_price_hold_started`, for staff only, gives a line to the signups and trials of its plan that have none and never subscribed.
- **Q42.204, 205 (S03) `makePrice(db, stripe, { id, planKey, currency, amountMinor, interval, tax })`** in `packages/server-admin/src/prices/`: line, product (of the plan's newest line, else `erp_plan_<key>`), Stripe price with the idempotency key `price:<id>` and metadata `planPriceId`, comparison, `plan_price_ready`. Before it chooses a product, it looks for a price with this `planPriceId` on `erp_plan_<key>` and on the product of every line of the plan in this mode. Tests stop it after each part, run it again, and run it twice at once. `adoptPrice(planKey, seen)` takes the price of the lookup key as the first line; refused when what staff saw differs, when a line of the plan was ever in use in this mode (a draft is no hindrance), and when the price's `tax_behavior` is unspecified (`tax_unspecified`: staff set it at Stripe first). In its own transaction it calls `plan_price_hold_started`, so that a trial begun before keeps the price it was shown. `makePrice` sends the line's `tax` as `tax_behavior`.
- **Q42.210, 211 (S03) `packages/server/src/billing/prices.ts`**: `billingMode()`, `priceFor(tenant, plan)` with the three rules of design 3.2, `salePrice(planKey)`, and the check of the Stripe price before a sale (archived, amount, currency, interval, tax: refuse `no_price`, alert `billing_price_differs`). While no line of the plan was ever in use in this mode: as today, by lookup key, drafts or not. Once one was in use, lines alone decide, and none in use is `no_price`. `planOfPrice` says which plan a price is of: our line, else its lookup key.
- **S04 Staff procedures** (`admin.core`): `plans.prices` (`tenants.read`: lines with the number of companies on each, the mode, the check), `plans.priceMake`, `plans.priceAdopt`, `plans.priceUse`, `plans.priceStop` (`plans.write`, with `expectedVersion` of the plan; `stale` otherwise). `priceUse` answers `take_over_first` while no line was ever in use in this mode and the plan has an active price by lookup key. `priceMake` never puts in use: a price is shown to staff first. Audit on `plan:<key>`: `plan.price.make`, `.adopt`, `.use`, `.stop`, with before and after.
- **Q42.212 (S05) Section "Prices"** on `/plans/$planKey` (`apps/admin/src/routes/plans/prices.tsx`) from `TableBox`, `Table`, `Badge`, `FormDrawer`, `Field`, `ChoiceRow`, `ConfirmDialog`. The question before "Use" says the old amount, the new one, and "N companies keep their price". A mode that is not the present one is shown under its own heading, read only. A price that was not finished has "Finish".
- **Q42.206 (S06) The signup's price.** `signup.start` reads the price once, and uses that one result for `no_price`, for the comparison with `seen` and for storing. It stores it (`signup_set_price`) directly after the signup and its region, before the offer, the code or the Checkout. When the price came by lookup key, it asks once more after the signup is written: a line in use by then is stored if its terms are equal, else `terms_changed`. `seen` gets an optional `tax`, compared like the amount (TOF1, else S06); `createCheckout` reads the signup's price, and a signup of before this step the price of now. `salePriceOf` of TOF1 asks `salePrice`. `createTenantCheckout` asks `priceFor`. The open session is replaced when its price is another one. A plan without a price (an offer without an end) stores none. `signup.terms` answers the line's `tax`; `unspecified` remains only for a plan still sold by lookup key.
- **Q42.208, 209 (S07) Events.** The plan of a subscription: `plan_price_by_stripe` (a line of the event's mode only), else the lookup key, else as today. `runsOn` of `checkPlanChange` (`billing/change.ts`) is found the same way. A signup's purchase is right when its price is the stored one; without a stored one, when its price is on a line of the signup's plan; only a price without a line as today. After a save `tenant_price_note` keeps the copy. Each case with the event twice and with an older one last.
- **Q42.207 (S08) What the company sees.** `billing.plans` gives for the own plan the price held, and `billing.checkout` sells it; `otherCurrency` stays. An additive field `held: true` marks a price that is not the one in use. **`billing.status` (`core`) carries for a company without a current subscription the price it would pay** (`priceFor`: amount, currency, interval, tax, seller, total for its seats), so the amount stands beside the button also where `billing.self_service` is off.
- **S09** `/billing` shows it with one line of text, and the amount beside "Pay" for a company without a subscription, with the same line about tax as the signup; `e2e/plan-prices.spec.ts`: a company pays, staff make and use a new price, the company adds a user at the old one, a new signup sees and pays the new one.
- **Q42.213** Each of O1 to O8 has a test with its number in the name.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KOF3: 200 signups while the price changes 20 times: Checkouts with the amount that was shown | 200 of 200 | `node tools/kpi/plans.mjs --only KOF3 --gate` |

`tools/kpi/plans.mjs` is made by whichever of TOF1 and TOF2 comes first.

## What changes for people using the app

A company that adds a user after a price change keeps its price. Nothing else, until staff make a second price.

## Frozen clauses changed

The list of `platform_api` functions grows (`docs/DECISIONS.md`, independent review).

## Browser time

At most 40 seconds: `e2e/plan-prices.spec.ts` 30 s, `e2e/admin/plan-prices.spec.ts` 10 s.

## Owns, and shared files

Owns `billing/prices.ts`, `server-admin/src/prices/**`, `apps/admin/src/routes/plans/prices.tsx`, `tools/stripe-mock/prices.mjs`. Shared: `tools/stripe-mock/server.mjs` (one line; TUI26 changes the file), `procedures/signup.ts` and `sale-price.ts` (after TOF1S01), `procedures/plans.ts` (adds only), `procedures/billing.ts` and `views/billing/**` (before TOF1S09).

## Out of scope

An offer with its own price, moving one company to another price (TOF3); `priceForSale`, `signup.quote`, limits on prices (TAB5); the second seller's Stripe account and the rule by country (design section 10); several currencies on the signup page. S10 writes into `docs/HUMAN_TODO.md` 5.3 that Stripe's customer portal offers no change of price or plan: those go through the app.

## Step outline

Files, needs, tests and what runs at the same time: design section 9. Every review is done by an agent that did not see the work.

| Step | Kind | Build | Review | Covers |
| --- | --- | --- | --- | --- |
| TOF2S01 A change of seats keeps the price (built) | build | Opus, high | Fable, high | 207 |
| TOF2S02 `4220`, functions, contracts | build | Opus, high | Opus, high | 201 202 203 |
| TOF2S03 Mode, which price holds, making and taking over | build | Opus, high | Fable, high | 204 205 210 211 |
| TOF2S04 Procedures for staff | build | Opus, high | Opus, high | 212 |
| TOF2S05 Section "Prices" | ui | Sonnet, medium | Opus, high | 212 |
| TOF2S06 The signup's price and Checkout (after TUI26's first part) | build | Opus, high | Fable, high | 206 |
| TOF2S07 Events, `runsOn` (after TUI26's first part) | build | Opus, high | Fable, high | 208 209 |
| TOF2S08 The held price for the company (after TUI26's first part) | build | Opus, high | Opus, high | 207 |
| TOF2S09 `/billing`, the whole way in a browser (after TUI26's first part) | ui | Sonnet, medium | Opus, high | 207 |
| TOF2S10 Acceptance, documents, KPIs | accept | Sonnet, medium | Fable, high | 213, all |
