STATUS: DONE

# TOF3S08 · The price of one company: staff's page and a line on /billing

## What was added

- Staff, a customer's billing tab, section "Price" (`apps/admin/src/views/tenants/price.tsx`): the price per user, where it comes from, a price at Stripe that is not on our list, the open price (amount, from when, told or not, by whom and why), "Earlier prices". "Give another price": the plan's finished prices and a reason in a drawer, then a question with both amounts, the users, from when, and that the company is told by mail. "Take back" while one is open. Nothing is sent before "yes". After `stale` the reason stays and the price is read anew. The button shows with `billing.override` and `plans.write`, both; not for a closed workspace, without a payment key, or while Stripe does not say what is paid.
- `billing.status` has the optional `nextPrice { unitAmount, currency, interval, tax, from, atPurchase? }`, for the billing user only.
- `/billing`: one line under the plan and its users.
- Migration `4249_next_price.sql`: `platform_api.tenant_price_next(tenant, livemode)`. A reader was needed: the functions of 4245 and 4246 either take the id of the row, which a billing page does not have, or are for staff.

## The sentences a company reads

- "From the first billing period that begins on or after {day} (UTC) you pay {amount} per user and month."
- "From your next bill you pay {amount} per user and month."
- "When you buy your plan, you pay {amount} per user and month."

Each also "per user and year", followed by "Tax comes on top." or "Tax is included.", and by nothing when the tax is not known.

The brief's "From <day> you pay" is not true of the mail: the period that runs on that day is not charged again. The line therefore says what the mail says. The day is the UTC day of the mail, named as UTC, so that it is the same day for a reader in any time zone.

No line: before the mail; once the price is applied, or is on the subscription already (also right after a purchase at that price, before the next sweep read it); while the subscription ends with its present period; of a price taken back or replaced; of a plan the company left.

Red first: packages/server/test/billing/given-price.test.ts: 4 of 5 new cases, `expected undefined to deeply equal { unitAmount: 700, … }` and the like; the fifth asks that a member is told no amount.
Red first: apps/client/test/billing-price.test.tsx: 7 new cases, `expected undefined to be 'From the first billing period that be…'`.
Red first: apps/admin/test/tenant-price.test.tsx: 52 of 52, no such text in the catalogue and no price section. It was seen red for the missing texts first; the component was then written.

NOT FROM BLOCKS: a customer's page and /billing: they exist as hand-coded pages, for staff over all companies and for a closed workspace; this step adds a section and a line. Made of `FormDrawer`, `Field`, `ChoiceRow`, `ConfirmDialog`, `PageState`, `formatMoney`.

First load: 328.38 kB to 328.37 kB (limit 350). The line is in the billing page's own part.

## Where the brief was silent, or the code differs

- `nextPrice.from` is null of "from the next bill" and of "from the day you buy"; `atPurchase` tells them apart.
- The question's day for a higher price is today plus 14 days, up to the next midnight UTC, said as "at the earliest": the server sets the day when the mail goes. The 14 is written a second time, in `price.tsx`, for that sentence only; `tenants.price.*` was not to change.
- "Take back" is not offered once the price is on the subscription: to change it then, staff give another one.
- The number of users in the question is the number of members (`tenants.get`).
- Files beyond "Owns": `packages/db` (the migration, `contract.ts`, `platform-api.ts`, `client-role.extras.json`), `billing-facts.tsx` (`Fact` exported), the isolation inputs and the pinned function list with its row in `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`.
- The formatter (`biome format --write`) was run over two test files written in this step.

## Checks

- The new tests: 52 (staff), 10 (client), 5 (server).
- `pnpm test apps/admin/ apps/client/`: 7,394 of 7,428 passed. 34 failed in `billing-alert.test.tsx`, `currencies.test.tsx` and `change-sets.test.tsx` under load (time limits, no server on port 3000); the three files alone: 156 of 156.
- `pnpm test packages/server/test/billing/`: 1,400 passed, 41 skipped; `end-follows.test.ts` did not get a test lock in time; alone: 41 of 41.
- `packages/server/test/isolation/`: 5,884 of 5,885; the one was the pinned function list, then added; that file with `client-role` and `price-for-one`: 90 of 90.
- `packages/i18n/`, `packages/api-contract/`: 352 of 352. `packages/db/test/contract/client-role.test.ts`: 26 of 26.
- typecheck, lint, `pnpm check`, `frozen.mjs`, `e2e-gate.mjs`: ok.
- A browser (`pnpm dev:stack`, stopped after): both pages at desktop width and at 360 px right to left, nothing wider than the window; the company shown had no subscription.

Deploy: `pnpm db:migrate` before the servers. 4249 only adds a function; until it is there the new client API logs the failed read and answers without `nextPrice`. An older client ignores the field; an older server gives none and the page shows no line. A step back needs nothing.

Not verified: the browser suites and the rest of `pnpm verify` were not run. In a real browser: a company with a subscription, either page. Stripe's test mode. A screen reader.

## Closing block

```ts
billing.status -> { nextPrice?: { unitAmount, currency /* lower case */, interval, tax, from: string | null, atPurchase?: true } }
platform_api.tenant_price_next(tenant, livemode)  // erp_client, erp_admin
  -> amount_minor, currency, interval, tax, for_subscription, not_before   (no row: nothing is to come)
PlatformApi.tenant_price_next(tenantId, livemode): Promise<TenantPriceNext | null>
PriceSection({ tenantId, name, users, closed, setToEnd, canWrite })       // apps/admin, the billing tab
```
