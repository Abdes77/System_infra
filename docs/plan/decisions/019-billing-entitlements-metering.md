# 019. Billing, plans, entitlements, metering and non-payment

**Status (7 December 2026): Superseded in part.** Stripe with Stripe Tax, plans and entitlements as the platform's own data, and the single state machine hold. The owner's decisions (`docs/REQUIREMENTS.md` sections 1 and 9) replace four things, and the body below has been corrected for them: normal signup takes a card and starts the paid plan at once, and free trials are offered only sometimes, by staff, who set the length and whether a card is needed; non-payment runs in stages (an alert to the person responsible for payment, restricted access after a grace period of 14 days by default, access shut except the payment page after 30 days by default) and never deletes data; the public API and webhooks are on higher plans only; the owner's company, in Sweden, is the legal seller and Stripe Tax calculates the tax. At launch there is one paid plan, priced per seat, with the builder and all six tenant extras (`docs/REQUIREMENTS.md` section 14, C1; `docs/DECISIONS.md`, `OWNER:` lines). Which features each plan and tier holds is not fixed: plans and features are data, and the owner defines the tiers precisely later (C6). Built (`docs/ARCHITECTURE.md` §12; R1, R3, R18, R19, R47): Stripe Checkout signup with one per-seat price, provisioning on the paid webhook, plans, features, limits and per-tenant overrides, seat limits, usage counters per tenant and day, and a non-payment lock that, after the grace period (changeable per tenant), closes the workspace except the payment page; only the person responsible for payment sees the alert, and Stripe sends the reminder emails. Not built yet: the restricted stage, which is a launch item, built before the first paying customer (`docs/HUMAN_TODO.md` item 1.8; `docs/plan/ROADMAP.md`, "Before the first paying customer"): from day 14 by default everyone can still open, read, search and export their data and every change is refused, and from day 30 by default the workspace is shut except the payment page. Roadmap group F16 keeps trials, self-service plan changes, the owner's own reminders and per-tenant stage settings (the stages, their timings and which features stay on in the read-only stage). The split between control plane and cells described below is S7; the MVP is one deployment. Stripe Tax is not yet switched on in the code: the Checkout session asks Stripe for no tax calculation (`packages/server/src/billing/checkout.ts`); switching it on is launch item 1.9 (`docs/HUMAN_TODO.md`). The states are six, not the five this record first had: its single `suspended` state is split into `restricted` (read-only) and `shut` (only the payment page), as the stages of `docs/REQUIREMENTS.md` section 9 and `docs/plan/DATA_MODEL.md` have them; the built code keeps no list of states, only a non-payment clock and a lock flag (`tenant_runtime` in `docs/contracts/tenancy.md`).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** medium. Stripe sits behind an interface; plans and entitlements are the platform's own data. Moving existing subscriptions to another provider is possible but laborious.
- **Covers:** billing, plans, entitlements, feature flags, seat and usage metering, non-payment rules, automatic provisioning for tier 1, tax on the owner's own subscriptions.

## In plain language

**Stripe fits, and is the cheapest of the options checked.** Stripe takes the payments, runs the subscriptions and renewals, retries failed cards, calculates tax and hosts the pages where a customer pays and manages their card. The platform keeps its own record of *what each plan includes* and *what state each tenant is in*, and applies the owner's non-payment rules itself. Stripe is told who should be charged what; it is never asked "is this tenant allowed to use feature X".

Every tenant is at all times in exactly **one of six states**: on trial, active, payment overdue, restricted (read-only), shut (only the payment page), or closed. One table below says what each state allows and what moves a tenant from one to the next. A new customer normally pays by card at signup and gets a working app at once. A free trial is offered only when staff decide (for a campaign, a plan or one prospect); staff set its length and whether a card is needed (`docs/REQUIREMENTS.md` section 9).

One consequence, accepted by the owner: with Stripe in its normal form, **the owner's company is legally the seller** and is therefore responsible for registering for and filing VAT and sales tax. Stripe calculates and collects the tax but does not take over that duty unless a more expensive option is used. The owner decided to sell this way, from Sweden, with Stripe Tax (`docs/REQUIREMENTS.md` section 1).

## Options considered (list prices checked 5 December 2026)

| Option | Cost on $250,000/month of subscriptions | Who is liable for tax | Finding |
| --- | --- | --- | --- |
| **Stripe Payments + Billing + Tax** | about 3.8–4.2 % (US prices; about 2.8 % for an EU account on standard European cards) | The owner | Billing 0.7 % of volume; Tax 0.5 % per transaction where registered; includes subscriptions, seats, trials, proration, usage meters, retries, reminders, customer portal. https://stripe.com/billing/pricing , https://stripe.com/tax/pricing , https://stripe.com/pricing |
| Stripe Managed Payments (Stripe as merchant of record, the legal seller) | about 7.2 % | Stripe | Generally available since April 2026; +3.5 % per transaction; business SaaS is eligible; but Checkout-only, no one-off invoices, customers see "Sold through Link" on statements; invoicing support in private preview with general availability planned for Q1 2027. https://docs.stripe.com/payments/managed-payments , https://stripe.com/roadmap.md |
| Paddle (merchant of record) | about 5.2 % | Paddle | 5 % + $0.50; B2B invoicing; usage-based billing still early access. https://www.paddle.com/pricing |
| Lemon Squeezy | — | — | Closed to sign-ups, shuts down 31 March 2027. https://www.lemonsqueezy.com/pricing |
| A subscription layer on top (Chargebee, Recurly, Orb, Lago) | +0.6–0.9 % | The owner | Adds a vendor without removing one. Not needed. |

## Decision

### What Stripe does

- **Payments, subscriptions, renewals, proration, trials.** One Stripe customer per tenant; one subscription with a per-seat item and optional metered items.
- **Checkout** (Stripe's hosted payment page) for tier-1 self-service signup, and the **Customer Portal** for cards, invoices and plan changes. No card data touches the platform.
- **Smart Retries and reminder emails** as the first line of dunning (chasing failed payments).
- **Stripe Tax (Basic)** to calculate and collect VAT and sales tax on the owner's subscriptions, including EU VAT-number validation and reverse charge.
- **Meters** for usage-priced items (for example AI usage beyond the plan's allowance).

### What the platform owns

- **Plans, features and limits** (`plan`, `feature`, `plan_feature`) and per-tenant overrides. An *entitlement* is the answer to "may this tenant use this, and how much". Entitlements gate packages, pages, blocks, seats, storage, AI allowance, email volume, custom domains, SSO, connectors to outside systems and the builder. Which plan or tier holds which feature is data that staff assign; the builder and connectors on tier 2 and above is the starting assignment, changeable without code, and the owner defines the tiers precisely later (`docs/REQUIREMENTS.md` section 14, C6). **The public API (API keys) and webhooks are on higher plans only** (`docs/REQUIREMENTS.md` section 9); on those plans, the plan sets how many keys and endpoints, and how many calls and deliveries per minute and per month. The platform's own apps use the same API, not limited by plan. Keys and webhooks are roadmap group F6. Stripe's own guidance is to persist entitlements internally (https://docs.stripe.com/billing/entitlements).
- **Feature flags** for gradual release are the same mechanism with a different purpose: a feature key switched on for a set of tenants. No separate flag vendor.
- **Metering** (next section).
- **The state of each tenant** (the section after that), driven by Stripe webhooks (signed, idempotent, replay-safe) and by the owner's policy.

### Metering, and how plan changes reach the cells

The control plane (which knows plans and bills) and the cells (which serve tenants) do not share a database login in either direction (decision 006). They talk through authenticated internal calls.

**Usage, from cell to control plane.**

- Each cell writes `usage_event` rows in its own database as work happens: API calls (counted per minute), stored bytes, seats in use, emails, workflow runs, PDF renders, AI tokens.
- A job in the cell sums them per tenant, metric and day and **pushes the totals to the control plane at least hourly** (decision 004; this record first said once a day) through an authenticated internal call. The control plane stores them in `usage_daily`. Each push is labelled with cell, tenant, metric and day, so a repeated push replaces the same figure and can never count twice.
- For metrics with a **hard limit** (seats, storage, AI allowance, email volume, API calls), the cell also pushes running counters every few minutes, so the admin app's dashboards and "you have used 80 %" notices are nearly current.
- **Limits are enforced inside the cell,** from the cell's own counters and its own copy of the tenant's entitlements. No request waits on the control plane, and limits keep working if the control plane is down.
- Only billable metrics are forwarded to Stripe, by the control plane.

**Plans, entitlements and state, from control plane to cell.**

- When a tenant's plan, an entitlement override or its state changes, the control plane calls the tenant's cell, which updates the snapshot in `tenant_runtime`. The call is authenticated, repeat-safe, and placed on a retry queue until the cell confirms.
- **A change takes effect within 60 seconds at most.** That bound covers the call, a retry, and the short time API processes keep a tenant's snapshot in memory. A suspension is therefore not instantaneous: a tenant can keep working for up to a minute after the decision.
- If the control plane cannot reach a cell, the cell carries on with the last state it was given; the admin app shows the pending change as "not yet applied" and alerts staff if it stays pending.

### The six states of a tenant

There is one state machine. Trial, payment problems and closure are positions in it, not separate mechanisms.

| State | How a tenant enters it | What works |
| --- | --- | --- |
| `trialing` | Signup with a trial that staff offered. The tenant is created immediately; staff set the length and whether a card is needed. | Everything in the chosen plan, within trial limits: no email to outside recipients (decision 020), no custom domain, reduced API, storage and AI allowances. |
| `active` | A payment method is added and the first payment succeeds; or a later overdue payment is settled. | Everything in the plan. |
| `past_due` | A renewal payment fails. | Everything still works. Only the person responsible for payment sees an alert at login, and gets emails. |
| `restricted` | (a) The trial ends with no payment method, or (b) a payment is still unpaid when the grace period ends (default 14 days). | **Read-only:** everyone can sign in, open, read, search and export their data; every change is refused, and only the features staff choose keep working (a setting of F16; at launch, none). The person responsible for payment sees the pay button, the API returns a clear error for blocked calls, and scheduled automations pause. |
| `shut` | A payment is still unpaid 30 days after it failed (default). | Access is shut completely, except the payment page for the person responsible for payment. The data is kept. |
| `closed` | Staff close it, or a trial that nobody paid for ends. (A tenant that cancels is `shut` from its last paid day on, not `closed`, since track TUI26.) **Non-payment alone never closes a tenant and never deletes data** (`docs/REQUIREMENTS.md` section 9). | Nothing. Sign-in is refused. The tenant's data is deleted on the schedule in `docs/plan/DATA_MODEL.md` section 8 (for a customer 90 days after the closing or the last paid day, whichever is later; for a trial that never paid 30 days after the closing, as the owner decided, `docs/REQUIREMENTS.md` section 9, B4). |

Movements: `trialing → active` or `trialing → restricted`; `active → past_due → restricted → shut`; back to `active` from `past_due`, `restricted` or `shut` as soon as payment succeeds; a trial that ended without payment goes from `restricted` to `closed` after 30 days; `active → shut` on the last paid day of a tenant that cancelled, and back when it subscribes again; and `closed` from any state, by staff. `closed` is final once deletion has run; before that, staff can reopen it.

**Staff override.** Staff can hold a tenant in a state until a date (extend a trial, extend the grace period, lift a suspension, postpone closure) or assign a different policy to a tenant. An override always has an expiry and a reason, and is audited. When it expires the normal rules resume.

### Non-payment timeline

A `billing_policy` (a default, with per-tenant overrides) defines the timeline. Default:

| Day | What happens |
| --- | --- |
| 0 | Payment fails. Stripe retries automatically. State: `past_due`. First email to the person responsible for payment. |
| 0 onward | An alert at login, shown **only to the person responsible for payment**. Other employees see nothing. |
| 3, 7, 12 | Reminder emails to that person (in the MVP, Stripe's own reminder emails). |
| 14 | State: `restricted`, read-only, as described above. |
| 30 | State: `shut`: access shut completely, except the payment page for the person responsible for payment. |
| Any day | Paying restores access. The data is kept throughout; nothing is closed or deleted for non-payment. |

A trial that ends without a payment method follows the same clock from its last day: `restricted` (read-only) for 30 days, then `closed` (the owner's decision, `docs/REQUIREMENTS.md` section 14, C9; staff can extend it).

The check is one comparison in the request path against the snapshot in `tenant_runtime`, so it costs nothing. How long data, logs and backups are kept in each case is stated once, in `docs/plan/DATA_MODEL.md` section 8, and not repeated here.

### Automatic onboarding for tier 1

In the MVP (R1, K5): the visitor signs in with an emailed code on `app.<domain>`, chooses a name, a subdomain and a number of seats, and pays in Stripe Checkout; the paid webhook provisions the tenant from the CRM template, and the workspace opens within seconds (3.4 s end to end with mocked payment). With a trial that staff offer (F16), the flow is the one below.

Signup form → email address confirmed → a provisioning job creates the tenant in state `trialing`, places it in a cell, applies the chosen template at its current version, creates the first admin and sends the welcome email. No staff member and no payment is involved. The job is a sequence of repeat-safe steps; if any step fails it retries, and staff see a stuck provisioning in the admin app. Target: under one minute from confirming the email address to first login.

When the customer decides to continue, at any point in the trial or after it, they choose a plan and are sent to Stripe Checkout. On the `checkout.session.completed` event the control plane creates the subscription mirror, sets the state to `active` and lifts the trial limits, which reach the cell within the 60 seconds described above.

A trial without a card is the obvious target for abuse. The safeguards: the email address must be confirmed before anything is created; signups are rate-limited and bot-checked at the edge; trial tenants cannot send email to outside recipients, cannot connect a custom domain and have low API, storage and AI allowances; and trial tenants that never become active are closed and deleted on the schedule above. The owner decided that normal signup takes a card and that trials are offered sometimes, by staff (`docs/REQUIREMENTS.md` section 9); the state machine is the same either way, only the entry point of `active` moves.

### Tax on the owner's own subscriptions

Stripe Tax Basic to start. The owner's company is in Sweden and is the legal seller (`docs/REQUIREMENTS.md` section 1). It must register where required (Swedish VAT, EU One-Stop-Shop if selling to EU consumers, US states once thresholds are crossed) and file, using an accountant or Stripe's Tax Complete tier ($90–$1,500/month including registrations and filings). The tax settings are `docs/HUMAN_TODO.md` item 12.2.

## Consequences

- Lowest fees of the options; full control of the customer relationship and of invoices.
- The owner carries tax registration and filing. This is organisational work, not software.
- Because tier-1 subscriptions are created in Stripe Checkout, a later move to Stripe Managed Payments stays open.
- A plan change or a suspension reaches a tenant's users up to 60 seconds after it is decided, and usage figures in the admin app are a few minutes old (a day old for non-limited metrics). Both are accepted in exchange for cells that keep working, and keep enforcing limits, when the control plane is unreachable.
- A card-less trial, when staff offer one, means some signups are abusive or idle. Trial limits keep their cost and their reach small.
- Stripe must be available in the country where the owner's company is incorporated (46 countries, including all of the EU, the US and Canada; not, for example, Turkey or most of Africa). https://stripe.com/global Sweden is served.

## When to revisit

- The owner does not want to handle tax filings at all: move to Stripe Managed Payments once its invoicing support is generally available, accepting about 3.5 points of extra fees.
- Enterprise deals need quotes, purchase orders and bank transfers in volume: Stripe Invoicing covers this; reassess if it does not.
- The owner's company is in a country Stripe does not serve: Paddle is the fallback.
