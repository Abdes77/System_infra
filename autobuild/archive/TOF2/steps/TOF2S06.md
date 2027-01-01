# TOF2S06 · The signup keeps the price it was shown

**Waits for `main`:** the first part of TUI26 (migrations 5990 to 5995 and the customer's billing page) **and** TOF1S01 (`signup.terms`, `seen`, `billing/sale-price.ts`). The chain session merges `main` first. If `packages/server/src/billing/sale-price.ts` is not there, write `STATUS: BLOCKED` and stop. Those tracks move lines, so this brief names functions.

S02 to S05 are built on this branch. **This brief is checked again against the merged code before the plan starts.**

Depends on: TOF2S03a. Requirement Q42.206, KPI KOF3; O4 of `docs/design/part-43.md` 10.2.

## Outcome

A signup stores the price it was shown and is charged that one: at once, after coming back to the payment page, or two weeks later at the end of a trial without a card, whatever staff did to the plan's price in between.

## How this step is worked

- The permission check's no is the end of that action. Report it and use no other way to the same change. Source: Edit and Write.
- Anyone reads this repository: no secret, no address, no way past a limit.
- The stand-in only, in tests and in the KPI. Nothing is bought, no key is asked for.
- Long commands detached, output in `.tmp/`. Your runs: `pnpm test packages/server/test/signup/ packages/server/test/billing/`, the KPI, typecheck, lint, check. The reviewer never runs a whole verify. People are "they".
- A second plan builds S02 to S05, a third one S06 to S10; the pull request holds them as a whole. Until S07 nobody puts a second price in use.

## Read

- `autobuild/SPEC.md` (Q42.206, KPI); `docs/design/part-42.md` 4.1, 7; closing blocks of S02, S03a and of `TOF1S01` (under `autobuild/reports` or `autobuild/archive`)
- `packages/server/src/procedures/signup.ts` (`terms`, `start`, `verify`, `status`, `storeOffer`, `checkoutOf`)
- `packages/server/src/billing/{sale-price,checkout,open-checkout,prices,sale}.ts`
- `packages/server/test/signup/{sale,signup,trial,trial-cardless}.test.ts`, `packages/server/test/billing/{checkout-tenant,checkout-once,signup-checkout-once}.test.ts`, `test/billing/price-lines.ts`
- `tools/kpi/billing.mjs` and `tools/kpi/lib.mjs` (own database, `writeReading`, `logRow`); `tools/kpi/plans.mjs` if TOF1 made it

## Owns

- `packages/server/src/procedures/signup.ts`, `packages/server/src/billing/{sale-price,checkout}.ts`
- only if TOF1 has not built `tax` in `seen`: `packages/api-contract/src/contract/signup.ts`, `apps/client/src/views/signup/**` where `seen` is sent, and their tests
- `packages/server/test/signup/price.test.ts`, `packages/server/test/billing/checkout-price.test.ts` (new); one case in `checkout-once.test.ts` or `signup-checkout-once.test.ts`
- `tools/kpi/plans.mjs` (made here, or KOF3 added to it), `tools/kpi/test/plans.test.ts`; `docs/KPI_LOG.md` and `autobuild/kpi.json` by the command; one line at the end of `docs/DECISIONS.md`

## Do not change

- `events.ts`, `change.ts`, `plugin.ts` (S07), `procedures/{billing,shell}.ts` (S08), other contracts and pages, migrations, other KPI files. `open-checkout.ts` needs no change: its terms hold the price id, so an open session with another price is replaced already; a test shows it.

## Interfaces

- **One read.** An internal function of `sale-price.ts` gives both together, and `salePriceOf` keeps its form and wraps it:

```ts
export function saleOf(planKey: string, deps?: BillingDeps): Promise<{ choice: PriceChoice | null; price: SalePrice | null }>;
```

  It asks `salePrice`, then `chargedPrice` as a check before a sale. `signup.start` calls it once and uses that one result for `no_price`, for the comparison and for what is stored. A second read in between could compare one price and store another. `tax` is the line's; `unspecified` remains only for a plan still sold by lookup key. The seller comes from the line. `seen` is compared as TOF1S01 made it, and only compared; so is its optional `tax`: a tax that is added now and was included on the page is another price.
- **The payment service does not answer, and the offer needs no card:** for a line `terms` and `start` take the price from `shownPrice`, which needs no request: shown, compared and stored as always. `priceUnknown` remains for a plan sold by lookup key only. With a card the error stays.
- **`signup.start`:** directly after `signup_create` and the region, before `funnel_track` and `storeOffer`, `signup_set_price` stores the line that was compared, for every signup whose plan has one: also for a trial without a card.
- **The choice was the lookup price:** then `salePrice` is asked once more after the signup is written. If a line is in use by now (staff took the price over at that moment), it is stored when amount, currency, interval and tax are the ones compared, else `terms_changed`. Still none: nothing is stored, as for a plan without a price. A later takeover gives such a signup its line (`plan_price_hold_started`).
- `signup_set_price` answers false when the price went out of use at that moment. Then the answer is `terms_changed`: no funnel event, no code mailed, no payment page made, no offer used up, and the signup left behind can never be started. Never the new price in silence. A client that sends no `seen` was shown nothing: its start takes the price of now, and tries once more.
- **`createCheckout`:** a signup with a stored price: `storedPrice`, then `chargedPrice`. Without one (from before this step, or sold by lookup key): `salePrice`, as today. A stored price of the other mode, archived or different at Stripe: `no_price`. Who has paid already still hears of the payment first.
- **`createTenantCheckout`:** `priceFor({ tenantId, planKey, subscribed: null })`, then `chargedPrice`. For the company's own plan that is the price of its signup while it never had a subscription; another plan costs its price in use.
- The metadata of the sessions keep their fields.
- **KOF3:** `node tools/kpi/plans.mjs --only KOF3 --gate`: a database of its own, 200 signups by `signup.terms` and `signup.start` with `seen`, some with a trial without a card that pays later, while the price changes 20 times. For 20 of the 200 the script itself makes the change between terms and start: they must get `terms_changed`, read the new terms and start again. All 200 are counted, each against the terms it saw last. Target 200 of 200. Fewer than 20 `terms_changed`, or fewer than 5 different prices met, is no reading (exit 1). It cleans up after itself.

## Done when

- `price.test.ts`: with card, without card, by an offer; the price changes after the terms, between start and code, and while the payment page is open: each time the amount charged is the one shown (Q42.206)
- a trial without a card pays 14 days later by `billing.checkout` at the stored amount although the price changed twice (a title names O4)
- through a hook between comparison and storing: a price change gives `terms_changed`, with no funnel event, mail, payment page or use of the offer (counted); a takeover at the same terms is stored, at others gives `terms_changed`; the price is read once
- a trial begun before the takeover pays its amount after two later price changes; the service away: a line is shown and stored without a card, `priceUnknown` only by lookup key; another `tax` in `seen` gives `terms_changed`
- `checkout-price.test.ts`: another plan at its price of now; a stored price of the other mode, archived, or different at the stand-in is not sold; a company that had a subscription buys at the price of now
- a plan without a line behaves as before: present tests pass unchanged, or each changed one is named with the reason; an open payment page with another price is replaced, and never two can be paid
- `node tools/kpi/plans.mjs --only KOF3 --gate` exits 0 and its reading is in `docs/KPI_LOG.md`
- `docs/DECISIONS.md` has a line `- TOF2S06: ...`; the report `autobuild/reports/TOF2S06.md` holds `KOF3: `, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

This is money. You did not see the work. Look for any order of events in which the amount on the payment page is not the one the person read last. Can a signup be left without its stored price and then be sold at another one? Can anybody choose a price by what they send? Does an amount sent by the client reach anything but a comparison? Is `terms_changed` free of effects? Does the KPI measure what was shown, or only what was stored? Repair with a test.

## Out of scope

- What an event does with the payment (S07), what `/billing` answers and shows (S08, S09), a price of an offer (TOF3).
