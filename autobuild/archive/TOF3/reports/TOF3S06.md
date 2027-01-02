STATUS: DONE

# TOF3S06 · Another price for one company: given, held and logged

Everything of the brief is built. One clause of it contradicted another; how it was settled stands first.

## Decided by the track session: `support` may not give a price

The brief names `billing.override` for `tenants.price.give` and says that `support` reads and may not give; `support` holds that permission. So `give` asks for `plans.write` beside it, as `tenants.reopen` asks for a second one. No role and no permission changed. Red first: two cases of "who may" in `price.test.ts`.

## What was added

- `4245_price_for_one.sql`: `platform.tenant_prices`, its rules, `tenant_held_price` and `tenant_price_note` replaced, and the helpers `tenant_price_notice` (the 14 days, the only place), `tenant_price_not_before`, `tenant_subscription_now`, `tenant_price_over`, `tenant_held_line`. The client's role gets no new function and no right on the table.
- `procedures/tenant-price.ts`: `tenants.price.get` and `give`. Whether a line can be sold is `offerPriceProblem` of S04c; what is held is `priceFor`; where it comes from is the function `tenant_held_price` itself reads.
- The deletion of a company, the restore, the isolation world and the lists of procedures know the table and the two procedures.
- `plans.prices` counts a company that holds a given price at that price (`auth/plan-tenants.ts`): without it the page of a plan would have left it out.
- Documents: `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md` (CF-7), `docs/RUNBOOK.md` ("Another price for one company"), `docs/DECISIONS.md`. `docs/contracts/tenancy.md` names none of these functions, as for 4220 and 4240, so it is unchanged.

Red first: packages/db/test/platform/price-for-one.test.ts: 27 of 27, `relation "platform.tenant_prices" does not exist` and `function platform.tenant_held_line(uuid, boolean) does not exist`. The other two files were written beside the code; what their conditions are worth is shown by the mutations below.

## Where the brief was silent, or the code differs

- **`not_before` of a company without a subscription is null:** its price counts at once, and in another currency than before there is nothing to compare. It is set when that company then buys at another price.
- **Whoever was told is told again** when the row passes to a subscription: what the mail said ("from the day you buy") is no longer true. `told_at` goes back to null in that one statement. S07: the key of its mail has to hold the subscription too.
- **Higher is what the company pays.** Tax added where the price before held it, or did not say, and whatever cannot be compared, waits 14 days.
- **A row that passed to a subscription of another currency or interval** cannot be put on it. It stays open until staff end it; S07 has to leave it alone and say so.
- **An unpaid subscription** does not end its row; another one that runs does.
- **`get` says `unread`** when Stripe does not say what is paid, in place of a wrong price; `planKey`, `forSubscription` and `byName` of each price given are for S08.
- **To give the price held takes the open one back,** also without a subscription, where the price held is the given one.
- **Files beyond "Owns":** `packages/server/src/index.ts` (one export, `currentSubscription`), `plan-prices.ts` (`inTime` exported), `audit.ts` (one line), `auth/plan-tenants.ts`, `billing/prices.ts` (a comment; its rules are untouched), and rows in tests.

- **After the review** (`TOF3S06.review.md`): a change of the plan ends the open price itself, by a trigger on `platform.tenants`, and not when a price is noted; the price held can be named to take the open one back also when it is archived at Stripe or no line of ours (`priceId` null).

NOT FROM BLOCKS: none. No screen.

## Mutations

41 of 41 red. 30 in the functions of 4245, each alone, on `price-for-one.test.ts`: the 14 days and each part of "higher" (5), when a row is over with its subscription (3), what a new row may be (5), what never changes (4) and that it goes only with its company, the order, plan, mode, kind and state of the price held (6), and the note: its lock, when it applies, ends, passes to a subscription and has the company told again (6). 11 in `tenant-price.ts` on `price.test.ts`, several in one run, each red at a case of its own: the version, the price asked about, the terms of the subscription, an unread price, a company closed meanwhile, `same_price`, `not_before` without a subscription and of a rounded amount, `subscription_over` before `replaced`, where the price comes from, the choices.

Deploy: `pnpm db:migrate` before the servers. 4245 replaces two functions that the running servers call, with the same arguments and answers, so an older server works on it: without a row both do what they did. A step back to an older server leaves the rows: the client goes on showing and charging a given price, because that is decided in the database. An older staff server does not know the table: it cannot finish the deletion of a company that has such a row, which is then asked for again once the new one runs. Until S07 is online nothing puts a price on a subscription.

Runs: `packages/db/test/platform` 894 passed; `packages/db/test/contract` and `test/regions` 1,746; `packages/api-contract-admin` 183; `packages/server/test/isolation` 5,751; `packages/server-admin/test/` `tenants`, `trials`, `prices`, `plans` 439, with one case added afterwards (`price.test.ts` alone: 20); `gate`, `overrides`, `export-delete` and `coverage.test.ts` 158 (before `give` asked for the second right, which three of them then refused; the review mended that and ran them again); `packages/server/test/billing` 1,473 passed and two files not started, because they waited 100 s for a lock of the tests (`advance-notices`, `ended-sweep`; alone 9 and 25 passed); `lifecycle` and `restore` 948 passed and three files not started, because the small database server had no shared memory for their copy (`dry-run`, `kept-again`, `layouts`; alone 13, 9 and 2 passed). `plan-prices-migrate.slow.test.ts`, which now covers 4245 too: a new database from nothing and one that has 59xx already end alike. Typecheck, lint, check and `frozen.mjs` exit 0.

Whole run: GitHub run 53243831312 at `289b6a5557`: every job green but one case of `offer-after-plan.test.ts` that ran over its 5 s (mended since); then the track's closing run (`TOF3S12.md`).

Not verified: Stripe itself (the stand-in only); two servers on two machines; notes of a price that arrive minutes apart in the wrong order. The page (S08) and the change at the next period (S07) do not exist yet.

## Closing block

```ts
tenants.price.get  { tenantId } -> TenantPrice                                       // tenants.read
tenants.price.give { tenantId, priceId | null, reason, expectedVersion } -> TenantPrice // billing.override and plans.write
  priceId null: the price held, which is no line of ours (held.id is null): takes the open one back
TenantPrice { version, mode, plan, held, heldBy, unread, open, past, choices }
TenantPriceGiven { id, line, planKey, forSubscription, reason, by, byName, at, notBefore, toldAt, appliedAt, endedAt, endedWhy }
VALIDATION priceId: those of offerPriceProblem, other_currency, other_interval, same_price · CONFLICT stale · NOT_FOUND
platform.tenant_prices: open = applied_at is null and ended_at is null (tenant_prices_open_key)
  S07 may write: told_at (once), not_before (while open), applied_at or ended_at + ended_why (once),
  each only while it holds the company's row (head of 4245)
platform.tenant_price_notice(), tenant_price_not_before(line, amount, currency, interval, tax)
platform.tenant_subscription_now(tenant), tenant_price_over(tenant, subscription), tenant_held_line(tenant, livemode)
```
