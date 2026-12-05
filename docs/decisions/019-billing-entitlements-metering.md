# 019. Billing, plans, entitlements, metering and non-payment

- **Status:** accepted, 5 December 2026
- **Reversibility:** medium. Stripe sits behind an interface; plans and entitlements are the platform's own data. Moving existing subscriptions to another provider is possible but laborious.
- **Covers:** billing, plans, entitlements, feature flags, seat and usage metering, non-payment rules, automatic provisioning for tier 1, tax on the owner's own subscriptions.

## In plain language

**Stripe fits, and is the cheapest of the options checked.** Stripe takes the payments, runs the subscriptions and renewals, retries failed cards, calculates tax and hosts the pages where a customer pays and manages their card. The platform keeps its own record of *what each plan includes* and *what state each tenant is in*, and applies the owner's non-payment rules itself. Stripe is told who should be charged what; it is never asked "is this tenant allowed to use feature X".

One caveat needs the owner's attention: with Stripe in its normal form, **the owner's company is legally the seller** and is therefore responsible for registering for and filing VAT and sales tax. Stripe calculates and collects the tax but does not take over that duty unless a more expensive option is used.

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

- **Plans, features and limits** (`plan`, `feature`, `plan_feature`) and per-tenant overrides. An *entitlement* is the answer to "may this tenant use this, and how much". Entitlements gate packages, pages, blocks, API rate limits, seats, storage, AI allowance, custom domains, SSO and the builder (tier 2). Stripe's own guidance is to persist entitlements internally (https://docs.stripe.com/billing/entitlements).
- **Feature flags** for gradual release are the same mechanism with a different purpose: a feature key switched on for a set of tenants. No separate flag vendor.
- **Metering.** The cells' workers count API calls, storage, seats, emails, workflow runs and AI tokens per tenant per day into `usage_daily`. The admin app reads this; only billable metrics are forwarded to Stripe.
- **Billing state per tenant**, driven by Stripe webhooks (signed, idempotent, replay-safe) and by the owner's policy.

### Non-payment rules

A `billing_policy` (a default, with per-tenant overrides) defines the timeline. Default:

| Day | What happens |
| --- | --- |
| 0 | Payment fails. Stripe retries automatically. State: *past due*. Email to the billing contact. |
| 0 onward | A banner at login, shown **only to members flagged as billing contact**. Other employees see nothing. |
| 3, 7, 12 | Reminder emails to the billing contact. |
| 14 | State: *suspended*. Everyone can still sign in but sees a neutral "account on hold, contact your administrator" screen; billing contacts see the pay button. Data is kept, the API returns a clear error, scheduled automations pause. |
| 44 | Staff are alerted to decide on closure. Nothing is deleted automatically. |

Staff can extend the grace period, lift a suspension until a date, or assign a different policy to a tenant. Every override is audited. The check is one line in the request path reading `tenant_runtime`, so it costs nothing.

### Automatic onboarding for tier 1

Signup form → Stripe Checkout → on the `checkout.session.completed` event a provisioning job creates the tenant, places it in a cell, applies the chosen template at its current version, creates the first admin, sends the welcome email. The job is a sequence of idempotent steps; if any step fails it retries, and staff see a stuck provisioning in the admin app. Target: under one minute from payment to first login.

### Tax on the owner's own subscriptions

Stripe Tax Basic to start. The owner must register where required (their home VAT, EU One-Stop-Shop if selling to EU consumers, US states once thresholds are crossed) and file, using an accountant or Stripe's Tax Complete tier ($90–$1,500/month including registrations and filings). See `OPEN_QUESTIONS.md`.

## Consequences

- Lowest fees of the options; full control of the customer relationship and of invoices.
- The owner carries tax registration and filing. This is organisational work, not software.
- Because tier-1 subscriptions are created in Stripe Checkout, a later move to Stripe Managed Payments stays open.
- Stripe must be available in the country where the owner's company is incorporated (46 countries, including all of the EU, the US and Canada; not, for example, Turkey or most of Africa). https://stripe.com/global

## When to revisit

- The owner does not want to handle tax filings at all: move to Stripe Managed Payments once its invoicing support is generally available, accepting about 3.5 points of extra fees.
- Enterprise deals need quotes, purchase orders and bank transfers in volume: Stripe Invoicing covers this; reassess if it does not.
- The owner's company is in a country Stripe does not serve: Paddle is the fallback.
