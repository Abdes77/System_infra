# TOF2S09: review

Reviewed: `git diff ce4bf2e216 a0fe5f3ac4`, with `procedures/billing.ts`, `billing/sale-price.ts`, the contract of `billing.status` and `billing.plans`, `tools/stripe-mock/server.mjs` and the whole of `billing-page.tsx` and `change-plan.tsx`.

## Problems found

### 1. The charge at the stand-in was not proved (should; repaired)

`e2e/plan-prices.spec.ts` asked only that the invoices of the subscription contain the amount that was due for the added user. Seconds after the first payment that amount rounds to the amount of the first payment (€11.30 for one user), so the first invoice alone satisfied it: the line stayed green with no charge for the change, or a wrong one. The subscription's price and number of users were proved, the charge was not.

Changed: the test reads every invoice. After the first payment there is one, at the old price; after the change there are two, the first and the amount that was confirmed. The new customer's one invoice is now read too, at the new price.

### 2. A plan without a price was called one whose price cannot be shown "at the moment" (should; repaired)

The card of the own plan said so for every company. The server leaves out the price of the own plan for a passing reason only when there is a subscription to read it from (`payingOf`, `priceToShow`, and the contract's comment on `price`); otherwise a failure makes the whole answer fail. So a company without a subscription, on a plan that has no price, was told to wait, and no longer whom to write to.

Changed: `plan-cards.tsx` says it only with a subscription; without one the old sentence ("This plan has no price and cannot be chosen. Write to us if you want it.") is back. New case in `billing-price.test.tsx`; one line in `docs/DECISIONS.md`, because the builder's line there said otherwise.

## Looked at and left

- The changed present test (`billing-change.test.tsx`, no arithmetic on an amount): it allows `unitAmount * seats` once, in one file, and refuses the rest as before. The brief asks for that total. Right as it is.
- The amount stands only beside a button that pays: `toPay` comes without a subscription only, and the page draws it only where paying is offered. Not while a payment is awaited, not for another plan, not for a member.
- `plans.data` is not asked again on a timer and `billing.status` is, so right after a change of price the card of a company that never held one can show the old amount beside the new one of `toPay` until the page is loaded again. The payment page decides; rare, not changed.
- Where a number of users above the plan's largest is typed, a total is shown and the server refuses the payment in words, as before.
- No pause of a fixed length in the browser test; its plan, offer, workspaces and amounts are its own, and the plan is retired in `finally`.
- No frozen contract file changed, no path the builder was not allowed to change, nothing copied from elsewhere.

## Run after the changes

- `pnpm vitest run apps/client/test/billing`: 7 files, 330 tests passed.
- `pnpm test:e2e e2e/plan-prices.spec.ts` alone: passed, 21.4 s. Then with `plan-and-settings` and `nonpayment`: 5 passed, `plan-prices` 12.0 s.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`; `node tools/checks/frozen.mjs`; `node tools/checks/e2e-gate.mjs`: exit 0.

Not run: the whole `pnpm verify` (the brief says the reviewer never does), the rest of `pnpm test apps/`, and the builder's two trial faults in the server, which were read in the report and not repeated.
