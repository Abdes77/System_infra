# TOF2S03a: review

Reviewed: `git diff 241477a431 051e1b1b37` (the step's one commit), with `checkout.ts` (`priceObjectOf`), `change.ts` (S01's rule), `stripe.ts`, `tenant-payments/config.ts`, `adapters/stripe-decimals.ts`, `procedures/billing.ts` (`priceView`), migration 4220 and its mapping in `packages/db/src/platform-api.ts`, and the stand-in's paging and idempotency in `tools/stripe-mock/server.mjs`.

## Problems found

### 1. A Stripe price that can be paid in a second currency passed the check (serious: a wrong amount could be charged)

`chargedPrice` compared the price's own currency and amount only. A Stripe price can also carry amounts in other currencies (`currency_options`); Stripe leaves that field out unless it is asked for, so the check could not see it. Checkout can offer a customer such a currency, at an amount no line of ours says, while each currency is meant to be a line of its own.

Changed:
- `packages/server/src/billing/prices.ts`: the price of a line is read with `expand: ['currency_options']`, and `compareWithLine` answers `differs` when the price has an amount in another currency than its own. The price's own currency among the options is no difference, so a right price is not refused whichever way Stripe lists them.
- `tools/stripe-mock/prices.mjs`: `GET /v1/prices/:id` answers `currency_options` only when it is asked for, as Stripe does; without that the test could not prove that the expansion is sent. No line of `server.mjs` changed.
- Tests: `packages/server/test/billing/prices.test.ts` has the case "a second currency beside its own" (refused, one open alert) and "its own currency among the currencies Stripe lists of a price is no difference"; `tools/stripe-mock/test/prices.test.ts` has "the amounts in other currencies of a price come only when they are asked for". With the expansion taken out of `prices.ts`, the first of these fails (`expected 'ok' to be 'differs'`); it was put back.
- `docs/DECISIONS.md`: one line `- TOF2S03a (review): ...` at the end.

Not verified: Stripe itself was not asked. That `currency_options` is expandable on a price and is optional in the answer is read from the installed SDK's types (`stripe/esm/resources/Prices.d.ts`); whether the expanded answer also lists the price's own currency is not known, and the code is right in both cases.

## Checked and found right

- **Who holds a price keeps it.** `priceFor` follows S01's rule of `change.ts` word for word: the plan by our line in the price's own mode, then by the lookup key, then by `tenant_own_plan`, whose failure is thrown. Without a subscription only `tenant_held_price` is asked. No path answers the price of now after a failure: every database error is thrown, and the tests prove it for each of the five functions.
- **A line is never replaced by the lookup key.** `salePrice` asks the lookup key only while `everInUse` is false in this mode; used and stopped is null, also while the key still has an active price.
- **Modes.** Every read of a line names the mode of the key; `storedPrice` and `planOfPrice` compare it again; `readLine` asks nothing of Stripe for a line of the other mode and raises no alert; hosted without a key everything is null before any call.
- **Rounding.** `toStripe` multiplies by a whole number for every currency of `Intl.supportedValuesOf('currency')` (1 or 100; checked with a throwaway test, not kept), so the comparison is exact; a currency Stripe does not have compares as NaN and is refused.
- **Outage and difference.** Only Stripe's `resource_missing` is `missing`; every other error is thrown by `chargedPrice` without an alert and is `not_answered` for `checkLine`.
- **The import cycle** `billing/prices.ts` -> `procedures/billing.ts` -> `billing/index.ts`: each of `billing/prices.ts`, `billing/index.ts`, `procedures/billing.ts`, `billing/checkout.ts` and `src/index.ts` loads as the first module.
- **The stand-in.** `GET /v1/prices` now uses the paging of the other lists (newest first, limit 1 to 100). Every caller in `packages`, `tools` and `e2e` asks by lookup key or with a limit of 1, and the suites pass.
- **Tests** run on the real database functions and the stand-in; none is weakened, and the older tests of the stand-in are unchanged.
- **Copied code:** none; `THIRD_PARTY.md` needs no row. No frozen contract file and no path of the "not allowed" list was changed, by the step or by this review.

## Noted, not changed

- `held` of a plan without lines is false while the price on the subscription still has the plan's lookup key, also when that price was archived and a new customer would get none. This is the brief's own definition; S07 should not read `held: false` as "can still be bought".
- `billingMode` trims the key and `stripeClient` does not. A key of spaces only gives the stand-in's mode locally while the client would call Stripe with it; Stripe refuses such a key, and hosted it is null, so no price crosses a mode.
- `shownPrice` shows a line in a currency Stripe does not list, while `chargedPrice` refuses it with an alert. No such line can be made ready at Stripe.
- `price-lines.ts`: `ready()` makes the product when no price of it exists. After a price creation that a test made fail, a second `ready()` on the same plan is refused (`resource_already_exists`). S06 to S08 should order failures on a plan that already has a price, or read the product first.
- S04 still owes what closes the alert `billing_price_differs` (the builder's note).

## Commands run

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck` | exit 0 |
| `node tools/verify.mjs --only lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0 |
| `pnpm test packages/server/test/billing/ tools/stripe-mock/` | exit 0, 50 files, 1220 tests passed (1217 of the step and 3 new) |

A whole `pnpm verify` was not run: the brief leaves it to the gate ("The reviewer never runs a whole verify"). No server was left running.
