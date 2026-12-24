# Review E: billing and money

Independent review of main `b069e2035` (the checkout was `56621adf2`, two document-only commits later), 24 December 2026. The reviewer did not see the work being made. No product file, test or git state was changed. No real provider was called: every run used the Stripe stand-in `tools/stripe-mock/server.mjs`.

**Result after the second part: 8 proven findings (3 high, 4 medium, 1 low). Of the 9 suspicions of the first part, 3 were proven and folded into findings (S4 in part, S5, S7), 2 dropped (S3, S6), 1 confirmed by the vendor's pages but not by a run (S1), 3 stay open (S2, S8, S9). Of the 54 owed lines: 43 stand, 4 carry a finding, 4 plan reviews were skipped as ordered, 3 were not judged.**

Correction: the first part said 58 owed lines and 9 with a finding. It counted four table header lines, and counted findings in code that is no owed line (the webhook handler, the seat check). The table in section 3 is the count that holds.

The second part (same day, same rules) closed the gaps the first part left: sections 2 (E1c, E4b, E6b, E7, E8), 3, 4 and 5 were changed, and section 7 is new.

One of the high findings (E3) follows a recorded plan decision of the builders (docs/DECISIONS.md line 4708), not an oversight. It is listed because it decides whether a tenant keeps paid features without paying, and no owner requirement covers it.

## 1. How the findings were proven

Each finding below was shown with a throw-away vitest file that was placed in the repository for one run and deleted afterwards. The copies and the measured results are kept in `/tmp/claude-0/s/418002599696/scratchpad/review-e/`:

| Probe | Result file | Tests |
| --- | --- | --- |
| `billing-probe.test.ts` | `billing-result.json` | 7 passed (E1, E2, E3, E4) |
| `signup-probe.test.ts` | `signup-result.json` | 2 passed (E5) |
| `seats-probe.test.ts` | `seats-result.json` | 1 passed (E7) |
| `double-checkout-probe.test.ts` | `double-checkout-result.json` | 1 passed (E6) |
| `part2-billing-probe.test.ts` | `part2-billing-result.json` | 4 passed (E1c, E4b, E6b) |
| `part2-accept-probe.test.ts` | `part2-accept-result.json` | 1 passed (E7) |
| `part2-wires.mts` (pure, no database) | `part2-wires-result.json` | printed (E8, advertising wires) |

A passing probe means the defect was reproduced: the probes assert the wrong behaviour. Every run went through `flock …/db.lock timeout 300 pnpm exec vitest run <one file>`. Before the probes, `packages/server/test/billing/webhooks.test.ts` was run unchanged (20 passed) to check the rig.

## 2. Proven findings

### E1 (high): a billing event is marked processed before it is applied, so one failure loses it for good

- **Where:** `packages/server/src/billing/events.ts:318` (`onBillingEvent`: `if (!(await api.billing_event_once(event.id))) return false;` runs before the `switch` that applies the event, and nothing undoes it when a handler throws); `packages/db/migrations/platform/0090_functions_search_path_pg_temp.sql:493` (`billing_event_once`).
- **Scenario a:** a tenant is `restricted` after a failed payment and pays. The `invoice.paid` handler fails once after the mark (the probe made `billing_set_past_due` throw "connection terminated unexpectedly"). Stripe sends the event again; the answer is `{received: true, processed: false}`. The tenant stays `restricted` with a 20-day-old `pastDueSince` although it paid, and goes on to `shut`.
- **Scenario b:** `checkout.session.completed` of a signup; `stripe.subscriptions.retrieve` (events.ts:255) answers 503 once. The retry is skipped. The tenant is provisioned and `active`, `auth.subscription` has no row for it, `limits.seats` is absent, while Stripe holds an active subscription of 2 seats. The seat limit of the subscription is never applied and later subscription events find no tenant row to follow.
- **Scenario c (second part, was suspicion S7):** after scenario b the owner opens the billing page, sees no subscription, and `billing.checkout` answers 200. They pay again. Measured: two `active` subscriptions at the stand-in under two customers, paid invoices of 3000 and 4000 EUR minor units, one row in `auth.subscription` (the second). The first subscription is charged every period and is known nowhere in the product.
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
- **Scenario b (second part, was suspicion S4):** the clock is also *started* by an invoice of a subscription the product never kept. A former subscriber (subscription cancelled, state `active` by E3) receives an `invoice.payment_failed` whose subscription has no row; the tenant is found by its customer (`tenantOfSubscription`, events.ts:113-127) and becomes `past_due`. A workspace that never subscribed has no customer and is not found (measured: stays `active`). The trigger first suspected, a declined card inside Checkout, is dropped: Stripe's changelog of 2025-03-31 says a failed attempt in Checkout no longer makes an incomplete subscription with an invoice, and the server uses a later API version. The real trigger is the ignored second subscription of E6b: its failed renewal would restrict a tenant whose kept subscription is paid.
- **Smallest repair:** clear the clock only when the subscription retrieved from Stripe is no longer `past_due` or `unpaid` (one `subscriptions.retrieve`, shared with the repair of E2); start it only for an invoice of the subscription the tenant's row names.

### E5 (medium): `signup.start` takes any plan key and any seat count

- **Where:** `packages/server/src/procedures/signup.ts:170-185` (`planKey: input.planKey ?? PLAN_KEY`; seats checked only against 1 and `SEATS_MAX`, line 56); `packages/db/migrations/platform/0126_launch_definer_types.sql:20-48` (`platform.signup_insert` checks only that the plan exists and seats >= 1); `packages/server/src/billing/checkout.ts:126` (`createCheckout`, no plan check, unlike `createTenantCheckout` at 188).
- **Scenario:** a visitor calls `signup.start` with the key of a plan that is not public (staff-only, `seat_min` 10) or retired, with 1 seat. Answer 200 with a Checkout page (subtotal 100, total 125 EUR); after payment the signup is `provisioned`, the tenant is on that plan, `active`, with 1 seat. Neither key is in `plans_public()`. Plan keys are short and guessable, and `billing.change` and `billing.checkout` refuse exactly this (docs/design/part-06.md 2.15).
- **Smallest repair:** in `signup.start`, take the plan from `platform_api.plans_public()` and check the seats against its `seatMin`/`seatMax`, as `createTenantCheckout` does; allow a non-public plan only through a valid offer.

### E6 (medium): a second paid Checkout session of one tenant is charged and then ignored

- **Where:** `packages/server/src/billing/events.ts:213-225` (`attachTenantCheckout` answers `ignored(… 'the tenant has another current subscription')`); `packages/server/src/billing/checkout.ts:188-193` (`createTenantCheckout` refuses only when a subscription already exists, so any number of open sessions can be made); `0645_billing_races.sql` (the attach lock keeps one row, correctly).
- **Scenario:** the billing user of a card-less trial opens `billing.checkout` twice (two tabs, or a double click) and pays both pages, one after the other, with webhooks delivered normally. Measured: two `active` subscriptions at the stand-in under two different customers, two paid invoices of 2000 EUR minor units each, one row in `auth.subscription`. The second subscription is shown nowhere (`billing.status`, the portal link, which opens the first customer), is renewed every period, and its renewal events are ignored. Only a `console.warn` records it.
- **Scenario b (second part):** a former subscriber (one Stripe customer) pays two sessions. The attach keeps one and ignores the other, as designed. At the next `customer.subscription.updated` of the ignored one (a quantity change in the portal, a renewal), `subscriptionChanged` (events.ts:293-305) finds the tenant by its customer and saves the row with `saveSubscription`, not with the attach function. Measured: two `active` rows for one tenant (1 seat and 3 seats), two paid invoices. The rule "one current subscription per tenant" of 0645 is passed by any later event.
- **Status:** ignoring the second attach is the recorded design (docs/DECISIONS.md T06BS08b, T06BS09b); the charge that goes on is not addressed there.
- **Smallest repair:** when `attachTenantCheckout` refuses for "another current subscription", cancel the ignored subscription at Stripe with a refund of its first invoice (idempotency key from the session id). In addition `createTenantCheckout` can expire the tenant's earlier open sessions (`checkout.sessions.expire`) before making a new one.

### E7 (medium after the second part): the seat limit is passed by parallel invitations and parallel accepts

- **Where:** `packages/server/src/procedures/members.ts:343-349` (count with `countSeats`, compare, then `inviteMember`, without a lock).
- **Scenario:** limit 6, 5 used. Six `members.invite` calls at once all answer 200; `seats.used` is 11 of 6.
- **Second part (was suspicion S5):** the library's check at accept (`membershipLimit`, `auth/instance.ts:771`) is also count-then-insert. With a limit of 3, one member and six open invitations: accepted one after the other, two succeed and four answer 403 (3 members); accepted at once, all six answer 200 and the workspace has 7 members of 3. Together with the first half, a workspace gets more working members than it pays seats for.
- **Smallest repair:** take `pg_advisory_xact_lock` on the tenant (the pattern of 0645) around the count and the insert of an invitation, and around the accept (in the before-hook of `/organization/accept-invitation`, or count again after the insert and remove the member when the count is above the limit).

### E8 (low, second part): a group separator typed in a 3-digit currency is read as the decimal point

- **Where:** `packages/blocks/src/fields/format.ts:33-45` (`majorToMinor`: `text.replace(',', '.')`, then at most as many decimals as the currency has), used by the money input (`FieldInput.tsx:126-133`), the list filter (`blocks/list/filter.ts:68-74`) and the builder's rules (`builder/src/forms/expr-rules.ts:70`).
- **Scenario:** in KWD, BHD, OMR, JOD or TND a person types `2,500` meaning two thousand five hundred. Stored: 2500 minor units, which is 2.500. For EUR the same text is refused (three decimals), and for JPY too, so only the 3-digit currencies take it silently. Measured with the pure function: `majorToMinor('1,234', 'KWD')` = 1234, `('2,500', 'BHD')` = 2500, `('1,234', 'EUR')` = NaN.
- **Smallest repair:** take the decimal separator from the reader's language (`Intl.NumberFormat(lang).formatToParts`) and refuse a text that uses the other separator.

## 3. Verdict per owed line

"Stands" means: the code the line is about was read on main and no money or billing defect was found in it. "Skipped" is a plan review, left out as ordered. "Not judged" means it was not read in enough depth to say. Findings E1, E2, E4, E7 and E8 are in code that is no owed line (the webhook handler, the seat check, the money input).

### T06B (billing stages): 7 stand, 4 findings

| Step | Verdict | Read |
| --- | --- | --- |
| T06BS02a `billing_state` | finding E3 (plan decision); the stage arithmetic itself stands | `0641_billing_state.sql:33-178` |
| T06BS02b `billing_advance`, notices | stands | `0644_billing_notices.sql:30-100` (row locks, skip locked, notice once by `sent_at is null`) |
| T06BS03 request gate | stands | `middleware/runtime.ts`, `tenant-state.ts`, `allowance.ts:1-140`, `middleware/rpc.ts:199-300` (stage refusal after the limits) |
| T06BS04a `plans.*`, `billingPolicies.*` | stands | `server-admin/src/procedures/plans.ts:150-281` (retire refused while in use, plan row locked) |
| T06BS04b `overrides.setStage`, `trials.*` | stands | `trials.ts:276-320`, `overrides.ts:340-431` |
| T06BS07a `signup_mark_trial`, `provision_tenant` | stands | `0643_billing_trial_signup.sql:1-140` (row and advisory locks, one use per address) |
| T06BS07b signup code, `signup.verify` | finding E5 in `signup.start`; `signup.verify` stands | `procedures/signup.ts:40-330`, `auth/signup-code.ts:165-232` (the code is checked under a lock and used once). The trial count per network address reads the first `x-forwarded-for` entry: reported by review C, not repeated here |
| T06BS08a `billing.plans/preview/change` | stands (known: order 167 price of a seat change, STRIPE-DEC items) | `procedures/billing.ts:60-215`, `billing/change.ts` |
| T06BS08b `billing.checkout`, attach | finding E6 | `billing/checkout.ts:126-200`, `events.ts:186-228` |
| T06BS09b `billing_subscription_attach` | finding E6b: the function's lock holds, but a later subscription event saves a second current row past it | `0645_billing_races.sql`, `events.ts:293-305`, `checkout-tenant.test.ts:334-364` |
| merge of main (T20A) | stands | `middleware/tenant-state.ts`, `allowance.ts` (one reader for the member API and the portal; the trial's limits applied) |

### T06C (limits): 8 stand, 1 skipped, 2 not judged

| Step | Verdict | Read |
| --- | --- | --- |
| plan review | skipped | |
| T06CS03 tenant-work cap | stands | `packages/db/src/tenant-work.ts:1-60, 176` (role `client` only, a place given back once; the Stripe webhook works on the platform API and is not held back by a busy tenant) |
| T06CS06 `records.import` | stands | `jobs/records-import.ts:1-60, 241-274, 415-488`: a row is written once through `tenant.command_log` |
| T06CS08 `limits.report` | stands | `server-admin/src/procedures/limits.ts` (whole file: platform tables only, days 1 to 30, 500 rows) |
| T06CS11a host cache, front door, coalesced usage | stands | `usage.ts:1-179`, `limits/front-door.ts:1-40` (only `/api/rpc` and `/api/v1`; the webhook route is not capped) |
| merge of main (closing) | stands | `limits/front-door.ts`, `app.ts:290` |
| merge of main (T09D, T06A) | not judged (lazy access, `changes.since`; no money path) | |
| merges of main (T19A, T20A) | stands | `middleware/rpc.ts:228-237` (`TENANT_BUSY` answered and counted) |
| merge of main (T13C, T11A) | not judged (database key beside the work cap; isolation) | |
| merge of main (T05) | stands | `middleware/rpc.ts:212-226`: a switched-off session is refused before any `over.*` count or bucket charge |
| merge of main (T06B) | stands | `allowance.ts`, `jobs/limits-measure.ts:1-50` (a trial's offer limits are measured) |

### T14E (money): 11 stand

| Step | Verdict | Read |
| --- | --- | --- |
| T14ES01 tables | stands | tenant migrations 1410-1412 |
| T14ES02 race-safe create | stands | `money/entities.ts`, `records/src/store/entities.ts:189-250` |
| T14ES03 default-entity step | stands | `packages/db/online/1415_money_default_entity.ts`, `records/src/store/entities.ts:189-250` (`ensureDefaultEntity`: one read, one change, a lost race reads the winner; code `MAIN`, base `USD` by design D5) |
| T14ES04 entity write actions | stands | `money/entities.ts:500-612` (base currency locked once `currency_locked_at` is set; note: nothing on main sets it yet) |
| T14ES05 `money.entities.*` | stands | same |
| T14ES06 currencies, rates | stands | `packages/money/src/{currencies,rates,pick}.ts`, `money/rates.ts` |
| T14ES07a `rateSourceFor` | stands | `money/rates.ts` |
| T14ES08 `money.rates.table` | stands | `money/rates-table.ts:1-40` (no arithmetic of its own; every rate from `rateSourceFor`) |
| T14ES09 `moneyCounts` | stands | `records/src/store/totals-sql.ts:128-270` (money is totalled per currency, never across) |
| T14ES10 `convert`, `convertedTotals` | stands | `packages/money/src/{convert,totals}.ts`, `money/convert-totals.ts` (BigInt, half away from zero, digits 0, 2, 3 and 4 from one table) |
| T14ES12 hardening | stands | as above |

### T14F (entity field): 7 stand, 1 skipped

| Step | Verdict | Read or run |
| --- | --- | --- |
| plan | skipped | |
| T14FS02 entity check, default fill | stands | `records/src/store/entity-values.ts` (whole file): a value is checked in the write's own transaction against the tenant's entities; a field the creator may not write is given by the store, never by the caller |
| T14FS03 company names | stands | `money/entity-names.ts` (whole file): one read through the tenant's handle; another tenant's id is as unknown as a random one |
| T14FS04 CSV of company codes | stands | `procedures/csv-import.ts:428-505` (a cell of a field the importer may not write is left out unread; an unknown code is `unknown_entity` whoever has it), `procedures/csv.ts:169-210` (codes only of entities in rows the store returned) |
| T14FS05 hardening | stands | ran `test/money/entity-field-hardening.test.ts`: 17 passed |
| closing (case 11 in three tests) | stands | ran `test/isolation/part-14.test.ts`: 38 passed |
| merge of main b97228fc | stands | `csv-import.ts:428-505` (imports by a match field resolve the entity cell the same way) |
| merge of main 7e4746361 | stands | ran `test/isolation/part-14.test.ts` and `part-14-numbering.test.ts` (6 passed) |

### T14N (numbering): 1 stands, 1 skipped

| Step | Verdict | Read |
| --- | --- | --- |
| plan | skipped | |
| T14NS02 counters, fiscal-year lock | stands | `records/src/store/numbering.ts:1-110`, `money/numbering.ts:1-80`, `money/entities.ts:500-612`. Suspicion S3 is dropped: design part 14, D17 (line 235) decides that entity codes may change and that two entities can print an equal number, each in its own company; inside one entity the counter is keyed by the entity id and gives no number twice |

### T14K (country packs): 5 stand

| Step | Verdict | Read |
| --- | --- | --- |
| T14KS01 table | stands | `1420_money_country_packs.sql` |
| T14KS02 server module | stands | `packs/apply.ts:1-260`, `appliers.ts` (no applier exists yet), `registry.ts` |
| T14KS03 `money.packs.*` | stands | `procedures/money.ts:245-270`, `packs/apply.ts:150-260` (one `commitChange` under the entity lock; a stale `expectedVersion` is a conflict; nothing is written when the pack is up to date) |
| T14KS04 entity rules | stands | `money/entities.ts` (country locked once a pack is applied) |
| T14KS05 harden | stands | `packs/apply.ts` contract |

### T15V and T15X (e-invoicing, taxes): 4 stand, 1 skipped, 1 not judged

| Step | Verdict | Read or run |
| --- | --- | --- |
| T15VS01 vendor request | stands | `adapters/einvoice.ts` head |
| T15VS01 review repair `closureMove` | not judged (permissions area, `packages/permissions/src/server/org.ts`) | |
| T15VS04 Storecove adapter | stands, with suspicion S2 | `adapters/einvoice.ts` |
| T15VS05 stand-in tests, key leak | stands | ran `test/adapters/einvoice.test.ts`: 47 passed (among them lines 164, 863, 1132, 1165: the key is in no property, echo, 401 or fetch error) |
| T15VS07 harden | stands | `adapters/einvoice.ts`, `adapters/tax-provider-stripe.ts`, `stripe-decimals.ts` (exact conversion or refusal); ran `test/adapters/tax-provider-stripe.test.ts`: 113 passed |
| T15X plan review | skipped (the code was read: `packages/tax/src/calculate.ts`, whole file, stands) | |

### What main does not have

The task named the ledger of the finance part (balance, periods, reversal, numbering of postings), funds and the advertising spending guard. On main:

- `@erp/ledger`, `@erp/tax`, `@erp/einvoice`, `@erp/purchasing` and `@erp/stock` are pure packages. No server code posts with them, and there are no journal, period or posting tables (tenant migrations end at 1420). So no entry can land in a closed period or be posted twice yet; `checkEntry` refuses an unbalanced entry and totals outside the safe range (`packages/ledger/src/entry.ts:52, 70`).
- The Stripe Tax driver and the e-invoice adapter are called by nothing yet.
- No "funds" feature exists. The advertising part has request pacing (`4100_ads_pace.sql`) and `advertising/transport/reduces.ts` (requests that can only reduce spending). Nothing on the server fills a wire's `currencyDigits` or holds an amount; the "spending guard" is named only in a comment of `ads-wire-linkedin/src/figures.ts`.

## 4. The suspicions of the first part, each closed or still open

| Suspicion | Outcome |
| --- | --- |
| S1 late retry of a Stripe Tax record | **Confirmed by Stripe's pages, not by a run; no finding under the rule.** Stripe removes an idempotency key once it is at least 24 hours old and treats a reuse after that as a new request; `reference` must be unique across all tax transactions, reversals too. So a retry later than 24 hours is refused for the duplicate reference, and `statusFailure` (`adapters/tax-provider-stripe.ts:187-205`) answers `rejected` although the transaction is recorded. Nothing is recorded or reversed twice. For the track that wires the driver: read a `rejected` duplicate reference as "already recorded". `docs.stripe.com` is not reachable from this session (it has to be allowed in the session's network settings); the pages were read through the web search only. |
| S2 repeated Storecove `idempotencyGuid` | **Open.** Storecove's own page was not found by the search. The adapter's header says it (`adapters/einvoice.ts:56`: "Storecove answers a repeated guid with 422, which is `refused`"), while the fixture answers the same id. A retry after a lost answer is then `refused` and cannot tell "already sent" from "document refused". No money moves. For the track that wires the adapter. |
| S3 entity code given to another entity | **Dropped:** decided in design part 14, D17. |
| S4 declined Checkout starts the clock | **Trigger dropped, code path proven:** see E4, scenario b. |
| S5 parallel accepts | **Proven:** see E7. |
| S6 ledger sums beyond the safe range | **Dropped:** `checkEntry` refuses them (`entry.ts:52, 70`). |
| S7 second subscription after E1 | **Proven:** see E1, scenario c. |
| S8 the service-credit fee base ignores refunds and credit notes of the month | **Open,** not ordered for the second part (`server-admin/src/credits/compute.ts`). |
| S9 an inverted rate rounded to 12 decimals | **Open,** not ordered for the second part. |

## 5. Not looked at

- The `closureMove` repair in `packages/permissions/src/server/org.ts` (T15VS01 review repair).
- Two T06C merges: T09D/T06A (lazy access, `changes.since`) and T13C/T11A (database key).
- `limits/hourly-slots.ts`, `ai-limit.ts`, the host cache.
- `fx-fetch.ts` beyond its head, `manual-rates.ts`, `vies.ts`.
- The internals of `@erp/country-packs` (validator, report evaluation) and the US pack's data.
- `@erp/einvoice` (UBL writer and rules) beyond a search; `@erp/purchasing`, `@erp/stock`.
- The targeting, media and lead parts of the advertising wires (only their amounts were checked).
- Service credits beyond `compute.ts`, `apply.ts`, `schedule.ts` and `lock.ts`.

## 6. Left in the shared test database

Nothing was dropped. The probes left their own test tenants, signups and organizations, two plan rows made for E5 (`rvweprivate102de9f2`, not public; `rvweretired0c5d2ab7`, retired) with copied plan features, two plans made through the test helper from `rvwe2` and `rvwe3`, and a `tenant_overrides` limits row on one probe tenant. Tenants reference the plans, so they were not removed.

## 7. Amounts in the apps and in the advertising wires (second part)

The keeper's pull request 216 (`claude/keeper-repairs-4-c`, fetched and read at `940276552`) puts one table `currencyDigits` under `packages/print/src/format.ts`, `packages/records/src/formula/values.ts` and `apps/admin/src/routes/credits/queries.ts`, and pins the digits in `formatMoney` of blocks and print. Nothing it repairs is reported here.

**Shown.** The apps show amounts in two places only: the staff credit screens (`apps/admin/src/routes/credits/`, repaired by 216) and the money field of blocks (`packages/blocks/src/fields/format.ts`; `minorDigits` already reads the table on main, `formatMoney` is pinned by 216). The client's billing page shows seats and no amount (`apps/client/src/views/billing/billing.tsx:80-83`). Stands.

**Entered.** One function, `majorToMinor`. It works on the text, never on a float, and refuses more decimals than the currency has. Finding E8 is its one defect. A text above the safe range gives an unsafe number (`'90071992547409.93'` gives 9007199254740992), which the list filter refuses (`filter.ts:72`); whether the record model refuses it on save was not run.

**Advertising wires** (`part2-wires.mts`, pure run). No wire has micros: LinkedIn takes decimal text, Meta its own smallest unit, TikTok decimal numbers.

- Meta (`ads-wire-meta/src/money.ts`, `tables.ts`, `vendor/currencies.json`): its digits table equals the platform's for every listed currency (no difference found). Round trip for all 65 listed currencies at four amounts: no error, no difference. Whole-unit currencies (JPY, HUF, TWD and eight more) and hundredths are sent in Meta's unit; BHD and JOD (three digits here, hundredths at Meta) are rounded down when sent (1.005 BHD goes out as 1.00) and spending is rounded up when read. Six withdrawn codes Meta still lists (BGN, HRK, LTL, LVL, SKK, VEF) are no platform currencies. Stands.
- TikTok (`ads-wire-tiktok/src/amount.ts`): where TikTok's table is coarser than ours (BHD and OMR 2 against 3, KHR and TWD 0 against 2) an amount finer than TikTok can state is refused (`amount_precision`), never rounded. Where it is finer (COP, PKR, IQD and seven more), spending is rounded up to our unit and money that can be taken back is rounded down. Round trip of every shared currency: no difference. Stands.
- LinkedIn (`ads-wire-linkedin/src/amounts.ts`): decimal text with the context's digits; spending up, conversion value down, a budget that does not fit exactly is null. Stands.
