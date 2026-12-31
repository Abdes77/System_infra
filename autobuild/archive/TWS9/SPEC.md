# Spec of track TWS9: payments by a tenant's own customers

Part 45 (`docs/design/part-45.md`, sections 2 (D13), 4, 8, 13). A tenant takes money from its own customers through its own Stripe account, connected to the platform's. The tenant is the seller; no money and no card number passes the owner's company. Nothing of this exists in the repository or on another chain's board.

Step ids are `TWS9S01` and so on; requirement ids `Q45.<n>`. Migrations 4530 to 4534. Feature key `payments.tenant`. Branch `claude/final-build-tws9`.
Needs: TWS18 and TWS1 in `main` (`countDoor`; the addresses of the tenant's sites). Steps S01 to S03 touch neither and may start before (`claim --early`); S04 on needs both. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- `packages/server/src/billing/webhook.ts`: `verifiedEvent(request, deps)` checks Stripe's signature. Reuse the check only: `onBillingEvent` notes an event as seen **before** working it off, so a failure loses it.
- Stripe's documents (read 22 December 2026): direct charges with the `Stripe-Account` header and Stripe's own Checkout page make the connected account the seller; disputes and, with Stripe-handled pricing, fees are the connected
  account's; events of connected accounts carry `account`; new integrations are advised to use Accounts v2, some functions still need v1. If a dispute cannot be collected, liability follows `losses_collector`: set it to Stripe and check the answer.
- Outgoing calls through `egress`; keys in the environment: `STRIPE_CONNECT_SECRET_KEY`, `STRIPE_CONNECT_WEBHOOK_SECRET`. Without them a stand-in works and the feature says so.
- Part 15 will post invoices and record payments against them. This track records what Stripe did and offers an event; it posts nothing in the books.

The contract for callers:

```ts
export interface PaymentPurpose { key: string; paid(tx: TenantWriteTx, p: PaymentRow): Promise<void>; waiting(tx: TenantWriteTx, p: PaymentRow): Promise<void>;   // a method that pays later
  expired(tx: TenantWriteTx, p: PaymentRow): Promise<void>;
  refunded(tx: TenantWriteTx, p: PaymentRow, amountMinor: number): Promise<void>; disputed(tx: TenantWriteTx, p: PaymentRow): Promise<void>;   // p.dispute: 'open' | 'won' | 'lost'
  differs(tx: TenantWriteTx, p: PaymentRow): Promise<void> }                                       // paid, but not our sum: p.received_minor
export function definePaymentPurpose(p: PaymentPurpose): PaymentPurpose;
export function preparePayment(tx: TenantWriteTx, input: { purpose: string; referenceId: string; commandId: string; currency: string;
  lines: { name: string; quantity: number; unitMinor: number; kind: 'item' | 'delivery' }[]; email: string | null; automaticTax: boolean; successUrl: string; cancelUrl: string }): Promise<{ ok: true; paymentId: string; payUrl: string } | { ok: false; code: 'account_not_ready' | 'tenant_restricted' | 'pay_key_missing' }>;   // all prices with tax inside
export function acceptPayment(db: TenantDb, actor: Actor, input: { paymentId: string; commandId: string }): Promise<PaymentRow>;   // from differs to paid
export function refundPayment(db: TenantDb, actor: Actor, input: { paymentId: string; amountMinor: number; commandId: string }): Promise<PaymentRow>;
```

## Rules that hold for every step

- The tenant comes from the host, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`;
  ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in
  `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a Drizzle definition, a row factory, its line in
  `client-role.extras.json`, and the restore kind of design section 4. The app's role gets every right on a new table by default: what it
  must not do is refused by a trigger (pattern: `tenant_fn.records_legacy_guard`, `0250`), because `docs/contracts/tenancy.md` 1.5 forbids the
  app's role any call into `tenant_fn` and any grant on single columns. `apps/site` runs with the role `client`, like `apps/portal`. Migrations are additive and use this track's numbers only.
- **What a stranger causes leaves only ids and codes in the audit row and in the event**: never an answer, a name, an e-mail address, a phone number, a landing or
  referring address, a visitor's id or a token. Audit rows cannot be deleted (`docs/contracts/tenancy.md` 5.3) and are kept seven years, so what stands there cannot be erased.
- Jobs: `defineJob`, `enqueueJob(tx, job, payload)` inside the change that causes them, `ctx.idempotencyKey`. A job may be
  killed at any point and may run twice.
- Built-in text comes from the catalog; a missing environment variable switches the feature off and says so, it never stops an app.
- A list several tracks add to (parts, routes, features, jobs, tables, AI tasks) gets one line, in the order of the key.
- `packages/config/src/features.ts`: new keys start off. An API procedure names its feature key.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q45.901 Accounts.** Platform 4530 `platform.payment_accounts`: `account_id` primary key, `tenant_id`, `provider`, `state` (`open`, `ready`, `limited`, `closed`), `updated_at`; at most one row a tenant that is not `closed` (a unique index); a closed one stays, so that late events and old payments still find their tenant; reached through `platform_api.payment_account_*` only.
- **Q45.902 Connecting.** `payments.account.get|connect|disconnect` (feature `payments.tenant`, grant `customize`; `connect` needs a fresh sign-in): **the platform creates the account for the tenant first** (idempotency key from the tenant and the number of its accounts) **and stores its id, and only then asks for the link** to Stripe's pages, which collect everything. So nothing that comes back from Stripe or the browser decides whose account it is: the return address carries no id, and the state is read from Stripe for the stored id.
  An existing account cannot be brought along by its id. `ready` only if Stripe says it may take payments and pay out. An account is never moved to another tenant.
- **Q45.903 Payments.** Tenant 4531 `tenant.payments`: `id`, `purpose`, `reference_id`, `command_id` (unique with the tenant), `account_id`, `amount_minor`, `currency`, `lines jsonb` (name, quantity, unit price, kind), `email`, `automatic_tax`, `success_url`, `cancel_url`,
  `pay_token_hash` (unique with the tenant), `pay_until`, `state` (`started`, `waiting`, `paid`, `expired`, `differs`, `partly_refunded`, `refunded`), `dispute` (null, `open`, `won`, `lost`), `received_minor`, `refunded_minor` (default 0; a check keeps it between 0 and `received_minor`), `session_id`, `intent_id`, `created_at`, `paid_at`;
  4532 `tenant.payment_events`: primary key `(tenant_id, event_id)`, `type`, `payment_id`, `at`. `email` is emptied with the order it belongs to (`eraseSitePerson`).
- **Q45.904 Starting.** `preparePayment(tx, input)` (below) writes the row inside the caller's own change and calls nobody. It answers with an address on **the tenant's own workspace host** of the client app, `https://<subdomain>.<tenant domain>/api/pay/<token>` (made as `tenantOrigin(tenantId)` in `packages/server/src/domain.ts` does). **The token** is an HMAC over the tenant and the payment's id with a key derived (HKDF) from `SITES_SIGNING_KEY` under the label `erp.site_pay/v1`, the pattern of `KEY_INFO` in `auth/signin-step.ts`; tickets and the basket have labels of their own, so none passes for another. Only its hash is stored, and the client app needs no key, since it compares hashes. So a repeated call with the same `commandId` finds the row and answers with the **same** `payUrl`: a buyer whose first answer was lost goes on with the same order. That repeat is answered **before** the account, the billing stage or anything else is looked at. Only the project `site` has the key: another caller gets `pay_key_missing` and cannot start a payment yet; a later part that needs it (invoices) gives its project a key and says which it used. The host names the tenant, as for every other
  request of the client app; the row is then read by `pay_token_hash` through `getTenantDb` of that tenant. A token on another tenant's host is an unknown token: a plain 404. No table of the platform knows tokens and no other tenant is looked at. The route needs no sign-in, counts by `countDoor`, opens Stripe's page **from the stored row alone** with our payment id as
  Stripe's idempotency key, stores `session_id` and sends the browser on; opened twice, it is the same page. After `pay_until` (1 hour), or in any state but `started`, it shows a sentence and the way back (`cancel_url`). `success_url` and `cancel_url` must lie on an active address of the tenant's own sites, checked when they are stored. It answers while the tenant is
  `restricted`, for a payment begun before; `preparePayment` itself refuses then. So the app of the public sites never holds the key that can act on every connected account. Amounts are whole minor units and at least Stripe's minimum.
  `preparePayment` refuses with `account_not_ready` unless the account is `ready`, with `tenant_restricted` in `restricted` or `shut`, and the caller shows a sentence before anything is ordered.
- **Q45.905 Events.** `POST /api/hooks/payments` on the client app: signature; `account` → tenant; the session or intent must belong to a payment **of that tenant**; then one `commitChange` that stores the event id, moves the state and calls the purpose's handler in the same transaction. A
  failure stores nothing, so Stripe's repeat works. Late, repeated and swapped events end in the same state: a change is made only along this table, and money that came in wins over `expired`.

  | Event of the connected account | State | Handler of the purpose |
  | --- | --- | --- |
  | `checkout.session.completed` with `payment_status` `paid`, sum and currency ours | `started`, `waiting`, `expired` → `paid` | `paid` |
  | the same with `payment_status` `unpaid` (a method that pays later) | `started` → `waiting` | `waiting`; the customer reads "we wait for your payment" |
  | `checkout.session.async_payment_succeeded` | as the first line | `paid` |
  | `checkout.session.async_payment_failed` | `waiting` → `expired` | `expired` |
  | `checkout.session.expired` | `started` → `expired` | `expired` |
  | paid, but sum or currency is not ours | → `differs`; `received_minor` is what came in | `differs`: the admins are told at once; nothing is delivered; it can be paid back in full or accepted (`acceptPayment`, then `paid`) |
  | `charge.refunded`, whoever made it, also in Stripe's own dashboard | `refunded_minor` = Stripe's total for the charge; → `partly_refunded` or `refunded` | `refunded` with the difference to what we knew, so our own refund counts once |
  | `refund.failed` | `refunded_minor` lowered to Stripe's total | `refunded` with a negative difference; the admins are told |
  | `charge.dispute.created`, `charge.dispute.closed` | state unchanged; `dispute` `open`, then `won` or `lost` | `disputed`; the admins are told with the last day to answer in Stripe |
  | `account.updated` | the account `open`, `ready` or `limited` | none |
  | `account.application.deauthorized` | the account `closed`; open payments `expired` after a day | `expired`; a refund is then refused with `account_closed` and points to Stripe |
  | any other | noted, nothing changes | none |

  An event before the one it follows (a refund before `paid`) asks Stripe for the present state of the payment instead of guessing.
- **Q45.910 Tax is always inside the price.** Every line and the delivery fee go to Stripe with `tax_behavior: 'inclusive'`, with Stripe Tax on or off, so Stripe's sum is our sum and tax never comes on top. A test with Stripe Tax on, in three countries, proves it against the recorded answers and in `pnpm test:live payments`.
- **Q45.911 A payment nobody opens ends too.** A row `started` without `session_id` has nothing Stripe could tell about: after `pay_until` the job sets it to `expired` and calls the purpose's `expired`, under the lock the pay route takes before it opens a session.
- **Q45.906 Looking again.** A job asks Stripe about payments `started` for over 30 minutes and once a day about yesterday's, so that a lost event is found.
- **Q45.907 Refunds.** `refundPayment(db, actor, { paymentId, amountMinor, commandId })`: never more than `received_minor` less `refunded_minor`, read under a row lock, also with two calls at once; the grant `customize` and a fresh sign-in (the list of grants is a frozen contract; a grant of its own is not worth changing it). **In steps that survive a crash**: 4533 `tenant.payment_refunds` (`id`, `payment_id`, `command_id` unique with the tenant, `amount_minor`, `state` (`asked`, `done`, `failed`), `error_code`, times). One change writes the row `asked`, counting under the lock what is `asked` and not yet in Stripe's total against the limit; a job calls Stripe with the refund row's own `id` (from `newId()`, never the caller's `commandId`) as
  idempotency key and in the refund's metadata, and repeats until Stripe answers. Stripe forgets such a key after 24 hours, so a try later than 20 hours after the first asks Stripe for the refunds of the charge first and takes the one with our id as the answer. The change that sets `done` writes Stripe's total for the charge into `refunded_minor` too; it is never set from anything else.
- **Q45.912 A sum that differs** is accepted by `acceptPayment(db, actor, { paymentId, commandId })` (grant `customize`, a fresh sign-in): `differs` → `paid`, with the purpose's `paid`. The caller's own procedure offers it (`sites.orders.accept`).
- **Q45.908 Never.** No card data, no key and no full event in logs, audit rows or answers. The token in `/api/pay/<token>` (and in TWS10's `/api/withdraw/<token>`) is part of the path: both routes are logged, measured and reported as errors under their pattern (`/api/pay/:token`), answer with `Referrer-Policy: no-referrer` and `no-store`; a test looks for the token in log and error report. The platform takes no fee; the field for one (`application_fee_amount`) is not sent.
- **Q45.909 Switched off** for a tenant: no new payment starts; events of running ones are still worked off, and refunds and `acceptPayment` go on: they ask neither the feature `payments.tenant` nor the billing stage.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS20 money | 1,000 histories with repeated, late, missing, swapped and foreign events, methods that pay later, refunds and disputes made in Stripe, sums that differ, and killed processes: 0 paid without effect, 0 effect without payment, 0 use of another tenant's account, 0 refunded beyond what was paid | `node tools/kpi/payments.mjs --only KWS20 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `payments.tenant` is on and the tenant has connected an account.

## Independent review

**Fable, high** (code that moves money): account and tenant, foreign events, two refunds at once, the amount, the pay address (guessed, reused, after a cancel, on the host of another tenant), what an admin of one tenant can do with an id of another.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/tenant-payments/**`, `packages/api-contract/src/contract/payments.ts`, migrations 4530 to 4534 (platform and tenant), the routes `/api/hooks/payments` and `/api/pay/:token` of the client app, `tools/kpi/payments.mjs`.

## Out of scope

The shop (TWS10), invoices and books (parts 15 and 16), tax rules, terminals, subscriptions of a tenant's customers, other providers (the adapter leaves room).

## Decisions taken by default

- No fee for the owner's company on tenants' sales (open point C45-4).
- Stripe-hosted Checkout: no card field on our pages, one address in one header.
- One provider account a tenant.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS9S01 | The adapter and its stand-in | build | connected accounts, Checkout, refunds, events; recorded answers | opus, high | opus, high | Q45.902, Q45.908 |
| TWS9S02 | Tables | build | 4530 to 4533, functions, grants | opus, high | opus, high | Q45.901, Q45.903 |
| TWS9S03 | Connecting | build | procedures, states | opus, high | opus, high | Q45.902 |
| TWS9S04 | Starting a payment | build | `preparePayment`, `/api/pay/:token`, crash cases | opus, high | opus, high | Q45.904 |
| TWS9S05 | Events | build | the route, one transaction, each line of the table, foreign events | opus, high | fable, high | Q45.905, Q45.910 |
| TWS9S06 | Looking again | build | the jobs | sonnet, medium | opus, high | Q45.906, Q45.909, Q45.911 |
| TWS9S07 | Refunds | build | limits under a lock, killed between the steps | opus, high | fable, high | Q45.907, Q45.912 |
| TWS9S08 | Measuring | test | KWS20 | opus, high | opus, high | KPIs |
| TWS9S09 | Independent review | review | the list above | opus, high | fable, high | all |
| TWS9S10 | Acceptance | accept | documents, `docs/HUMAN_TODO.md` 12.TWS9-1, the live check with a test account | sonnet, medium | opus, high | all |
