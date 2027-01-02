# TOF3S04 · An offer with a price of its own, on the server

Depends on: TOF3S03 (the same function `signup_set_offer`). In `main`: TOF1 and TOF2. Requirement Q42.303.

**Touches: money and sign-up. An independent review that did not see the work is required.** Permissions and tenant isolation: no.

## Outcome

A version of an offer can name a price of its plan. Whoever comes by the offer is shown, stores and pays that price, today and after a trial of any length. Nobody else ever sees it, and an offer without a price works as before.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test packages/db/test/platform/`, `pnpm test packages/server/test/signup/ packages/server/test/billing/`, `pnpm test packages/server-admin/test/trials/`, typecheck, lint, check. The gate runs the tests of the touched packages.
- The whole `pnpm verify` is not run in this step, neither by you nor by the reviewer; it is due at the next third step.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.303; `docs/design/part-42.md` 3.1 to 3.4, 4.1, 8 (Q42.303)
- `packages/server/src/billing/{prices,sale-price,checkout}.ts`, `procedures/signup.ts` (`start`, `terms`, `verify`, `status`), `procedures/billing.ts` (`takeOffer`, `toPay`)
- the newest bodies of `signup_set_price`, `tenant_held_price`, `offer_get`, the trigger of `trial_offers` (TOF1S06), `tenant_take_offer`
- `packages/server-admin/src/procedures/trials.ts` and `plan-prices.ts` (`take_over_first`, `other_mode`); `packages/server/test/billing/price-lines.ts`; `test/signup/price.test.ts`

## Owns

- `packages/db/migrations/platform/4240_offer_price.sql` (new); `packages/db/src/{contract,platform-api}.ts`, `src/schema/platform.ts`; `packages/db/test/client-role.extras.json`; `packages/db/test/platform/offer-price.test.ts` (new)
- `packages/server/src/billing/{prices,sale-price}.ts`, `procedures/signup.ts`; `packages/api-contract/src/contract/signup.ts`: `withoutOffer`; `packages/server/test/signup/offer-price.test.ts` (new); the isolation inputs and their two tests, rows only
- `packages/server-admin/src/procedures/trials.ts`, `packages/api-contract-admin/src/contract.ts` (`trials.offers.*`: `priceId`, `price`; the figures' answer stays); `packages/server-admin/test/trials/offer-price.test.ts` (new)
- one line at the end of `docs/DECISIONS.md`

## Do not change

- `signup_set_price` and what it takes (the design would widen it; a function of its own keeps the plan's rule "only a line in use" as it is), the three rules of `priceFor`, `billing/{checkout,open-checkout,events,change}.ts`, `procedures/plan-prices.ts`, `seen` and its fields, the client's pages.

## Interfaces

- **`4240`:** `trial_offers.price_id uuid references platform.plan_prices`, null: none. The trigger function of TOF1 is replaced with its body and one more column that never changes. A check by trigger: the line is of the offer's plan.
- **`platform_api.offer_price(offer) -> PlanPrice | null`** (client): the line of a version, also of an older one; null for a draft. What it says of the line is what `plan_price_get` says.
- **`platform_api.signup_set_offer_price(signup, offer, price) -> bool`** (client): as `signup_set_price`, but the line is right because this version names it, in use or not. False, with nothing written: another price is stored, the signup is not `started`, the version is a draft, ended, or of another plan.
- **`tenant_held_price`** replaced: (1) for a company that never had a subscription and took its present offer by `takeOffer`: that version's price, when it has one; (2) as TOF2 has it: the price of its signup, but not when that is the own price of the signup's offer and the company is on another offer by now: then none, and the plan's price in use holds. Only of its present plan and this mode, as before.
- **`saleOf(planKey, offerId?)`**: with an offer that names a price: that line, `chargedPrice` as the check before a sale; else as today. A line of the other mode, archived or different at Stripe: no price, `no_price`, and the alert TOF2 has. Never the plan's price instead.
- **`signup.start`**, in TOF2S06's order: compare with `seen`, write the signup, store the price, then the offer. The offer is lost after its price was stored: `terms_changed`; the signup left behind is never started, no code is sent, no page made, and its place (S03) is given back.
- **A trial refused at `verify`** for an offer that names a price: no payment page from this signup. The answer is the one for an offer that is gone, so the page shows the terms that hold without it, and a new start stores the plan's price. **So that it can:** `trial_offer_resolve` would give the same offer again and the same refusal would follow without end. `signup.terms` and `signup.start` take `withoutOffer?: true`: no offer is looked up, no code is read, only a public plan is sold, at its price in use. It takes something away from the caller and opens nothing. The old signup keeps no address from being chosen again; see how `resume` treats it.
- **`trials.offers.save`** takes `priceId?: string | null`; left out it keeps what is stored. Another price is other content: a new version. The refusals of Q42.303, asked of the database and of Stripe **before** the transaction, the version compared inside it. The answer has `price: { id, amountMinor, currency, interval, tax, inUse } | null`. The staff's log has the price before and after.
- `plans.priceStop` and `priceUse` do not touch an offer: the offer keeps its line.

## Done when

- a table of cases in `offer-price.test.ts` (server): with and without a card, campaign, plan and prospect offer, the line in use, never in use, stopped since: `terms` shows, `seen` compares, the signup stores and the stand-in charges the same amount
- 14 days later, after the plan's price changed twice and the offer got a new version with another price: the company still pays the first one, and `billing.status` says so beside the button
- without `price_id` every answer and every request to the stand-in is the one before this step: the tests of TOF1 and TOF2 pass unchanged
- the offer is lost between price and offer; the trial is refused at `verify`: no page at the offer's price; a page of two people at the last place: only the one with the place has the price
- refused at `verify` (an address that had its trial; a network address with three): `terms` and `start` with `withoutOffer` lead to a page at the plan's price; with it a plan that is not public is unknown
- a company from an offer with a price goes on with another offer of the same plan without one: it is shown and pays the plan's price in use; one whose signup had the plan's price keeps that
- a payment for the plan's price on a signup with the offer's price, and the other way round: not taken for it (`billing_unmatched_open`)
- `offer-price.test.ts` (db): the trigger, another plan's line, the two client functions as `erp_client`, their refusals; `save`: each refusal, the new version, `stale`, the log
- `takeOffer` onto an offer with a price: the company is shown and pays it
- `docs/DECISIONS.md` has `- TOF3S04: ...`; the report `autobuild/reports/TOF3S04.md` holds `Red first:`, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

This is money. You did not see the work. Is there any way to the offer's price without the offer, or to the offer at another price than it was shown: by the order of calls, a lost place, a second signup, an old client that sends no `seen`, a page left open? Is a price of one mode ever used in the other? Does an answer to a visitor name a price of a draft? What does a server of the release before do with a version that has a price? Repair with a test.

## Out of scope

- The form and the browser (S05), a price for one company (S06), a price by a test (TAB5), making prices.
