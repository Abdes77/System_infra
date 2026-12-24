# Review E: billing and money

Independent review of main `b069e2035` (the checkout was `56621adf2`, two document-only commits later), 24 December 2026. The reviewer did not see the work being made. No product file, test or git state was changed. No real provider was called: every run used the Stripe stand-in `tools/stripe-mock/server.mjs`.

**Result: 7 proven findings (3 high, 3 medium, 1 low), 9 suspicions not proven, 58 owed lines judged (34 stand, 9 carry a finding, 15 not judged).**

One of the high findings (E3) follows a recorded plan decision of the builders (docs/DECISIONS.md line 4708), not an oversight. It is listed because it decides whether a tenant keeps paid features without paying, and no owner requirement covers it.

## 1. How the findings were proven

Each finding below was shown with a throw-away vitest file that was placed in the repository for one run and deleted afterwards. The copies and the measured results are kept in `/tmp/claude-0/s/418002599696/scratchpad/review-e/`:

| Probe | Result file | Tests |
| --- | --- | --- |
| `billing-probe.test.ts` | `billing-result.json` | 7 passed (E1, E2, E3, E4) |
| `signup-probe.test.ts` | `signup-result.json` | 2 passed (E5) |
| `seats-probe.test.ts` | `seats-result.json` | 1 passed (E7) |
| `double-checkout-probe.test.ts` | `double-checkout-result.json` | 1 passed (E6) |

A passing probe means the defect was reproduced: the probes assert the wrong behaviour. Every run went through `flock …/db.lock timeout 300 pnpm exec vitest run <one file>`. Before the probes, `packages/server/test/billing/webhooks.test.ts` was run unchanged (20 passed) to check the rig.

## 2. Proven findings

### E1 (high): a billing event is marked processed before it is applied, so one failure loses it for good

- **Where:** `packages/server/src/billing/events.ts:318` (`onBillingEvent`: `if (!(await api.billing_event_once(event.id))) return false;` runs before the `switch` that applies the event, and nothing undoes it when a handler throws); `packages/db/migrations/platform/0090_functions_search_path_pg_temp.sql:493` (`billing_event_once`).
- **Scenario a:** a tenant is `restricted` after a failed payment and pays. The `invoice.paid` handler fails once after the mark (the probe made `billing_set_past_due` throw "connection terminated unexpectedly"). Stripe sends the event again; the answer is `{received: true, processed: false}`. The tenant stays `restricted` with a 20-day-old `pastDueSince` although it paid, and goes on to `shut`.
- **Scenario b:** `checkout.session.completed` of a signup; `stripe.subscriptions.retrieve` (events.ts:255) answers 503 once. The retry is skipped. The tenant is provisioned and `active`, `auth.subscription` has no row for it, `limits.seats` is absent, while Stripe holds an active subscription of 2 seats. The seat limit of the subscription is never applied and later subscription events find no tenant row to follow.
- **Why it matters:** docs/ARCHITECTURE.md (about line 3166) says the handlers "are each safe to repeat", but they never get the chance.
- **Smallest repair:** in `onBillingEvent`, wrap the `switch` in `try/catch` and delete the event id from `platform.billing_events` (a small definer function `billing_event_forget`) before rethrowing, so the redelivery is processed. The handlers are already safe to repeat.

### E2 (high): events are applied in arrival order, with no check of which is newer

- **Where:** `packages/server/src/billing/events.ts:274-290` (`invoiceEvent`), `:293-305` (`subscriptionChanged` saves the event's own snapshot through `keepSubscription`, line 151); `packages/db/migrations/platform/0642_billing_offers.sql:177` (`auth_subscription_save`, an upsert with no time guard); `0090_…sql:275` (`billing_set_past_due`).
- **Scenario a:** `invoice.paid` (created 60 s ago) arrives before `invoice.payment_failed` (created 120 s ago) of the same invoice. Both are processed; the paid tenant ends `past_due` with `pastDueSince` at the failed event's time, and walks towards read-only and shut.
- **Scenario b:** a subscription is raised to 6 seats and then cancelled. `customer.subscription.deleted` arrives first (row `canceled`), then the older `customer.subscription.updated`. The row is back to `status active, seats 6` while Stripe says `canceled`: six seats with no subscription. Both events carried the same `created` second, so comparing `event.created` alone would not repair it.
- **Smallest repair:** in `subscriptionChanged`, retrieve the subscription from Stripe and save that (as `checkoutCompleted` already does at line 255) instead of the event's snapshot. In `invoiceEvent`, for `invoice.payment_failed` retrieve the invoice and skip when its status is `paid`.

### E3 (high, a recorded plan decision): a subscription that ends without a failed payment leaves the tenant active for ever, with no seat limit from a subscription

- **Where:** `packages/db/migrations/platform/0641_billing_state.sql:112-164` (`v_ever_subscribed` at 112, rule 3 at 143 applies only to a tenant that never subscribed, the last rule at 164 answers `active`); `packages/server/src/billing/index.ts:103` (`limitsWithSeats`: no subscription quantity leaves the plan's limits unchanged).
- **Scenario a:** a signup takes a trial offer with a card (14 days, first invoice 0) and cancels in the Stripe portal before the first charge. Before: `trialing`, seats 1. After: state `active`, stage `ok`, the same features, `limits.seats` undefined, row `canceled`. The workspace is free for ever and may now invite beyond its one seat.
- **Scenario b:** a paid one-seat subscription is cancelled: `active`/`ok`, seat limit gone.
- **Status:** docs/DECISIONS.md line 4708 records this as the T06B plan ("a trial that was paid and whose subscription later ended is `active` and never closed"), and `checkout-tenant.test.ts:367` asserts it. docs/REQUIREMENTS.md section 9 speaks only of non-payment stages; nothing there says a cancelled subscription keeps the product. The owner should decide; it belongs in docs/OPEN_QUESTIONS.md.
- **Smallest repair, if the owner wants payment:** one rule in `billing_state` before the last: a tenant that had a subscription and has none current is `restricted` from the subscription's `ended_at` (then `shut` by the policy's days). In `limitsWithSeats`, a tenant with an ended subscription keeps that subscription's last quantity.

### E4 (medium): any paid invoice clears the non-payment clock

- **Where:** `packages/server/src/billing/events.ts:274-290` (`invoiceEvent` calls `billing_set_past_due(tenantId, null)` for any `invoice.paid` of the tenant, whichever invoice it is).
- **Scenario:** a renewal fails (`past_due`). An `invoice.paid` of another invoice of the same customer arrives (a small one-off invoice, or an older one). `past_due_since` is cleared and the state is `active`/`ok`, while the subscription row and Stripe still say `past_due`. `billing_state` reads only `past_due_since` for the stages, so the tenant keeps everything while the renewal stays unpaid.
- **Smallest repair:** clear the clock only when the subscription retrieved from Stripe is no longer `past_due` or `unpaid` (one `subscriptions.retrieve`, shared with the repair of E2).

### E5 (medium): `signup.start` takes any plan key and any seat count

- **Where:** `packages/server/src/procedures/signup.ts:170-185` (`planKey: input.planKey ?? PLAN_KEY`; seats checked only against 1 and `SEATS_MAX`, line 56); `packages/db/migrations/platform/0126_launch_definer_types.sql:20-48` (`platform.signup_insert` checks only that the plan exists and seats >= 1); `packages/server/src/billing/checkout.ts:126` (`createCheckout`, no plan check, unlike `createTenantCheckout` at 188).
- **Scenario:** a visitor calls `signup.start` with the key of a plan that is not public (staff-only, `seat_min` 10) or retired, with 1 seat. Answer 200 with a Checkout page (subtotal 100, total 125 EUR); after payment the signup is `provisioned`, the tenant is on that plan, `active`, with 1 seat. Neither key is in `plans_public()`. Plan keys are short and guessable, and `billing.change` and `billing.checkout` refuse exactly this (docs/design/part-06.md 2.15).
- **Smallest repair:** in `signup.start`, take the plan from `platform_api.plans_public()` and check the seats against its `seatMin`/`seatMax`, as `createTenantCheckout` does; allow a non-public plan only through a valid offer.

### E6 (medium): a second paid Checkout session of one tenant is charged and then ignored

- **Where:** `packages/server/src/billing/events.ts:213-225` (`attachTenantCheckout` answers `ignored(… 'the tenant has another current subscription')`); `packages/server/src/billing/checkout.ts:188-193` (`createTenantCheckout` refuses only when a subscription already exists, so any number of open sessions can be made); `0645_billing_races.sql` (the attach lock keeps one row, correctly).
- **Scenario:** the billing user of a card-less trial opens `billing.checkout` twice (two tabs, or a double click) and pays both pages, one after the other, with webhooks delivered normally. Measured: two `active` subscriptions at the stand-in under two different customers, two paid invoices of 2000 EUR minor units each, one row in `auth.subscription`. The second subscription is shown nowhere (`billing.status`, the portal link, which opens the first customer), is renewed every period, and its renewal events are ignored. Only a `console.warn` records it.
- **Status:** ignoring the second attach is the recorded design (docs/DECISIONS.md T06BS08b, T06BS09b); the charge that goes on is not addressed there.
- **Smallest repair:** when `attachTenantCheckout` refuses for "another current subscription", cancel the ignored subscription at Stripe with a refund of its first invoice (idempotency key from the session id). In addition `createTenantCheckout` can expire the tenant's earlier open sessions (`checkout.sessions.expire`) before making a new one.

### E7 (low): the seat limit is passed by parallel invitations

- **Where:** `packages/server/src/procedures/members.ts:343-349` (count with `countSeats`, compare, then `inviteMember`, without a lock).
- **Scenario:** limit 6, 5 used. Six `members.invite` calls at once all answer 200; `seats.used` is 11 of 6.
- **Limit of the proof:** membership at accept is still checked by the library (`membershipLimit`, `auth/instance.ts:771`); parallel accepts were not tested. The effect proven is on invitations and the shown count.
- **Smallest repair:** take `pg_advisory_xact_lock` on the tenant (the pattern of 0645) around the count and the insert, or do both in one definer function.

## 3. Verdict per owed line

"Stands" means: the code the line is about was read on main and no money or billing defect was found in it. "Not judged" means it was not read in enough depth to say; those lines are repeated in section 5.

### T06B (billing stages)

| Step | Verdict | Read |
| --- | --- | --- |
| T06BS02a `billing_state` | finding E3 (plan decision); the stage arithmetic itself stands | `0641_billing_state.sql:33-178` |
| T06BS02b `billing_advance`, notices | stands | `0644_billing_notices.sql:30-100` (row locks, skip locked, notice once by `sent_at is null`) |
| T06BS03 request gate | stands | `middleware/runtime.ts`, `tenant-state.ts`, `allowance.ts:1-140` |
| T06BS04a `plans.*`, `billingPolicies.*` | stands | `server-admin/src/procedures/plans.ts:150-281` (retire refused while in use, plan row locked) |
| T06BS04b `overrides.setStage`, `trials.*` | stands (read in part) | `trials.ts:276-320`, `overrides.ts:340-431` |
| T06BS07a `signup_mark_trial`, `provision_tenant` | stands | `0643_billing_trial_signup.sql:1-140` (row and advisory locks, one use per address) |
| T06BS07b signup code, `signup.verify` | finding E5 in `signup.start`; `signup.verify` not judged | `procedures/signup.ts:40-220` |
| T06BS08a `billing.plans/preview/change` | stands (known: order 167 price of a seat change, STRIPE-DEC items) | `procedures/billing.ts:60-215`, `billing/change.ts` |
| T06BS08b `billing.checkout`, attach | finding E6 | `billing/checkout.ts:126-200`, `events.ts:186-228` |
| T06BS09b `billing_subscription_attach` | stands (the lock holds: one row under two paid sessions) | `0645_billing_races.sql`, `checkout-tenant.test.ts:334-364` |
| merge of main (T20A) | not judged (portal reader) | |

Not an owed line but in the same code: Stripe webhooks (`billing/webhook.ts`, `events.ts`). Signature check stands; order and replay carry E1, E2 and E4.

### T06C (limits)

| Step | Verdict | Read |
| --- | --- | --- |
| plan review | stands | `limits/quota.ts:1-200`; quotas are approximate by stated design (F-26 known) |
| T06CS03 tenant-work cap | not judged | |
| T06CS06 `records.import` | stands | `jobs/records-import.ts:1-60` and its command-id claims (lines 241-274, 415-488): a row is written once through `tenant.command_log` |
| T06CS08 `limits.report` | not judged | |
| T06CS11a host cache, front door, coalesced usage | stands for the usage writes | `usage.ts:1-179` (a failed write is dropped, by design; nothing is written twice) |
| six merges of main | not judged, except T06B merge: stands | `allowance.ts` (trial limits applied outside the request path) |
| seat limit (same area) | finding E7 | `procedures/members.ts:330-358` |

### T14E (money)

| Step | Verdict | Read |
| --- | --- | --- |
| T14ES01 tables | stands | tenant migrations 1410-1412 |
| T14ES02 race-safe create | stands | `money/entities.ts` |
| T14ES03 default-entity step | not judged | |
| T14ES04 entity write actions | stands | `money/entities.ts:500-612` (base currency locked once `currency_locked_at` is set; note: nothing on main sets it yet) |
| T14ES05 `money.entities.*` | stands | same |
| T14ES06 currencies, rates | stands | `packages/money/src/{currencies,rates,pick}.ts`, `money/rates.ts` |
| T14ES07a `rateSourceFor` | stands | `money/rates.ts` |
| T14ES08 `money.rates.table` | not judged | |
| T14ES09 `moneyCounts` | stands | `records/src/store/totals-sql.ts:128-270` (money is totalled per currency, never across) |
| T14ES10 `convert`, `convertedTotals` | stands | `packages/money/src/{convert,totals}.ts`, `money/convert-totals.ts` (BigInt, half away from zero, digits 0, 2, 3 and 4 from one table) |
| T14ES12 hardening | stands | as above |

### T14F (entity field)

| Step | Verdict |
| --- | --- |
| plan, T14FS02, S03, S04, S05, closing, two merges | not judged (isolation and hidden-field work, no money arithmetic); 8 lines |

### T14N (numbering)

| Step | Verdict | Read |
| --- | --- | --- |
| plan | stands | `packages/records/src/store/numbering.ts` (upsert in the create's transaction; the plan states numbers are not gap-free) |
| T14NS02 counters, fiscal-year lock | stands, with suspicion S3 | `money/numbering.ts`, `money/entities.ts:500-612`, tenant migrations 0303, 0742 |

### T14K (country packs)

| Step | Verdict | Read |
| --- | --- | --- |
| T14KS01 table | stands | `1420_money_country_packs.sql` |
| T14KS02 server module | stands | `packs/apply.ts:1-80`, `appliers.ts` (no applier exists yet), `registry.ts` |
| T14KS03 `money.packs.*` | not judged | |
| T14KS04 entity rules | stands | `money/entities.ts` (country locked once a pack is applied) |
| T14KS05 harden | stands (read in part) | `packs/apply.ts` contract |

### T15V and T15X (e-invoicing, taxes)

| Step | Verdict | Read |
| --- | --- | --- |
| T15VS01 vendor request | stands | `adapters/einvoice.ts` head |
| T15VS01 review repair `closureMove` | not judged (permissions area) | |
| T15VS04 Storecove adapter | stands, with suspicion S2 | `adapters/einvoice.ts` |
| T15VS05 stand-in tests, key leak | not judged | |
| T15VS07 harden | stands | `adapters/einvoice.ts`, `adapters/tax-provider-stripe.ts`, `stripe-decimals.ts` (exact conversion or refusal) |
| T15X plan review | stands, with suspicion S1 | `adapters/tax-provider.ts`, `tax-provider-stripe.ts`, `packages/tax/src/calculate.ts` (whole file: BigInt, tax per category and rate on the sum of nets, safe-integer checks) |

### What main does not have

The task named the ledger of the finance part (balance, periods, reversal, numbering of postings), funds and the advertising spending guard. On main:

- `@erp/ledger`, `@erp/tax`, `@erp/einvoice`, `@erp/purchasing` and `@erp/stock` are pure packages. No server code posts with them, and there are no journal, period or posting tables (tenant migrations end at 1420). So no entry can land in a closed period or be posted twice yet; `checkEntry` refuses an unbalanced entry in the pure code.
- The Stripe Tax driver and the e-invoice adapter are called by nothing yet.
- No "funds" feature exists. The advertising part has request pacing (`4100_ads_pace.sql`) and `advertising/transport/reduces.ts` (requests that can only reduce spending); no spending guard that holds an amount.

## 4. Suspicions not proven

Named as suspicions: none was shown with a run.

- **S1** Stripe forgets idempotency keys after 24 hours. A late retry of `recordTransaction` or `reverseTransaction` (`adapters/tax-provider-stripe.ts`, keys `erp-tax-record-<ref>`) may be answered 400 for the reused `reference` and read as `rejected` although the first call recorded it.
- **S2** Storecove answers a repeated `idempotencyGuid` with 422 `refused`, while the fixture answers the same id. A retry after a lost answer may then not learn that the document was sent (`adapters/einvoice.ts`).
- **S3** Counters are keyed by entity id and an entity's `code` may change freely (`money/entities.ts`). If a code is given to another entity, two documents may print the same number.
- **S4** `invoice.payment_failed` of a declined Checkout attempt of an existing tenant, found by customer, may start the non-payment clock of a tenant that never had a subscription.
- **S5** Parallel accepts of invitations may pass the member limit (the library's check is count-then-insert).
- **S6** `mergeLines` and `invoiceEntry` of `@erp/ledger` add plain numbers; sums near 9e15 minor units are not checked as `calculate.ts` checks them.
- **S7** After E1 scenario b, `billing.checkout` sees "no subscription" and would sell a second one.
- **S8** The service-credit fee base ignores refunds and credit notes of the month (`server-admin/src/credits/compute.ts`).
- **S9** An inverted rate is rounded to 12 decimals; on a very large total the inverse conversion may differ by one minor unit from the direct one.

## 5. Not looked at

- `signup.verify` and the session it makes (T06BS07b); the portal's tenant-state reader (T20A merge).
- `packages/db/src/tenant-work.ts`, `limits/rate.ts`, `limits/front-door.ts`, the host cache, `limits.report`, `ai-limit.ts`, and five of the six T06C merges.
- All eight T14F lines (entity field, company names, CSV of company codes).
- The default-entity online step (T14ES03), `money.rates.table` (T14ES08), `fx-fetch.ts` beyond its head, `manual-rates.ts`, `vies.ts`.
- `money.packs.*` procedures (T14KS03); the internals of `@erp/country-packs` (validator, report evaluation) and the US pack's data.
- The `closureMove` repair in `packages/permissions/src/server/org.ts` (T15VS01 review repair) and the stand-in tests of T15VS05.
- `@erp/einvoice` (UBL writer and rules) beyond a search; `@erp/purchasing`, `@erp/stock`.
- The advertising wire packages and their money conversions.
- The client and admin apps (how amounts are shown and entered).
- Service credits beyond `compute.ts`, `apply.ts`, `schedule.ts` and `lock.ts` (read; no new proven finding: a repeated apply finds the Stripe transaction by its metadata, a changed amount fails safely as `amount_mismatch`).

## 6. Left in the shared test database

Nothing was dropped. The probes left their own test tenants and signups, two plan rows made for E5 (`rvweprivate102de9f2`, not public; `rvweretired0c5d2ab7`, retired) with copied plan features, one plan `rvwe2…` made through the test helper, and a `tenant_overrides` limits row on one probe tenant. Tenants reference the plans, so they were not removed.
