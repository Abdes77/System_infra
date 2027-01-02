STATUS: DONE

# TOF2S03a: which price holds, in which mode, and the check before a sale

`packages/server/src/billing/prices.ts` answers which price a plan, a signup or a company is shown and charged, and compares the Stripe price with our line before a sale. Nothing in the product asks it yet.

## Done when

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node tools/checks/frozen.mjs` | exit 0 |
| the plan's `test -s` and `grep` checks, but for the one that reads this report | exit 0 |
| `pnpm test packages/server/test/billing/ tools/stripe-mock/` | exit 0, 50 files, 1217 passed |
| `pnpm test` of `packages/server/test/{shell,procedures,signup,auth,isolation}/` and `packages/server-admin/` | exit 0, 511 files passed and 3 skipped, 11301 tests passed and 4 skipped |

The last row is more than the brief asks: `billing/prices.ts` imports `priceView` from `procedures/billing.ts`, which imports `billing/index.ts`, so I ran the suites that load them in another order. I also loaded nine of these modules one by one as the first module; each loads.

The cases are in `packages/server/test/billing/prices.test.ts`, on the real database functions and the stand-in.

- **`priceFor`, `storedPrice`, `planOfPrice`.** Every rule is tested, with two lines of different amounts where the rule picks a line. The names of the database functions asked are compared. With `tenant_own_plan` failing, rule 1 by line, rule 1 by key and rule 2 answer; when it is needed, its error is thrown. Failures of `plan_price_by_stripe`, `tenant_held_price`, `plan_prices_in_use` and `plan_price_get` are thrown too.
- **O3.** `O3: a line that exists and is not in use is neither shown nor sold`.
- **Mode (Q42.210).** With a made-up live key the test lines do not exist, and the other way round; the stand-in got no request. Hosted without a key all is null, no database function is asked and nothing throws.
- **`salePrice` (Q42.211).** Only drafts: the same price object as `priceObjectOf`. Used and stopped: null, although the lookup key still has an active price. In use: the line, also when the sale currency has none in use in this mode.
- **`chargedPrice`.** Refused: archived, amount (by one unit, and none), currency, interval, interval count, tax (another, and not set), mode, missing, and a price by use, paid once or divided by users. Two attempts leave one open alert per line. An error 500 and a closed server throw and raise no alert.
- **Currencies.** HUF (none with us, two digits at Stripe), JPY (none) and KWD (three) are compared and shown rightly; one Stripe unit more is a difference.
- **Stand-in.** `tools/stripe-mock/test/prices.test.ts` covers the new routes and the failures a test can order. The older tests are unchanged and pass.
- **`docs/DECISIONS.md`** has the line `- TOF2S03a: ...`.

Deviations:
- `compareWithLine(line, price)` is exported beyond the interface. S03b must compare Stripe's first answer before the line has a Stripe id, and may not change this package. For the same reason `toStripe`, `fromStripe` and `StripeCurrencyError` are now exported from `@erp/server`.
- `checkLine` raises no alert; only `chargedPrice` does. The brief left this open.
- A line of the other mode is `not_answered` and is not charged, without a request. The key would be answered "no such price", and staff would get a false alert.
- `chargedPrice` also refuses a metered price and one with `transform_quantity`, because both charge another amount per user.
- What is on a subscription is shown from Stripe's price, as it is charged; only the seller comes from our line.
- `GET /v1/prices` of the stand-in now lists newest first and refuses a limit outside 1 to 100, because it uses the paging of its other lists. Three comment lines of `server.mjs` changed with the routes.

Existing code: no package was searched for. The Stripe SDK, `stripe-decimals.ts`, `priceView`, `localEnvironment` and the stand-in's own paging and idempotency are reused.

Refused commands: none.

Skipped: none.

Deploy: nothing to run. No migration, variable or online step; nothing calls the new file yet.

Not verified: Stripe itself was not asked. That covers the error code `resource_missing` for a price that is gone, and what Stripe answers to a list of prices by a product that does not exist. The four shards of `packages/server/` as a whole and `pnpm test apps/` were not run; they are left to the gate.

Plan changes needed:
- S03b: before the product `erp_plan_<key>` exists, the stand-in answers a list of its prices with 404 `resource_missing`. The search of step 2 must take that as "none", and an empty list as well.
- S03b: for the comparison use `compareWithLine` on the answer of `prices.create`. `checkLine` reads the price afresh, so it would miss an answer that differs from what was stored.
- S04: nothing closes the alert `billing_price_differs` when the price is right again. The open note of TOF2S02a about its text and who closes it still stands.

## Closing block

Verify: not run whole; typecheck, lint, check and frozen exit 0; billing, stand-in, five more server folders and all of server-admin green; the four server shards and apps are left to the gate
Browser time added: none
States: no screen in this step
Keyboard: no screen in this step
Deviations: one export more than the interface and three re-exports; two more kinds of price are refused; the stand-in's price list is newest first
Plan changes needed: two notes for S03b, one for S04
For the chain session: the independent review is still owed
