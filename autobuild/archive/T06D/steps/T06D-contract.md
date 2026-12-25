# T06D · The contract every step of the track builds against

Written by the planning agent on 22 December 2026. It completes `docs/design/part-06.md` 3.4 and 4.4,
whose sequence (send `used - allowance - reported`, then store) can lose or double use; where the two
differ, this file holds. Section 7 is what goes into `docs/DECISIONS.md`.

## 1. What Stripe says (read on 22 December 2026 at docs.stripe.com, reachable from this container)

| Fact | Page |
| --- | --- |
| `POST /v1/billing/meter_events`: `event_name`, `payload[stripe_customer_id]`, `payload[value]`, `identifier` (at most 100 characters), `timestamp` (seconds) | `api/billing/meter-event/create` |
| An identifier is unique "within a rolling period of **at least 24 hours**"; nothing is promised after it. What the v1 call answers to a repeated one (silence or an error) is not documented; the v2 call answers 400 `duplicate_meter_event` | same; `api/v2/billing/meter-event/create` |
| `timestamp`: within the past 35 calendar days, at most 5 minutes ahead. Accepted is not the same as invoiced: use must arrive before the invoice of its service period is final (default 1 hour after the period, adjustable to 72 hours). Later use counts in the summaries and on no invoice | `billing/subscriptions/usage-based/recording-usage-api`, `.../configure-grace-period` |
| Events are processed asynchronously. One call at a time per customer and meter; more answer 429 | `.../recording-usage-api` |
| `GET /v1/billing/meters/:id/event_summaries` with `customer`, `start_time` (inclusive), `end_time` (exclusive), both on whole minutes: the sum, `aggregated_value` | `api/billing/meter-event-summary/list` |
| `GET /v1/billing/meters?status=active` lists meters (`id`, `event_name`) | `api/billing/meter/list` |
| `POST /v1/subscription_items` with `subscription`, `price`, no `quantity` for a metered price | `api/subscription_items/create` |
| Two items with prices of one meter each bill all of its use. Swapping the price of a metered item: with flexible billing mode and `create_prorations`, use before the swap is billed at the old price; with classic mode it is not billed. The same classic rule holds for use before a new item was added. Flexible is the default since API version `2025-09-30.clover` | `.../manage-billing-setup`, `billing/subscriptions/billing-mode` (the first sentence follows from how items bill; not spelled out there) |

| The customer portal lists "Multiple products" and "Usage-based billing" among its limits to modifying a subscription | `customer-management` |

Any page is `https://docs.stripe.com/<page>.md` (`curl -sL`). Send nothing about this project to it. A Stripe
account and a stored test key exist (`docs/ACCOUNTS.md`); no step uses them and no step makes a live call.
What is to be done at Stripe is Claude's work at go-live, never the owner's.

## 2. The rule that makes the sum right

1. **The amount is stored before it is sent.** `meter_claim` stores a *pending total* for the tenant and
   month. The event's value is `pending - reported`, its identifier `<tenant id>:<YYYY-MM>:<reported>`. While
   a total is pending no other can be stored, so every repeat, by any process, carries the same value under
   the same identifier, however much the use grew meanwhile. The growth waits for the next claim.
2. **`meter_reported` closes it:** `reported` becomes the pending total, never less than it was.
3. **A pending total younger than 23 hours** is simply sent again: Stripe drops it if it has it.
4. **A pending total of 23 hours or more (`stale`)** is not trusted to the identifier. The job asks Stripe
   for the customer's sum of that UTC month:
   - a part of `reported` went to another customer than the pending total is for (`other_customer`): that
     customer's sum tells nothing; it is not asked for, `meter.unresolved` is logged, the row stays for staff;
   - sum = pending total: it arrived; `meter_reported`, nothing is sent;
   - sum = `reported`: it did not arrive (or less than a day ago, then the identifier still protects it); send
     it again, same value, same identifier;
   - anything else: nothing is sent or stored, `meter.unresolved` is logged, the row stays for staff.
   This is safe as long as Stripe shows an event in its summary within a day of taking it.
5. **A pending total is settled whatever happened since** (allowance raised, overage removed, plan changed), as
   long as section 3 lists its row.
6. **The timestamp** is `now`, held inside the month the use belongs to: at least its first second, at most its
   last second (UTC). The job reports only the running and the previous month, so it is never older than 31 days.

## 3. Database: platform `0670_billing_meter.sql` (T06DS01a)

`platform.meter_reports`: design 3.4 (`tenant_id uuid not null`, `metric text not null`, `month date not
null`, `reported bigint not null default 0`, `updated_at timestamptz not null default now()`, primary key
`(tenant_id, metric, month)`) and, added by this plan:

| Column | Meaning |
| --- | --- |
| `allowance bigint` | The allowance as last noted while the month ran; null = the row is **stopped** |
| `plan_key text` | The plan as last noted while the row was open |
| `owed bigint not null default 0` | The use beyond the allowance as last noted; what a stopped row is settled up to |
| `exempt bigint not null default 0` | The use of the month that is never billed, although it is beyond the allowance noted now |
| `free bigint not null default 0` | The part of `exempt` used while nothing was billable (a trial, a stopped row, before the first row): it takes nothing of any allowance, for good. The rest of `exempt` is use made inside an allowance that is lower now (T06DR01 review) |
| `counted bigint not null default 0` | The use less `exempt`, as last noted while the row was open |
| `reported_customer text` | The customer all of `reported` went to; null: nothing reported, or more than one or an unknown one got a part |
| `item_for text` | `<subscription id>:<plan key>` whose metered item is known to be there; null = not known |
| `pending bigint`, `pending_since timestamptz`, `pending_customer text` | The total an event under way reports up to, since when, for whom; null together or set together |

Checks: `reported >= 0`, `owed >= 0`, `exempt >= 0`, `free` from 0 to `exempt`, `month` is the first of a month, `pending > reported`. No grant to
`erp_client`; no foreign key (as `platform.billing_notices`). Metric: `ai_tokens` only. Months are UTC.

**The states of a row and all its transitions.** `use` is the month's sum of `ai_tokens`; `target` is what should
be reported: `greatest(use - exempt - allowance, 0)` of an open row, `owed` of a stopped one. A tenant is
*billable* when both limit keys are found and its billing state is not `trialing`; `past_due` and `restricted`
change nothing here.

| State | Reached by | Target | Next |
| --- | --- | --- | --- |
| none | | | billable at `meter_open`: **open** (`item_for` copied from the previous month's row). Not billable, but the previous month's row is open: **stopped**, with `owed` 0 |
| open: `allowance` set, month running | `meter_open` | follows use and the noted allowance | each `meter_open`, and each change of the limits, notes allowance, plan and `owed` = target afresh; not billable: **stopped**; the month ends: **ended** |
| stopped: `allowance` null | `meter_open` | `owed`, frozen at the moment the limits changed | billable while the month runs: **open** |
| ended: `allowance` set, previous month | the calendar | follows use and the allowance noted last | the month after: never listed again |

**Noted at the moment of the change** (T06DR03). Looks alone were an hour apart, and what happened between two of them
was judged by the wrong allowance: use beyond the allowance was lost when overage went off before the next pass and came
back after it (without end), and use inside an allowance raised and lowered again within the hour was billed. So triggers
note the tenant directly before and directly after every change, in its transaction and under the lock of `meter_open`:
`tenants.plan_key` (and a new tenant), `plans.limits` (the two keys; every tenant on the plan), `tenant_overrides.limits`
(the two keys), `tenant_billing.trial_ends_at` and `past_due_since`, `auth.subscription` (status, period, trial start,
tenant). Triggers and not calls in the writers, so that no writer can forget it; if the noting fails the change is not made.
`meter_open` and the triggers share one body, `platform.meter_note(tenants)`. A tenant without an allowance and without an
open row is left out before the lock: such a change waits for nothing and makes no row. Only a trial that ends by the clock
changes no row; the next look notes it. Below, "at each `meter_open`" means each noting.

**The exempt amount: one rule** (T06DR01). A change of the limits never makes use owed that was not owed when it
was made. At each `meter_open` the use so far is judged by the row as it was noted last, `before`:

- open: what was owed is `greatest(use - exempt - allowance before, 0)`;
- stopped: what was owed is `owed`, and the use since the row was open is free: it takes nothing of the allowance;
- no row yet: as the previous month's row with no use, when that is open (the month goes on, its first hour is
  billed too); else as a stopped row that owes nothing, so all use so far is free.

So every unit used so far is one of three, and stays what it was: `free` (used while nothing was billable; it takes
nothing of any allowance), *inside* (used within the allowance of its time), or owed. The allowance found now takes
of what is owed while it has room (inside becomes the greater of what it was and `least(use - free, allowance now)`).
`exempt` is `free` plus what of *inside* lies above the allowance now, so that `greatest(use - exempt - allowance
now, 0)` is what is still owed. So a trial, overage switched off and on, overage switched on during the month, a
lowered allowance and a plan change that lowers it bill only what is used after they are noted. Example: allowance
1,000, use 700, lowered to 100: owed 0; use 900: owed 200. A raised allowance lowers what is owed and not yet
reported. What was reported before a raise is not credited, but counts towards what is owed later.

Lowered and raised again gives nothing away (T06DR01 review; before, `exempt` never went down): the use made inside
the old allowance fills the new one first. Example: allowance 1,000, use 1,000, lowered to 100 and raised back to
1,000: use 1,100 owes 100. With an `exempt` that only grew, each such round added the difference of the two
allowances as free use, without end, and a customer can make the round itself by changing its plan.

In every state, the amount moves the same way: *idle* → `meter_claim` (target > reported) → *pending* →
`meter_reported` → *idle*. Nothing else changes `reported` or `pending`.

The functions follow `docs/HOWTO.md` "How to add a definer function". "Limits" are the plan's with the tenant
override laid over, exactly as the newest `tenant_runtime` computes them. `ai.overage` counts when it is the
number 1; `ai.tokens_month` when it is a positive whole number (as `quotaLimit` reads it).

| Function | What it does |
| --- | --- |
| `meter_open() returns void` | Notes every active tenant through `platform.meter_note`, the only place that creates rows (the triggers call it for the tenants of a change). For the running month and every active tenant: the transitions of the table above (`billing_state` is computed only for a tenant that may be in a trial). Writes only what differs. Several calls at once are safe |
| `meter_due(p_limit int4, p_after uuid default null)` returns rows `tenant_id, metric, month, used, allowance, owed, reported, pending, plan_key, live, item_known, customer_id, subscription_id` (`owed` = target, `live` = open) | At most `p_limit` **tenants** with an id above `p_after`, by tenant, then month; up to two rows a tenant. Reads **only rows of `meter_reports`** of the running and the previous month. Listed when the state (`billing_state`) is `active` or `past_due`, there is a current subscription (`active`, `trialing`, `past_due`; the newest, as in `billing_state`) with a customer, and one of: a pending total; target > `reported`; open and `item_for` is not this subscription and plan (`item_known` false). `stable`, and candidates and `billing_state` in **one statement**, so that a tenant deleted meanwhile cannot fail it (what 0645 repaired). `INVALID_LIMIT` (null, negative); 0 gives no row |
| `meter_subscribed(p_tenant_id) returns bool` | Whether `meter_due` could list the tenant for its subscription: the newest current one, picked as there, has a customer and a subscription id. The state is not looked at. For section 6 (T06DR02) |
| `meter_item_noted(p_tenant_id, p_metric, p_month, p_item_for text) returns void` | Sets `item_for`. No row: nothing |
| `meter_claim(p_tenant_id, p_metric, p_month, p_total int8, p_customer text)` returns at most one row `reported, pending, customer_id, stale, other_customer` | Locks the row (`for update`). No row, or a month before the previous one (listed just before the month ended): answers none, creates none. In the running month `p_total` is first lowered to what the limits in force now (read under the lock) and the allowance noted last both allow: `use - exempt -` the higher of the two allowances (a lowering that no pass noted yet bills nothing); not billable now, or a stopped row: at most `owed`. Nothing pending and `p_total > reported`: stores `pending = p_total`, `pending_since = now()`, `pending_customer`. Otherwise changes nothing. Answers what is pending now (null: nothing to send), for whom, `stale` = for 23 hours or more, and `other_customer` = `reported` is above 0 and `reported_customer` is not `pending_customer`. New error `INVALID_METER`: unknown metric, not the first of a month, a month to come, negative total, empty customer |
| `meter_reported(p_tenant_id, p_metric, p_month, p_reported int8) returns void` | `reported = greatest(reported, p_reported)`; a pending total at or below it is cleared (all three columns). `reported_customer` becomes the pending total's customer when nothing was reported or all of it was that one's, null when it was another's, and stays without a pending total. No row: nothing |

`PlatformApi`: the same names; `meter_due(limit, after?)`; numbers as `number`, `month` as `YYYY-MM-DD`.

## 4. Stripe (T06DS01b: two items; T06DS01c: the meter), in `packages/server/src/billing/stripe.ts`

- `findMeter(eventName, deps)`: the active meter's id or null. Only a meter with aggregation `sum`, customer key
  `stripe_customer_id` and value key `value`; another one of the name is not taken and logged `meter.wrong_setup`,
  because it answers every event 200 and bills something else. (T06DR02)
- `meteredPrice(lookupKey, meterId, deps)`: the active price with that lookup key; null without one;
  `'wrong_meter'` when it is not metered or its `recurring.meter` is another meter (its use would be on no invoice).
- `ensureMeteredItem({ subscriptionId, customerId, meterId, price, keep }, deps)`: `'ok' | 'added' |
  'swapped' | 'no_price' | 'wrong_interval' | 'wrong_customer'`; `price` may be null: then only an item that is there and `keep` give `ok`. The subscription's customer must be `customerId`. Exactly one item of this
  meter: none: `POST /v1/subscription_items` without `quantity`; one with the right price: nothing; one with
  another price: with `keep` nothing, else its price is swapped in place (`create_prorations`, no
  `quantity`); never a second item. After an add the subscription is read again: two items of the meter throw
  `two_metered_items` (two processes at the turn of the key's minute), none throws `no_metered_item` (the key's first
  answer replayed for an item removed since). `wrong_interval`: the price's interval is not the seat item's; then
  nothing is added, swapped or reported, except that `keep` leaves an item that is there. For the same reason
  `billing.preview` and `billing.change` refuse a plan of another interval while a metered item of the old one would
  stay behind (`VALIDATION`, `planKey`/`metered_interval`). So the product never makes a subscription with mixed
  intervals: classic billing mode refuses it, and `previewChange` is wrong for it. (T06DR02)
- `reportMeterEvent({ eventName, customerId, value, identifier, timestamp }, deps)`: `'sent' | 'duplicate'`.
  `duplicate` only for Stripe's refusal of a repeated identifier; every other error throws.
- `meterSum({ meterId, customerId, from, to }, deps)`: the sum, 0 without a summary.
- `seatItem(subscription)` (T06DS01b): the first item whose price is not metered. **A subscription can now have two
  items, in any order**: every `items.data[0]` of `packages/server/src/billing` uses it, and `previewChange`
  counts only the seat item's regular line.
- Calls made for the job pass `{ timeout: 3000, maxNetworkRetries: 0 }` (section 5); the next pass is the retry. The
  client (stripe 23.2.0) still repeats a request once after `ECONNRESET` or `EPIPE`, 0.5 s later, with a new timeout and the
  same `Idempotency-Key`: harmless for the sum, but one call can last 6.5 s. (T06DR02)

The stand-in `tools/stripe-mock/server.mjs`, all in `state` and listed in its header comment:

- (T06DS01b) reads `sub.items.data[0]` in `invoiceFor`, `changeOf`, the preview's currency, trial end, checkout,
  `setQuantity` and the portal page: each takes the item named by `items[0][id]`, else its own `seatItem`; the
  metered item adds no seat line to an invoice, preview or proration; a renewal and a trial end move the
  period of **every** item;
- starts with the meter `ai_tokens`; `POST /mock/meters {event_name, active, formula, customer_key, value_key}` adds or
  switches one, also one that counts in another way; a metered
  price carries `recurring.meter` (default that meter, `POST /mock/prices {meter}` for another);
- (T06DS01b, with `usage_type: 'metered'` at `POST /mock/prices`) `POST /v1/subscription_items`, `POST
  /v1/subscription_items/:id` (price), both sending `customer.subscription.updated`; a new item can be put first (`POST /mock/subscription-items/order {first: 'new' | 'old'}`);
  a second item of one meter is accepted, as Stripe does, so that a test can catch it;
- `GET /v1/billing/meters`, `POST /v1/billing/meter_events` (unknown customer, no active meter, bad value or
  a timestamp outside 35 days / 5 minutes: 400), `GET /v1/billing/meters/:id/event_summaries`;
- a repeated identifier within 24 hours adds nothing: answered as if taken (default) or refused with 400
  `duplicate_meter_event` (`POST /mock/meter-events/config {duplicate: 'drop' | 'refuse'}`);
- `POST /mock/meter-events/fail {customer?, mode: 'before' | 'after', times}`: a 500 before the event is
  kept, or after it is kept (an answer that got lost); `POST /mock/meter-events/forget`: every identifier
  is forgotten, as after 24 hours;
- `GET /mock/meter-events`: every event kept, and the number of repeats dropped.

## 5. The job (T06DS02a): `packages/server/src/billing/meter-job.ts`

`meterReportJob(opts)` and `runMeterReport(budget, opts)`; options `now`, `clock`, `platform`, `stripe`, `memory`,
`pageSize` (default 200). Never throws because of Stripe.

**When it runs.** The cron route calls every job for every tenant within one budget of 20 s, of which the
queue's drain may have taken 12 s. So the job takes a small slice, once per cron call:

| Constant | Value | Rule |
| --- | --- | --- |
| `METER_LOOK_EVERY_MS` | 50,000 | A process looks at the cursors at most this often. Before it nothing is read. Beside the time of the look its memory holds only the ids of the meter and the prices the open pass found, for an hour at most (T06DR01 review) |
| `METER_MIN_BUDGET_MS` | 6,000 | Less left: the slice does not start, and the look is not used up |
| `METER_SLICE_MS` | 5,000 | The most one slice takes |
| `METER_CALL_MS` | 4,000 | Checked before **each** Stripe call: with less budget left, or the slice used up, no call starts and the slice ends. Also the longest one call is waited for: then the tenant is passed over (`meter.failed`, `call_timeout`), and what still arrives is as an event whose answer got lost (T06DR02) |
| Stripe timeout | 3,000, and the client's one repeat after a closed connection | The repeat counts in the 4,000. So a slice overruns its 5 s by at most one call and never the cron call |
| `METER_EVERY_MS` | 3,600,000 | A pass begins at most this often |

**Cursors.** `billing.meter`: the start of the last pass. `billing.meter.after`: empty = no pass is open; otherwise the
last finished tenant (the zero uuid at the start). A look that finds it set goes on from there, whichever
process began the pass and whatever the hour; one that finds it empty begins a pass when the hour is over:
it writes both cursors. Every look that works on a pass, also one that goes on with it, calls `meter_open()`
first; in the last hour of a UTC month (by `clock`) every look does, a pass due or not, because the month is billed
by the allowance noted last. (Since T06DR03 a change of the limits is noted when it is made; the looks note the growth of
the use, trials that ended by the clock, and the first row of a month.) `after` is written **after each tenant**, so a killed process
loses at most one tenant's place, never its amount. The pass ends, and `after` is emptied, on an **empty** page,
never on a short one.

**Work.** `meter_due(pageSize, after)` page by page. No due row in the pass: no Stripe call. First row that needs
Stripe: `findMeter('ai_tokens')`; none: `meter.no_meter` once, the pass ends, nothing claimed. The ids of
the meter and of the prices found are kept for the pass, and for an hour at most (a pass that a slow Stripe keeps
open for longer asks again); what is missing is asked for again in the next slice. A
slice that ends without finishing a tenant logs `meter.slow` with the tenant it stands at. Each row, the
previous month's first:

1. **Settle** a pending total (section 2). It needs no price and no item: the item was there when it was claimed.
2. **Item.** Needed when target > `reported` or `item_known` is false. Price `<plan_key>.ai`, looked up once a slice
   per key: none: `meter.no_price`; another meter: `meter.wrong_meter`; both once a slice per plan, rows skipped.
   A price of another interval than the seats': `meter.wrong_interval` with the tenant, the row skipped.
   For a row that is not `live`, an item that is there is kept with its price (`keep`), whatever the price
   lookup says, so a past month is never lost to, or rated by, a newer plan. `live` rows then
   `meter_item_noted`. So the item stands before the allowance is passed, and once it is known a tenant
   below its allowance costs no Stripe call.
3. **Report** when target > `reported` as it is now: `meter_claim(target)`, send, `meter_reported`. Value and
   identifier come from the claim's answer, never from the row; the customer is the one the claim answers.

At most two events a row and pass. One tenant's failure is logged (`meter.failed`, `meter.wrong_customer`,
`meter.unresolved`, with tenant id and error code, no amount, no customer id) and the next tenant follows. A
failing database function is thrown to the cron route, as in `advance-job.ts`. `now` only spaces looks and
passes; the event's timestamp comes from `clock` (default real time). In `jobs` of `cron.ts` directly after
`billingAdvanceJob()`; `fxFetchJob()` stays last.

## 6. The lifted stop (T06DS02b)

`FAIR_USE.aiOverage = { key: 'ai.overage', default: 0 }`, `fairUseOf(...).aiOverage: 0 | 1`.

**Billed beyond** holds for `ai.tokens_month` of a tenant with an allowance, `ai.overage` = 1, billing state
`active` **and a current subscription the job can report for** (`meter_subscribed(tenantId)`: exactly when `meter_due`
could list the tenant; T06DR02, before: any current subscription with seats). A tenant whose
subscription ended is `active` for `billing_state` and keeps its plan; without the last condition it would use
AI without limit and without a bill. The subscription is read only when the first three hold and, for a
refusal, only when the limit is reached.

`quota.ts` is loaded where nothing of `billing/` may be (the portal's rule): so `QuotaContext` gains an optional
`billedBeyond?: () => Promise<boolean>`, asked by `quotaRefusal` only at the limit of `ai.tokens_month`, before the
mode; true: answer null and do not count `over.ai.tokens_month`. A caller that gives none is refused as today.
The check itself is `billedBeyondOf(...)` in `packages/server/src/billing/beyond.ts`; `rpc.ts` and `procedures/limits.ts` hand
it in, with the `billing` state the request already holds (`TenantState`).

## 7. Decisions (T06DS01a writes 1 to 10 as `- T06D plan:` lines at the end of `docs/DECISIONS.md`)

1. The pending total is stored before the event is sent (section 2.1); design 3.4 and 4.4 lost use that grew
   between a crash and the next run.
2. Columns and functions beyond the design: section 3. `meter_due` has `p_after`, so failing tenants cannot hide the
   others. It also lists rows with a pending total, stopped rows and rows without a known item, which narrows
   the "only when" of Q6.49: each was within its conditions when it was noted or claimed.
3. After 23 hours Stripe's own sum decides (section 2.4).
4. Month end: the previous month stays due until reported, by the allowance and at the plan noted while it ran. A
   plan change, or `ai.overage` switched on later, never bills a past month anew.
5. Allowance changed during the month: the use so far is noted by the old limits and by the new ones in the
   transaction of the change (T06DR03), so every token is judged by the limits it was made under; no total is claimed above what the limits in force at the claim allow. Lowered: only use made
   after it is billed; what was owed stays owed. Raised: counts at once; what was reported stays, nothing is
   credited. Raised again after it was lowered: the use made inside the old allowance fills the new one first, so the
   round gives no use away. (T06DR01, and its review)
6. Overage ends during the month (plan change, limit removed): the use up to that moment is
   still billed (T06DR03; before: up to the last hourly pass), later use is not, also not when overage comes back in the same month: what was used in
   between is exempt and takes nothing of the allowance. The same holds for the use of the month before overage is
   switched on. (T06DR01)
7. `restricted`: nothing is sent (Q6.49), a pending total included. It is reported when the tenant is active or
   past due again, in that month or the next one; after that it is not billed.
8. Two runs at once are harmless: the claim gives both the same amount and identifier. The cursors only save work.
9. A subscription has one item per meter, added before the tenant passes its allowance; a plan change swaps its price.
   The price has the interval of the seat price, or the item is refused. (T06DR02)
10. Q6.52 is narrowed: the stop is lifted, and `billedBeyond` true, only with a current subscription too, one with a
    customer and a subscription id at Stripe. (T06DR02)
11. The measurement is recorded as `KM1-T06D`: `KM1` is taken by T14P and TS9M (`autobuild/COORDINATION.md` section 7).
    (T06DS03 writes this line.)

**What cannot be guaranteed** (7.9 in the briefs; each point goes into the RUNBOOK with its letter):

- (a) An event that arrives after Stripe finalised the invoice of its period is in Stripe's sum and on no invoice: set
  the grace period to 72 hours.
- (b) Use older than the previous month, when the job stood still for a whole month, is not billed.
- (c) Stripe checks events after taking them; one it later rejects counts as reported here
  (`v1.billing.meter.error_report_triggered` tells).
- (d) Section 2.4 relies on the summary showing an event within a day.
- (e) Use of a period that ended before the metered item existed, and with classic billing mode any use before the
  item was added or its price swapped, is on no invoice. The item is added at the first pass after overage is
  switched on, so this needs a tenant that passes its allowance within that hour, or a price made later.
- (f) A tenant with a subscription and `ai.overage` = 1 but no `<plan>.ai` price, or one of another interval than its
  seats, is not stopped and not billed; `meter.no_price` or `meter.wrong_interval` says so every hour. The same without
  a usable meter, for every tenant (`meter.no_meter`).
- (g) Use of a trial is never billed and takes nothing of the allowance; neither does the use between the end of
  the trial and the next pass (up to an hour). (T06DR01)
- (h) A change of the limits counts from its own moment, also in the last minutes of a month and while cron stands
  still. Only a trial that ends by the clock waits for the next look (g). Use is judged when it is stored, at the end of the request that made it: a request under way while the limits
  change counts as made after the change. (T06DR03; before, a change after a month's last look did not count for it.)
- (i) After a restore of the platform database `reported` and `pending` are older than what Stripe holds: before cron runs
  again, `reported` must be set from Stripe's sum (RUNBOOK), or use is lost or billed twice.
- (j) Seats of a subscription with a metered item are changed in the app: Stripe's portal does not offer it.
- (k) A tenant whose overage is switched on is billed only for use after that moment, a new one from its first token
  (T06DR03). Two cases still wait for a look: a tenant that had overage before migration 0670 has no row until the
  first one, and its use of that month until then is free; so is the use of a month after one in which it was not
  billable to its end and in which nothing changed since (a trial that ended by the clock). And when no look ran in a
  whole month and no limit changed, there is no row of it: the use of the next month until the first look is free. A
  raise takes what is owed and not yet reported into its room, also when it lasts a moment only: in one month that
  gives at most the highest allowance the tenant had. (T06DR01, T06DR03)
- (l) Use that is on no invoice yet when a tenant is deleted is dropped: Stripe discards it, and no last invoice is asked
  for (no surprise charge). (T06DR02)
- (m) With a yearly plan the use is invoiced once a year, with the seats' renewal; monthly invoices of the use beside
  yearly seats are not supported. (T06DR02)
- (n) Seats, plan and period are read from the first item that is not metered: a second licensed item put there by hand,
  or none, makes them wrong. (T06DR02)

## 8. Every build step

- **Gate:** the step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and the line
  `Verify: exit 0` in the builder's report. Write that line, alone on its line, only after a full `pnpm verify` (in
  the background, over 15 minutes, nothing else running in the container) ended with exit 0; give its time and test counts.
- **Red outside the track:** a finding `T06D-F<n>` in `autobuild/FINDINGS.md` (file, test, passes alone or not; this one
  file under `autobuild/` is allowed to you by this brief), rebuild the local test database, run again. After a third
  red full run in a row, each only in tests outside the track: `STATUS: BLOCKED`, a line `Verify: red three times, outside
  the track` and the test names; the track session decides and goes on. Never write `Verify: exit 0` for a
  red run. No limit is raised, no test changed for it.
- **Reviewers. This replaces reviewer rule 4:** run the step's tests and the three `--only` phases. A full `pnpm verify`
  only when you changed product code, a migration or a shared file; then your report has the line `Verify: exit 0`.
  Otherwise it has `Verify: not needed, <why>`. One of the two lines stands alone on its line in every review
  report; the gate looks for it.
- The test database is shared by files running in parallel: `docs/HOWTO.md`, "Write a test that runs beside
  the whole suite". `meter_open` and `meter_due` see every tenant, so a test works in a rolled-back
  transaction or narrows the platform to its own tenants, as `packages/server/test/billing/advance-support.ts`.
- No screen (builder rule 16). Rule 14: nothing here is generic beyond the installed `stripe` package. Report
  line `Rule 14:`.
- Before the first command: `pg_ctlcluster 16 main start`. Stop what you start.
