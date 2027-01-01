# TOF2S02a · Prices as lines in the platform database

Depends on: nothing of this plan (S01 is on the branch). Requirements Q42.201, Q42.202, Q42.203; O1 and O2 of `docs/design/part-43.md` 10.2.

## Start from the finished work

This step was built once as TOF2S02 and stopped only because its brief froze a file it needs. Its work is the patch `autobuild/failed/TOF2S02*.patch` (find the exact name) and its report `autobuild/failed/TOF2S02*.md` or `autobuild/reports/TOF2S02.md`. Read the report, put the patch into the tree with `git apply`, and do not build anything a second time. Then:
- add `{ table: 'tenant_billing', column: 'price_id', reason: "a copy for the lists of staff; it never decides a charge" }` at the end of `PLATFORM_COLUMNS_LEFT_OUT` in `packages/server-admin/src/lifecycle/export.ts`, in the words and form of its neighbours, and nothing else in that package;
- check the patch against this brief once, and run what the new entry and the patch touch: the new tests, `pnpm test packages/server-admin/test/export-delete/`, `pnpm test packages/server/test/isolation/`, typecheck, lint, check. If the patch does not apply, say what stood in the way and put its parts in by hand.

## Outcome

The platform database holds every price of a plan as a line whose amount can never change, at most one in use per plan, seller, mode, currency and interval, and the functions that write and read lines. Nothing reads them yet: what customers see and pay is as before.

## How this step is worked

- A refused command stays refused: stop that action, write it in the report, do not reach the same change another way. Source files are changed with Edit and Write, not by scripts that write their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed.
- No payment service is called, the stand-in neither: this step needs none. Nothing is bought, no key asked for. People are "they".
- Commands over five minutes run detached, output in `.tmp/`. Your runs: the new tests, `pnpm test packages/db/`, `pnpm test packages/server/test/isolation/`, typecheck, lint, check. The gate runs the rest. The reviewer never runs a whole verify.
- A second plan builds S02 to S05, a third one S06 to S10; the pull request holds them as a whole. Nobody puts a second price in use before S07.

## Read

- `autobuild/SPEC.md` (rules, Q42.201 to 203); `docs/design/part-42.md` 3.1, 3.2, 3.6
- `docs/HOWTO.md`: migrations and platform functions
- Style, grants, search path: `packages/db/migrations/platform/{5986_billing_plan_by_offer,5988_billing_own_plan}.sql`; revoked defaults: `4300_experiments.sql`; an alert written by a function: `5987_billing_unmatched.sql`; "ever subscribed": `v_ever_subscribed` in `0641_billing_state.sql`
- `packages/db/test/platform/billing-plan-by-offer.test.ts` (model of the test); `packages/db/test/security/definer-functions.test.ts`

## Owns

- `packages/db/migrations/platform/4220_plan_prices.sql` (new; a second file `4221_...` only when one is unreadable)
- `packages/db/src/contract.ts`, `src/platform-api.ts`, `src/schema/platform.ts`; `packages/db/test/client-role.extras.json`
- `packages/db/test/platform/plan-prices.test.ts` (new)
- `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/{client-functions,platform-api}.test.ts`: rows and cases for the new functions only
- `packages/server/test/isolation-inputs/definer-functions.ts`: inputs of the staff functions
- `packages/server-admin/src/lifecycle/export.ts`: the one entry named above
- `docs/THREAT_MODEL.md` (row CF-7), one line at the end of `docs/DECISIONS.md`

## Do not change

- Existing migrations and functions; `packages/db/test/contract/**`, `docs/contracts/**` (the growing list is kept in `client-role.extras.json`); anything under `packages/server/src`, `apps`, and `packages/server-admin` but for the one entry.
- 42xx runs before 59xx on a new database: no table or function of 59xx is used, none replaced.

## Interfaces

**Tables** as design 3.1 lists them: `platform.sellers` (one row: `us`, Vanyre Group LLC, US) and `platform.plan_prices`. Also:
- `amount_minor` has the check `between 1 and 9007199254740991`, so that it is an exact number in TypeScript; `currency ~ '^[A-Z]{3}$'`; `in_use` needs a `stripe_price_id`.
- A trigger refuses a change of plan, seller, mode, currency, amount, interval, tax, creator, creation time, and of a set `stripe_price_id`; every DELETE; and, by a statement trigger, TRUNCATE. It holds for the owner of the table too.
- `erp_admin` gets write rights on new platform tables by default (0001): revoke insert, update, delete and truncate on both tables, keep select. `erp_client` gets nothing.
- New columns, nullable, without a computed default: `plans.sale_currency text`, `signups.price_id uuid`, `tenant_billing.price_id uuid`, both ids referencing `plan_prices`.

**Functions**, each `security definer`, `set search_path = pg_catalog, platform, pg_temp`, revoked from public, granted by name:
- For `erp_admin` only: `plan_price_add(id, plan, seller, livemode, currency, amount, interval, tax, created_by)` (same id and content: the same line; other content: `PRICE_EXISTS`), `plan_price_ready(id, stripe_price_id)`, `plan_price_use(id)`, `plan_price_stop(id)`, `plan_price_hold_started(id)`.
- `plan_price_use` locks the plan's row (`for no key update`, so that signups are not held up), takes the old line out of use, puts this one in, sets `used_from`/`used_until`. Twice changes nothing. Not ready: `PRICE_NOT_READY`. It never commits: it lives and dies with the caller's transaction.
- `plan_price_use` and `plan_price_stop` end with one rule for `plans.sale_currency`: while a line of that currency is in use in this mode it stays; else it becomes the currency of the line in use in this mode with the earliest `used_from`; none in use: it stays. `stop` of a line that was never used changes nothing: it stays ready.
- `plan_price_hold_started(id)` sets `signups.price_id` to a line in use, for every signup of its plan that has none and whose company, if there is one already, never subscribed; it answers how many. So a trial begun before the first line keeps the price it was shown. Twice changes nothing.
- For `erp_client` and `erp_admin`, on `PlatformApi`:

```ts
export interface PlanPrice { id: string; planKey: string; seller: string; sellerName: string; livemode: boolean;
  currency: string; amountMinor: number; interval: 'month' | 'year'; tax: 'exclusive' | 'inclusive';
  stripePriceId: string | null; inUse: boolean; usedFrom: Date | null }
plan_prices_in_use(planKey: string, livemode: boolean): Promise<{ everInUse: boolean; saleCurrency: string | null; prices: PlanPrice[] }>
plan_price_get(id: string): Promise<PlanPrice | null>
plan_price_by_stripe(stripePriceId: string): Promise<PlanPrice | null>
signup_set_price(signupId: string, priceId: string): Promise<boolean>
tenant_held_price(tenantId: string, livemode: boolean): Promise<PlanPrice | null>
tenant_price_note(tenantId: string, priceId: string | null): Promise<void>
billing_price_differs(priceId: string, reason: 'archived' | 'differs' | 'missing'): Promise<void>
```

- `everInUse`: a line of this plan and mode has `used_from`, in use now or not. A line that was only made does not count: it must not stop a sale.
- `signup_set_price` answers true when the price is stored now or was the same before; false, with nothing written, when the signup is not `started`, has another price, or the line is of another plan or not in use. It reads the line `for share`, so a `plan_price_use` at that moment is seen before or after, never in between.
- `tenant_held_price`: the line of the signup the company came from, while it never had a subscription (the condition of `v_ever_subscribed`, word for word), and only of its present plan and of this mode; in use or not.
- `billing_price_differs` opens the alert `billing_price_differs:<price id>` in `platform.alerts` (one open per line), with plan key and reason, no amount. It takes only the three reasons.
- `signup_get` answers whole rows, so it brings `price_id` by itself: `Signup` gets `priceId?: string`, absent without a price (a frozen contract test compares whole signups).
- No answer to `erp_client` holds who made a line.

## Done when

- `plan-prices.test.ts`, as `erp_migrator` (the owner) and `erp_admin`: every named column refuses a change, DELETE and TRUNCATE are refused; a title names O1
- 20 `plan_price_use` at once on separate connections leave exactly one in use; a title names O2; one inside a transaction that is rolled back leaves the old one in use
- `plan_price_add` twice, with other content, `ready` twice and with another id, `use` before `ready`, `stop` of a draft: answers as above; `everInUse` for a draft, a line in use and a stopped one; the sale currency after `use` and after `stop` with two currencies, in both modes; `plan_price_hold_started` for a signup without a company, a trial, a payer, a former payer, another plan, and one that has a price
- each client function is tried as `erp_client`: its answer, the refusals of `signup_set_price`, `tenant_held_price` before and after a subscription (also `incomplete` ones) and after a change of plan; the staff functions and both tables are refused to `erp_client`
- a new database migrates from nothing, and the migrations run on a database that already has 59xx
- isolation inputs, `client-functions.test.ts` and `platform-api.test.ts` know every new client function (those without a tenant id in the list for that), and CF-7 names them
- `docs/DECISIONS.md` has a line `- TOF2S02: ...` with the functions the list grows by, and that no frozen file changed
- the report `autobuild/reports/TOF2S02a.md` holds `Deploy:` (one additive migration before the code), `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Can any role, function or cascade change an amount or remove a line? Do two calls at once, or one that is rolled back, ever leave two or none in use? What does a client process learn of a plan that is not public, and is that written down? Is anything of 59xx used? Do tests that commit lines use plan keys of their own, never `standard` (lines cannot be deleted, the database is shared)? Repair with a test.

## Out of scope

- Which price a company holds (S03a), making one at Stripe (S03b), staff procedures (S04), any use in signup or billing.
