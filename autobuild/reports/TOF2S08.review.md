# TOF2S08: review

Reviewed: `git show 45faf8f273` (the step's one commit), with `billing/{prices,sale-price,sale,checkout,open-checkout,change,store,stripe}.ts`, `shell/{locks,rights,plans}.ts`, `tenant_held_price` (migration 4220) and `tenant_own_plan` (5988), the assistant's rules of `billing`, and the pages that read these answers (`apps/client/src/views/billing`, `views/module.tsx`).

## Problems found

### 1. A plan with a price was called a plan without one while Stripe did not answer (should; repaired)

`billing.plans` answered `price: null` for every plan whose price is still found by its lookup key when Stripe did not answer. Before the step the whole answer failed then. The page that customers have today reads `price: null` as "This plan has no price and cannot be chosen. Write to us if you want it." It showed neither "The plans could not be loaded" with "Try again" nor the button "Add payment", which it offers when the plans cannot be loaded. So a short failure of Stripe was hidden, and the customer was told something untrue. The builder's report names this as a deviation.

Changed:
- `packages/server/src/procedures/billing.ts`, `priceToShow`: an error of Stripe is thrown again. `billing.plans` fails as before the step. `billing.status` and `shell.module` catch and log it themselves, as they did: they answer without the amount. Only the price on the company's own subscription is left empty when it cannot be read, as the brief asks; the other plans are then still listed.
- `packages/api-contract/src/contract/billing.ts`: the description of `price` says so.
- `packages/server/test/billing/held-price.test.ts`: the builder's case "Stripe does not answer" expected the empty price of such a plan. It is now two cases: Stripe does not say what the company pays (everything it checked of the own plan and of a plan with a line is kept), and Stripe does not say the price of a plan sold by its lookup key (the answer fails; a moment later the price is there).
- `docs/DECISIONS.md`: one line `- TOF2S08 (review): ...` at the end.

### 2. Nothing proved that a paying company sees its own price on the page of a locked module (should; repaired)

The cases in `module.test.ts` knew only companies that never paid. With the rule taken out that reads the subscription, all of them stayed green, while a paying company would have been shown the price of now as "You pay now". The builder's report says that the silent Stripe is covered there for `shell.module`; for a held price it was not. The code itself was right.

New case in `packages/server/test/shell/module.test.ts`: "a company that pays: the price on its subscription; none, never the one of now, while Stripe does not say it".

### 3. Two rules of the price had no test (note; repaired)

Both were right in the code. New cases in `held-price.test.ts`:
- "a plan that was given up is not listed for a subscription at the price of another one": `billing.plans` finds the plan of a price without a lookup key as the preview does (`planOfPrice`). With the older reading by lookup key, the page offered a plan that the preview refuses.
- "a company whose subscription ended holds no price: it is told, and pays, the one of now".

### 4. The contract described `current` of `shell.module` as before the step (note; repaired)

`packages/api-contract/src/contract/shell.ts`: the comment now says that it is the price the company holds, and that only who may buy is told. No field changed.

## Checked and found right

- **One rule for the price.** `billing.plans`, `billing.status` and `shell.module` ask `priceFor`, which the payment page, the preview and the change ask too. `toPay` judges plan and seats with the same `judgeSale` and `openedAsOwn` as `billing.checkout`.
- **Every state.** On a trial: the price of the signup. Paid and past due: the price on the subscription; no `toPay`. Ended or unpaid: the price of now. Retired or private plan: shown only to the company that runs on it, and no `toPay` for a retired one.
- **Who reads an amount.** `toPay` goes to the billing user alone, signed in by themselves: not to a member, not to a support session. They could already see the same amount on the payment page. `shell.module` tells fewer people than before. Nobody else reads an amount they could not read before.
- **`billing.status` and Stripe.** A company with a subscription, a member and a plan with price lines cause no request. For a plan sold by its lookup key the answer waits one second at most. Any failure is logged and the rest of the answer is complete. A request that ends after that second disturbs nothing.
- **Prices by lookup key.** In `packages/server/src`, `priceObjectOf` is called by `billing/prices.ts` alone (and by `priceOf` beside it, which nothing in the server calls). `events.ts` compares by lookup key and shows nothing.
- **Older pages.** The new fields are optional and ignored. `current: null` and `price: null` were possible before, and the pages handle both.
- **Existing tests.** The changed comparisons only have the new field `tax`. The trial case of `module.test.ts` now names a billing user, because nobody else is told `current`; the opposite is proved by a new case. None is weakened.
- **Copied code:** none.

## Rules taken out, one at a time

Each was put back; the difference before and after was compared and is empty. Every one of these makes at least one test fail: the own plan whose price cannot be read; the price on the subscription; the mark `held`; `toPay` for a support session, for a member and beside a subscription; the refusal of `judgeSale`; the plan's smallest number of users; the wait of one second; the total; the plan found by our line; the mark of another currency; the caught failure of `toPay`; in `shell.module` the billing user alone, the held price, and the price on the subscription. The last one and the plan found by our line fail only in cases added by this review.

## For S09

- "Add payment" begins with the number of users there are. `toPay.seats` is at least the plan's smallest number. Where that is higher, the page has to send `toPay.seats`, or the amount stands beside a button that is refused.
- The own plan of a paying company has `price: null` when Stripe did not say it, and also when its price cannot be expressed (each three months, say). "This plan has no price" is the wrong sentence for both.

A few points about amounts that lie outside the files of this review were given to the chain session directly.

## Commands run

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| `pnpm test` with 11 files of `packages/server/test/billing/` (held-price, self-service, own-plan, change-preview, procedures, checkout-tenant, prices, plan-names, two-items, subscription-end, seats-keep-price), `packages/server/test/shell/` and `packages/api-contract/` | exit 0, 33 files, 602 tests passed |
| `pnpm test` with `states` and `matrix` of `packages/server/test/billing-stage/` | exit 0, 121 tests passed |

Not run: a whole `pnpm verify`, the other files of `test/billing/`, and the browser suites. Nothing was asked of Stripe itself. No server was left running.
