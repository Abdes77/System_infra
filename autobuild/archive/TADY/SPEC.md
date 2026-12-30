# Spec of track TADY: the money

Part 41 (advertising; owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md` sections 4.11, 4.10, 5, 7, 8.2 to 8.4, 8.6, 10.1, 11, 13.3 and 14.8, and
decision A22. Research: `docs/research/advertising-managed-accounts.md` section 7. Step ids
`TADYS01` to `TADYS17`. Migrations 4105 to 4109; 4105 to 4108 are used. Branch
`claude/final-build-tady`. Needs only `main`. The chain rules of this track are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`.

The track collects a tenant's advertising budget and our fee in advance through Stripe, keeps the
ledger of that money, and pays back what is not spent. It starts no advertisement.

**The owner's rules, which every step obeys:**

1. The budget is charged before any advertisement runs.
2. Spending never goes past the money received. What a platform spends beyond it is our loss.
3. Our fee is a percentage of the budget. Staff set it. The tenant sees it before the first charge.
4. Unspent money carries over or is paid back.
5. A failed charge stops advertising when the money runs out. It is never a debt.

**Words.**

- *Media*: the advertising part of a charge. *Fee*: our percentage of it, added on top.
- *Ledger*: the insert-only rows of `tenant.ads_funds`. It is ours; Stripe has no wallet for this.
- *Left*: the sum of `media_minor` over a tenant's ledger. Never below 0.
- *Charge*: one row of `tenant.ads_charges`, with at most one Stripe invoice.
- *Wanted budget* and *budget in force*: what the tenant last asked for, and what is paid for.
- *Agreement*: the record that a person agreed to later charges, and to which fee.
- *Absorbed*: spending beyond the money, which we carry.
- *Shared*: money of the budget that lead finding (part 39) used (Q41.529).
- *Stand-in*: `tools/stripe-mock`, the local copy of Stripe. No test or step calls Stripe.

## Where the track starts

**On `main`, and reused:**

| What | Where |
| --- | --- |
| Stripe client (SDK `stripe` 23.2.0, MIT; API version `2026-11-18.endive`) | `packages/server/src/billing/stripe.ts` |
| Signed webhook and `onBillingEvent(event, deps)` | `billing/webhook.ts`, `billing/events.ts` |
| `customerOfTenant`, `tenantOfCustomer` | `billing/store.ts` |
| Tax settings, `createPortalLink` | `billing/checkout.ts` |
| A system actor writing through `commitChange` | `billing/advance-job.ts` |
| Jobs: `defineJob`, `defineSchedule` | `packages/server/src/jobs/` |
| Notifications: `defineNotificationKind`, `notify`, `tenantAdmins` | `packages/server/src/notifications/` |
| `roundHalfAway(n: bigint, d: bigint)` | `@erp/money` |
| Stripe stand-in, one file without invoice creation | `tools/stripe-mock/server.mjs` |
| Kill-and-repeat measure to copy the pattern of | `tools/kpi/billing.mjs`, `billing-worker.ts` |
| Look up, then create, with idempotency keys | `packages/server-admin/src/credits/apply.ts` |

**Three things in that code matter to this track:**

- `onBillingEvent` calls `api.billing_event_once(event.id)` in a commit of its own before the work.
  A crash after it loses the event for ever. An event of ours must not go through it.
- An invoice event without a subscription falls back to `tenantOfCustomer`. So a failed advertising
  invoice would call `billing_set_past_due` and put the whole workspace into dunning.
- `packages/server-admin/src/credits/compute.ts` adds up **all** paid invoices of the customer as
  the subscription fee. An advertising invoice would inflate a service credit.

**Not on `main`:** `packages/server/src/advertising/`, any ledger of customer money, any invoice we
create ourselves, any credit note, and in the stand-in: creating, finalising, paying and voiding
invoices, credit notes, refunds, disputes, invoice payments and a clock.

**Beside this track** build TADK, TADN, TADW, TADH, TADG, TADF, TADB, TADT and TADL. This track
creates and edits nothing under `packages/ads*`, `packages/ads-wire-*`, `packages/egress`,
`packages/server/src/advertising/transport/`, `packages/server/src/connectors/`, or
`packages/{api-contract-admin,server-admin}` files for managers (TADH's).

**Own files:** `packages/server/src/advertising/funds/`,
`packages/server/src/advertising/funds-port.ts`, `packages/server/test/advertising/funds/`,
`packages/api-contract-admin/src/advertising/funds.ts`,
`packages/server-admin/src/procedures/advertising/funds.ts`, `tools/stripe-mock/invoicing.mjs`,
`tools/kpi/ads-funds.mjs` with its worker, `packages/server/src/advertising/share-port.ts`, and the
four migrations.

**Existing files edited.** Before its first edit of a file, a step runs `git fetch` and looks at the
branches named here.

| File | Edit | Unmerged work on the same file |
| --- | --- | --- |
| `packages/server/src/billing/events.ts` | one branch at the top | none on 21 December 2026 |
| `packages/server-admin/src/credits/compute.ts` | skip advertising invoices | none |
| `tools/stripe-mock/server.mjs` | one branch that mounts `invoicing.mjs`; a clock | none |
| `packages/server-admin/src/procedures/delete.ts` | one call before anything is removed | T20E |
| `packages/api-contract-admin/src/contract.ts`, `packages/server-admin/src/procedures/index.ts` | the router `advertisingFunds` | T11E, T13E; TADH |
| `packages/api-contract-admin/src/roles.ts` and the admin permission labels | two permissions | TADH |
| `packages/server-admin/src/audit.ts` | read-only procedures | T11E, T12G; TADH |
| `packages/config/src/features.ts` | one key | T13D, c-T14E, T13E, T20E, T13F, TINT, TINB2; TADH, TADW |
| `packages/server/src/jobs/index.ts` | one line | TINT, T07A, T08C, T15X, TFX1 |
| `packages/server/src/notifications/kinds.ts`, `locales/en.json` | three kinds | T07A, T08C, T15X, TFX1 |
| `packages/db/src/schema/tenant.ts`, `src/tenant-tables.ts`, `test/tenant-rows.ts`, `test/client-role.extras.json` | four tables | T13D, c-T14E, TINT, TINB2, TS10A |
| `packages/db/src/contract.ts`, `packages/db/src/platform-api.ts` | one function | T20E and nine others |
| `packages/server/test/isolation-inputs/platform-api.ts`, `test/isolation/client-functions.test.ts` | input and verdict of that function | the same |
| `packages/server/src/index.ts` | exports, only if the admin package needs them | T11E, T13E, c-T14E, TS6A, TS7A |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | leave `advertising.` keys out of the standard plan | tracks that add keys |
| `pnpm-workspace.yaml` | `fast-check` in the catalog, TADK's line | TADK, TADN, TADB, T12E |

Each edit is lines added to a list or one branch. An edit that would need more stops the step, as
`autobuild/CHAIN_E.md` difference 3 says.

## Requirements

### Data and ledger

**Q41.501 Tables.** Migration `packages/db/migrations/tenant/4105_ads_funds.sql` creates four
tables. Each key starts with `tenant_id`; each is protected with `tenant_fn.protect`, has
`created_at` and `updated_at`, is listed in `TENANT_TABLES` and classified `keep` in the restore
manifest. Amounts are `bigint` in minor units, `currency char(3)`, times UTC, ids from `newId()`.

| Table | Key and rules | Columns |
| --- | --- | --- |
| `tenant.ads_funds` | `(tenant_id, id)`; unique `(tenant_id, source_key)`; insert only, by grant | `source_key text`, `kind text` (`received`, `refunded`, `disputed`, `spent`, `corrected`, `absorbed`, `adjusted`; `shared` by migration 4107), `media_minor`, `fee_minor`, `tax_minor` (all signed), `currency`, `account_id`, `day date`, `charge_id`, `note` |
| `tenant.ads_charges` | `(tenant_id, id)`; unique `(tenant_id, purpose, period)`; index `(tenant_id, state, next_at)` | `purpose` (`first`, `renewal`, `raise`), `period text`, `through_month char(7)`, `budget_minor`, `media_minor`, `fee_minor`, `fee_bp int`, `tax_minor`, `currency`, `stripe_invoice_id`, `payment_url`, `paid_at` (migration 4108), `state` (`draft`, `open`, `paid`, `failed`, `void`), `tries smallint`, `next_at`, `error_code` |
| `tenant.ads_funding` | `(tenant_id)` | `budget_minor`, `wanted_minor`, `currency` (all three may be null), `renew boolean`, `refund_after`, `fee_bp_override int`, `agreed_at`, `agreed_by uuid`, `agreed_fee_bp int`, `agreed_budget_minor` |
| `tenant.ads_refunds` | `(tenant_id, id)`; index `(tenant_id, state, next_at)` | `charge_id`, `media_minor`, `fee_minor`, `tax_minor`, `currency`, `cause` (`stopped`, `asked`, `staff`, `deleted`), `state` (`sending`, `waiting`, `done`, `failed`), `stripe_credit_note_id`, `stripe_refund_id`, `error_code`, `next_at` |

Two partial unique indexes: at most one `renewal` per tenant and `through_month` that is not `void`;
at most one `first` per tenant that is `draft`, `open` or `failed`. `period` is `YYYY-MM`, or
`YYYY-MM#<n>` for a raise and for a second `first` or `renewal` of a month after a void. The grants
of the insert-only table go into `client-role.extras.json`.

**Q41.502 Platform data.** Migration `packages/db/migrations/platform/4106_ads_fees.sql` creates
`platform.ads_fees` (key `plan_key`; `fee_bp int` checked 0 to 10,000, `set_by uuid`, `created_at`,
`updated_at`) and the definer function `platform_api.ads_fee_of(plan_key text)` returning `int` or
null. The function follows the definer rules of `main` (`search_path` `pg_catalog, platform,
pg_temp`; qualified types), has a wrapper in `platform-api.ts`, an isolation input and a verdict.
The migration also gives `advertising.read` to the role `support`, idempotently, as
`packages/db/migrations/platform/1205_fleet_staff_permissions.sql` does.

**Q41.503 Ledger rules.** `funds/ledger.ts` is pure: no database, no clock, no Stripe.
`ledgerView(rows)` returns `{ receivedMinor, spentMinor, leftMinor, absorbedMinor, feeMinor,
taxMinor, currency }`. `receivedMinor` is the media of every row **but `spent` and
`corrected`**; no kind is listed, so a `shared` row (Q41.529) lowers it. For every history:

1. `leftMinor = receivedMinor − spentMinor`, `leftMinor ≥ 0`, `absorbedMinor ≥ 0`.
2. A row that lowers the money (`spent`, `corrected` upwards, `refunded`, `disputed`, `shared`) and would
   bring `left` below 0 is followed in the same transaction by an `absorbed` row for the difference.
3. A row that raises it again (`corrected` downwards, a dispute won) first takes back `absorbed`.
4. `received` and `adjusted` never take back `absorbed`: a new payment never pays an old hole.
5. For each charge, refunded and disputed together never exceed received, for media, fee and tax
   each.
6. One currency per tenant. Another currency is an error, never a conversion.
7. The order in which rows from different sources arrive does not change `left` and `absorbed`, as
   long as no moment of the history needed an `absorbed` row.

**Q41.504 Booking.** `funds/book.ts` writes ledger rows inside the caller's transaction. It locks
the tenant's `ads_funding` row first (`for update`). A row whose `source_key` exists is not written
again and is not an error. Keys: `paid:<invoice>`, `credit:<credit note>`, `refund:<refund>`,
`refund_failed:<refund>`, `dispute:<dispute>`, `dispute_won:<dispute>`, `spent:<account>:<day>:<n>`,
`adjust:<request id>`, `finder:<day>:<n>` (part 39), `absorbed:<key of the row it follows>`. **Lock
order:** TADS's `ads_settings`, its `ads_months`, then `ads_funding`, then `finder_shares` of part 39.
This track itself takes only `ads_funding`.

**Q41.505 Spending.** `bookSpend` gets the settled total of one account's day. The first booking of
a day is `spent`. The same day with the same total writes nothing. With another total only the
difference is booked, as `corrected`. A day with 0 is accepted and remembered, so the carry-over
knows the last settled day. A second currency throws.

### The fee

**Q41.506 Fee setting.** The fee of a tenant is `ads_funding.fee_bp_override`, else
`platform.ads_fees` of its plan, else none. `feeOf(mediaMinor, feeBp)` is `roundHalfAway(media ×
feeBp / 10,000)`. No value set: nothing can be charged (`fee_not_set`). 0 is a value: staff chose no
fee. Each charge stores the `fee_bp` it used, and a later change never touches a charge that exists.

**Q41.507 The fee is agreed to.** `setBudget` by a person records the agreement: `agreed_at`,
`agreed_by`, `agreed_fee_bp`, `agreed_budget_minor`. Without an agreement nothing is charged; an
actor without a user id cannot make one, and `setBudget` then throws `agreement_missing` (a mistake
of the calling code). A renewal uses the **lower** of the agreed and the current percentage, so a
higher fee waits until the tenant agrees again by `setBudget`; a lower one holds at once. A charge
never uses a media amount above the agreed budget plus, for a first charge, the rest of the current
month. The agreement is also written to the audit log by `commitChange`. TADS keeps the version of
the terms.

**Q41.508 The fee is always visible.** `summary` gives `feeBp` before anything is bought. Every
invoice has two lines, advertising and fee. Its `footer` holds a catalog text that names the
percentage and links Google's notice, `https://support.google.com/adspolicy/answer/9457109`. The
renewal notification gives media, fee and tax apart.

### Charging

**Q41.509 The invoice.** `funds/invoice.ts` creates one Stripe invoice per charge, in four steps,
each of which can be repeated after a crash: draft, two lines, finalise, pay.

- Draft: `customer`, `currency`, `collection_method: 'charge_automatically'`, `auto_advance: false`,
  `automatic_tax: { enabled: true }`, `pending_invoice_items_behavior: 'exclude'`, `footer`,
  `metadata` `{ kind: 'advertising_funds', tenantId, chargeId }`. No name, address or e-mail in
  metadata or keys.
- Lines: `advertising` and `fee`, each with `metadata.part`, `tax_behavior: 'exclusive'` and its own
  tax code constant: `txcd_20060002` ("Advertising Services") for both until the accountant answers.
- A fee of 0 still makes a second line of 0, so the customer sees it.
- Idempotency keys: `ads:<chargeId>:draft`, `:advertising`, `:fee`, `:finalize`, `:pay:<tries>`.
  Stripe keeps a key for at least 24 hours only ([idempotent
  requests](https://docs.stripe.com/api/idempotent_requests)). So a charge without a stored invoice
  id first lists the customer's invoices since the charge was made and takes the one with its
  `chargeId`; and before paying, the invoice is read again.
- Because `auto_advance` is false, Stripe neither retries nor sends reminders ([automatic
  collection](https://docs.stripe.com/invoicing/integration/automatic-advancement-collection)). This
  track does.
- A charge under the floor (500 minor units of a two-digit currency; a constant per currency) is not
  made: Stripe marks an invoice under its minimum as paid without money
  ([customer balance](https://docs.stripe.com/invoicing/customer/balance)). It counts as 0.
- Currencies: a constant list in which Stripe's minor unit is that of `currencyDigits`. Others are
  refused with `currency`, as is a currency other than that of the ledger or an unfinished charge.

**Q41.510 Which card.** The customer's `invoice_settings.default_payment_method`, else the current
subscription's `default_payment_method`, given explicitly to `pay` with `off_session: true`.
(Checkout in subscription mode saves the card on the subscription, not on the customer.) Neither:
the charge stays `open` and `payment_url` is the invoice's `hosted_invoice_url`.

**Q41.511 Whose customer.** Before a charge, `customerOfTenant(t)` must exist and
`tenantOfCustomer(customer)` must give `t` back. Else `no_customer`. So a customer shared by two
organisations is never charged by this track.

**Q41.512 Money counts when it is paid.** `syncInvoice(invoiceId)` reads the invoice, its payments,
refunds, credit notes and disputes from Stripe and books what the ledger lacks. It alone books
`received`, and only if all of this holds:

- the tenant comes from the invoice's customer by `tenantOfCustomer`; the metadata names the same
  one;
- the tenant's `ads_charges` row has this invoice id or this `chargeId`, and media, fee and currency
  of the two lines equal the row;
- the status is `paid`, and the amount paid plus customer credit used covers the total.

Anything else books nothing and raises the staff alarm `invoice_mismatch` or `paid_without_money`. A
void charge that is paid all the same is booked: the money is there and is carried or refunded.

**Q41.513 Webhook.** `onBillingEvent` gets one branch as its first statement:
`const funds = await onFundsEvent(event, deps); if (funds !== null) return funds;`. It stands before
`HANDLED_EVENTS` and `billing_event_once`. `onFundsEvent` (`funds/events.ts`) returns null for an
event that is not ours, and then every existing line runs as today. Events:

| Event | How it is known as ours |
| --- | --- |
| `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, `invoice.voided` | `metadata.kind = 'advertising_funds'` on the invoice read again from Stripe |
| `credit_note.created` | its invoice |
| `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `.funds_withdrawn`, `.funds_reinstated`, `.closed` | payment intent → `invoicePayments.list` → invoice |

A refund or dispute carries no invoice metadata, hence the detour. An event is only a hint: it calls
`syncInvoice`. So repeated, late, reordered and lost events do no harm. An error is thrown, Stripe
gets a 500 and sends again. Money events are handled even when `advertising.funds` is off.

**Q41.514 First charge.** `media` = budget × days left ÷ days in the month, rounded up, today
included, in UTC; with fewer than 10 days left, plus one whole budget and `through_month` = next
month. What is left from before is subtracted. The same rule serves a tenant that starts again after
a stop. An unpaid `first` whose budget changes is voided and made anew; one unpaid for 14 days is
voided.

**Q41.515 Raise and lower.** Raise: the difference × days left ÷ days in the month, rounded up, plus
the whole difference if the next month is paid already. `budget_minor` follows only when the charge
is `paid`. A second raise replaces an unpaid one. Lower: `budget_minor` and `wanted_minor` fall at
once, nothing is charged, an unpaid raise is voided, the rest carries over.

**Q41.516 Renewal and carry-over.** Five days before a month begins, for every tenant with `renew`
and the feature on. The charge is `max(0, budget − carried)`, with `carried` = `max(0, left − need)`
and `need` = what the budget in force can still cost for the days from the day after the last
settled day to the end of the month (budget ÷ days in the month, rounded up, per day).
`wanted_minor` is the budget used, and unpaid raises are voided. A charge of 0 is recorded as `paid`
without an invoice and without a ledger row. No renewal while a `first` is unpaid. A renewal made
late, after the second day of the month, counts only the days left. An unpaid renewal is voided when
the next one is made. While lead finding has a share, `need` also keeps what it may still use
(Q41.529).

**Q41.517 Failure is not debt.** Tries: five, three and one day before the month, and on its second
day. For `first` and `raise`: on the day itself and after one and three days. Codes stored in
`error_code`: `card_declined`, `action_needed` (`invoice_payment_intent_requires_action`),
`no_card`, `tax_location` (`customer_tax_location_invalid`), `stripe`. `action_needed` and `no_card`
give the hosted page; `tax_location` gives the link of `createPortalLink`. The bank's request for
confirmation is not repeated without the customer. A failed charge never changes the subscription's
state, the workspace's status or another invoice. No row and no text says that the tenant owes
something.

**Q41.518 The job.** `advertising.funds`, queue automation, `defineSchedule` every 900 seconds, one
run at most 20 seconds in slices of 4, then `{ again }`. Per tenant, in this order: unfinished
charges and refunds synced with Stripe; due tries; new renewals; stopped tenants whose
`refund_after` has come. A kill at any point leaves a state from which the next run goes on.
Registered with one line in `registerServerJobs()`. Stripe is called outside database transactions.

### Paying back

**Q41.519 Stop.** `stop` sets `renew = false` at once and voids unpaid invoices. `refund_after` is
30 days later, or 7 days later with `refundNow` (spending settles in 7 days). Money that still
arrives after a stop sets `refund_after` again. `setBudget` clears it. No refund is made while lead
finding is still under way (Q41.529).

**Q41.520 Refund.** `funds/refund.ts`. Refundable media is the lower of `left` and what remains of
the paid invoices; staff gifts (`adjusted`) are never paid out. Newest invoice first, one credit
note per invoice, with both lines (`invoice_line_item`), the fee in proportion to the media, and all
of the fee when all of the media goes back. The tax comes from `creditNotes.preview`.

- The money goes only to the original payment: `refund_amount` at most what was paid by it, and the
  part paid from customer credit goes back as `credit_amount`. Never `out_of_band_amount`.
- **The ledger falls first.** The `ads_refunds` row (`sending`) and the `refunded` row are written
  in one transaction before Stripe is called. So the money cannot be spent and refunded.
- States: `sending` → `waiting` (credit note made, Stripe's refund is `pending`) → `done`. A card
  refund can wait while our Stripe balance is too low, and fails after 45 days
  ([refunds](https://docs.stripe.com/refunds)). `failed` books the money back (`refund_failed:<id>`)
  and raises the alarm `refund_failed`; it is not tried again without staff.
- After a crash the credit notes of the invoice are listed and matched by
  `metadata.refundId` before another is made. Key: `ads:refund:<refundId>`.
- Stripe does not return its own fee. That cost is ours and never lowers the refund.

**Q41.521 Outside refunds and disputes.** A refund made in Stripe's dashboard books `refunded`; a
dispute books `disputed` when the money is withdrawn, and the reverse when it comes back. The amount
is split over media, fee and tax in proportion to what remains of the invoice; media is rounded up;
no part goes above its rest. A refund this track made is known by its credit note and not booked
twice. An inquiry without withdrawn money books nothing. A dispute also sets `renew = false` and
raises the alarm `dispute`. The tenant may start again by paying.

**Q41.522 Deleting a tenant.** `deleteTenant` first calls `settleFundsForDeletion(tenantId)`: it
voids unpaid advertising invoices and refunds what is refundable. The deletion is refused with
CONFLICT `advertising_not_settled` (spending of the last 7 days may be open) or
`advertising_refund_open` (a refund is `sending`, `waiting` or `failed`). Lead finding still under way
is `advertising_not_settled` too (Q41.529). A tenant without rows in
`ads_funds` and `ads_charges` passes without a Stripe call. It works for closed tenants. With
`cancelSubscriptions: false` (test tools) nothing is called. Pausing the campaigns is TADS's part.

### For others

**Q41.523 The port.** `packages/server/src/advertising/funds-port.ts`, word for word:

```ts
/** TADY gives it, TADS takes it: packages/server/src/advertising/funds-port.ts, word for word in both; the later merged keeps one. */
export interface FundsPort {
  /** Inside the claim's transaction. received: 'received' + 'adjusted' + 'absorbed' less 'refunded' and 'disputed', without fee and tax. */
  view(tx: TenantWriteTx): Promise<{ receivedMinor: number; currency: string } | null>;
  /** Starts or changes the monthly collection. The higher budget holds only when `paid`. */
  setBudget(db: TenantDb, actor: Actor, input: { budgetMinor: number; currency: string }): Promise<
    | { ok: true; paid: boolean; chargeMinor: number; paymentUrl: string | null }
    | { ok: false; reason: 'fee_not_set' | 'no_customer' | 'currency' }>;
  summary(db: TenantDb): Promise<{ leftMinor: number; feeMinor: number; feeBp: number; nextChargeOn: string | null; nextChargeMinor: number } | null>;
  stop(db: TenantDb, actor: Actor, input: { refundNow: boolean }): Promise<void>;
  /** Settled spending of a managed account's day; the same day again books only the difference. */
  bookSpend(tx: TenantWriteTx, input: { accountId: string; day: string; spendMinor: number; currency: string }): Promise<void>;
}
export function registerFundsPort(port: FundsPort): void;
export function fundsPort(): FundsPort | null;
```

`receivedMinor` is `ledgerView`'s: everything but `spent` and `corrected`; a `shared` row lowers it.

`TenantWriteTx`, `TenantDb` and `Actor` are types of `@erp/db`. How this track fills it:

- `view` takes the `ads_funding` row `for share`; null when the tenant never had funds.
  `receivedMinor` is built from the same code as `ledgerView`, never from a list of kinds. The comment
  in the block above names the kinds that existed when both tracks copied it; it stays word for word,
  and the sentence below the block is the rule. The part of the money that lead finding may still use
  is not taken off here: TADS subtracts it.
- `setBudget`: `chargeMinor` is media + fee + tax once Stripe has worked out the tax, else media +
  fee. `paid` is true when the invoice is paid at once or nothing had to be charged; which budget holds
  now is said by `budgetInForce` alone. Two calls at
  the same moment make one charge. `budgetMinor` is a safe integer above 0; the lowest budget and
  the ceiling are TADS's checks.
- `summary`: null only when no fee is set. `feeMinor` is the fee of one month at the wanted budget,
  0 without one. `leftMinor` counts booked spending only; TADS subtracts what is reported and not
  yet booked. `nextChargeMinor` is media + fee without tax.
- The port is registered by the function that starts the server and the worker, not on import.

`packages/server/src/advertising/funds/index.ts` also exports `budgetInForce(tx): Promise<{
budgetMinor: number; currency: string } | null>`, which TADS reads after
`advertising.funds.received`, and `setFundsAlarm(listener)`, which TADM connects to its task list.

**Q41.524 Staff.** Router `advertisingFunds`, contract in `packages/api-contract-admin`, handlers in
`packages/server-admin`. Permissions `advertising.read` (also in the role `support`) and
`advertising.money`.

| Procedure | Permission | Input → output |
| --- | --- | --- |
| `fees.list` | read | `{}` → `{ plans: [{ planKey, feeBp: number \| null, setAt: string \| null }] }` |
| `fees.setPlan` | money | `{ planKey, feeBp }` → `{ planKey, feeBp }` |
| `fees.setTenant` | money | `{ tenantId, feeBp: number \| null }` → `{ tenantId, feeBp }` |
| `funds.get` | read | `{ tenantId }` → budget, wanted budget, fee and its source, agreement time, the `ledgerView`, charges and refunds that are not finished |
| `funds.list` | read | `{ tenantId, cursor?, limit? }` (≤ 100) → ledger rows, newest first, and `nextCursor` |
| `funds.adjust` | money | `{ tenantId, mediaMinor, reason }` → the new `leftMinor`; `reason` 3 to 500 characters; never below 0 (`below_zero`); money put in makes an unpaid renewal anew (Q41.529) |
| `funds.refund` | money | `{ tenantId }` → `{ refundMinor }`; refused with `spend_open` while a day of the last 7 may be unsettled and while lead finding is still under way (Q41.529); retries failed refunds |
| `funds.compare` | read | `{ lines: [{ tenantId, accountId, month, invoicedMinor, currency }] }` (≤ 500) → per line `ledgerMinor`, `diffMinor`, `diffBp`, `ok` (at most 100 bp) |

Tenant rows are read and written through `getTenantDb`, one tenant at a time. Reads are listed in
`READ_ONLY_PROCEDURES`; each write is in the staff audit log. `funds.get`, `.refund` and `.list`
also work for closed tenants and with the feature off.

**Q41.525 Key, events, notifications, alarms.** Feature key `advertising.funds`, off, in `FEATURES`.
Off: `setBudget` throws the feature error, no renewal is made; money events, refunds and voids go
on. Outbox events, ids and codes only: `advertising.funds.received` `{ chargeId, purpose }`,
`advertising.funds.failed` `{ chargeId, code }`, `advertising.funds.lowered` `{ cause }` (so the
watchdog can run at once). Notifications to `tenantAdmins`, once per try or month by `dedupeKey`:
`advertising.funds.renewed`, `advertising.funds.paymentFailed`, `advertising.funds.actionNeeded`.
Texts in the catalog; they say that ads stop when the money runs out and that nothing is owed.
`fundsAlarm` logs a code and ids, never amounts with names; until TADM listens it goes to the error
log.

**Q41.526 Service credits.** `credits/compute.ts` skips invoices with
`metadata.kind = 'advertising_funds'`.

**Q41.527 The stand-in.** `tools/stripe-mock/invoicing.mjs` adds what this track calls, with the
fields, rules and error codes of Stripe's pages: create, list and get invoices, add lines, finalise,
pay, void, invoice payments, credit notes (create, preview, list), refunds, disputes, payment
methods. Control routes under `/mock/`: set the clock; make the next payment fail with a code or ask
for confirmation; hold, drop, repeat and reorder events; hold or fail a refund; open, win and lose a
dispute; refund from "the dashboard". It refuses what Stripe refuses: a second payment of a paid
invoice, a credit note above the rest, an idempotency key with other parameters. It forgets keys
after 24 hours of its own clock. Each route names the page it was written from and the date.

**Q41.528 Isolation and permissions.** Every table, procedure, job and definer function has its
entry: `packages/server/test/isolation-inputs/advertising-funds.ts`,
`packages/server/test/isolation-jobs/advertising-funds.ts` (title `tenant job advertising.funds`),
the staff matrix, and named attack cases: an event whose metadata names another tenant; an invoice
of another tenant with this tenant's `chargeId`; a customer shared by two tenants; a staff member
with `advertising.read` only calling each money procedure.

### Lead finding

**Q41.529 The share of lead finding.** One budget of a tenant pays for advertising and for lead finding
(part 39; its hand-over of 22 December 2026). The money stays in `ads_funds`. The port,
`packages/server/src/advertising/share-port.ts`, word for word in whichever track writes it first; the
later merged keeps one:

```ts
export interface BudgetSharePort {
  /**
   * Reads only. The caller holds the row lock on `ads_funding`; TADS's callers took `ads_settings` and `ads_months` before
   * it. months: what TADS's `shareMonths` returns; they decide `claimedMinor` alone. Both answers are 0 or more.
   */
  view(tx: TenantWriteTx, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
  /**
   * Books what is used and closes what can be closed. The caller holds `ads_funding` for update. Runs in the caller's
   * transaction and can be repeated: after a commit it finds nothing more to book. 'open': something is still under way.
   */
  settle(tx: TenantWriteTx): Promise<'settled' | 'open'>;
}
export function registerBudgetShare(port: BudgetSharePort): void;
export function budgetShare(): BudgetSharePort | null;
```

`view` and `settle` lock nothing but `finder_shares` and finder tables after it, and call nothing that locks. (`budgetShareChanged` and the watchdog run later, in a
transaction of their own.) `view` reads only; only `settle` writes, and its caller holds `ads_funding` for update.

These sentences stand word for word in the head comment of the file; the block itself stays as part 39
sent it.

None registered means zero, and then every amount and answer of this track is as without it, with one
guard: no port, but a `shared` row in the ledger or the tenant's key `finder.core`, counts as `open`. What this
track does (the rules with their example: `autobuild/steps/TADY-contract.md` section 17):

1. The ledger kind `shared`, added by migration 4107: media only, 0 or below, no charge, no account. What
   the ledger has no money for is `absorbed`. `bookEntry`, `lockFunding` and `ledgerOf` are exported for
   `packages/server/src/finder/money/`.
2. One reader, `paidDays(tx, month)`: how many days of a month the money covers (contract 17.3 has the
   definition, the only one). It needs `ads_charges.paid_at`, the moment a charge's money was there,
   added by migration 4108.
3. A renewal keeps what lead finding may still use: `need` is the larger of the rule of Q41.516 and (the
   same rule on the budget less `claimedMinor` of the present month, plus `openMinor`); without a
   booked day in the last 14 days, and once the newest `first` is older than that too, `openMinor` alone. For a month that is paid already the rule of Q41.516 stays as it is. A `shared` row
   is no settled day.
4. Every refund and the deletion of a tenant first call `settle`. While it says `open`, a refund is not
   made (`spend_open`) and a deletion is refused (`advertising_not_settled`). With nothing to refund, or
   after a new start, it is not asked, except for a deletion. An `open` raises the alarm `share_open` once,
   from 2 days after the stop on, and holds nothing any more from 35 days on.
5. `funds.adjust` that puts money in makes an unpaid renewal anew; with enough at hand its charge is 0
   and it counts as paid.
6. Staff read the kind as "lead finding", never as a correction: `funds.list` answers the code `shared`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD15 Tenants charged twice for one period, or credited without a paid invoice, with repeated and reordered webhooks and kills | 0 of 10,000 | `node tools/kpi/ads-funds.mjs --only KAD15`: 1,000 tenants of 10 periods against the stand-in; events repeated, reordered and dropped; the worker killed at every boundary between a Stripe call and a commit |
| KAD16 Ledger against Stripe's stand-in after generated histories: difference | 0 minor units | `node tools/kpi/ads-funds.mjs --only KAD16`: media, fee and tax per tenant, received less refunded and disputed, against the stand-in's own invoices, refunds and disputes |
| KAD13 Leaks | 0 | `pnpm verify` |
| K1, K2 | 0 leaks; target of the log | `pnpm kpi:k1`, `pnpm kpi:k2` (new tables, procedures, one job) |
| K4 | not worse | `pnpm kpi:k4` (the track adds migrations) |
| K6 | not worse | `pnpm kpi:k6` (no app imports new code) |

Seeds are fixed and printed. A failing history is kept as a named case. A small sample of both
measures runs in `pnpm test`. The measure has its own database and its own processes; readings go to
`docs/KPI_LOG.md`. The comparison uses the stand-in's state, never the code under test.

## What changes for people using the app

Nothing, until staff set a fee and switch on `advertising.funds` and TADS is merged. Then: a tenant
pays its budget and our fee in advance on an invoice with two lines, sees the fee before it pays,
gets a message when a payment fails, and gets back what was not spent. Staff see the ledger and can
set fees, correct and refund.

## Frozen clauses changed

None. No file under `packages/*/test/contract/` and no `docs/contracts/*.md` changes. The first step
checks this with `node tools/checks/frozen.mjs`; if a clause must change after all, the step
stops at the record in `docs/DECISIONS.md` and an independent review.

## Out of scope

- Campaigns, guard, watchdog, pausing, tenant procedures, the terms and their version (TADS).
- Reading platform invoices and the staff task list (TADM). This track compares numbers it is given.
- Moving money to a platform (TADM, TADT2). Accounting entries for our own books.
- Any screen; any text of the law; any real Stripe object, key or webhook endpoint.
- Bank transfers, wallets of Stripe (cash balance, billing credits) and currency conversion.

## Decisions taken by default

1. **Requirement ids** `Q41.501` and up, as the coordinating session gave them. Together they are
   the design's Q41.4.
2. **Two migration numbers.** The design puts all in 4105. Tenant and platform migrations are
   separate files, and a number is used once: 4105 tenant, 4106 platform. Later came
   4107 (tenant) with the ledger kind of part 39 and 4108 (tenant) with `ads_charges.paid_at`: 4105 was already applied in databases by then, and an
   applied file is never edited.
3. **More columns, and a table `ads_refunds`.** The design has no place for a refund on its way,
   waiting or failed, for the wanted budget, for the agreement or for `source_key`.
4. **The webhook branch stands before `billing_event_once`**, which loses an event on a crash. The
   ledger's own keys make repeats harmless.
5. **"A charge with `metadata.kind`" does not exist.** Stripe gives refunds, charges and disputes no
   metadata of the invoice. They are traced through invoice payments.
6. **Months are UTC months.** A tenant has no general time zone on `main`. Spending days stay in the
   account's zone; the difference moves money between months by at most a day and never loses it.
7. **Amounts are rounded up** when a month is split, so the funds are never a cent short.
8. **A raise needs payment; a renewal after an unpaid raise uses the wanted budget**, because the
   tenant asked for it and the renewal is the payment.
9. **A higher fee waits for a new agreement**; until then the agreed one is charged (A22).
10. **Agreement by `setBudget`.** The port has no field for the terms, and it stays word for word.
    TADS calls `setBudget` only after the terms are accepted.
11. **`advertising.funds.lowered`** is added to the two events of the design. Without it a dispute
    would reach the watchdog only at its next run.
12. **`funds.compare` and its input** are added: the design names the comparison but no procedure.
    It works per account, because the ledger has no platform.
13. **`fees.list` shows plans only.** Overrides of all tenants would need a query over tenants;
    `funds.get` shows them per tenant.
14. **Service credits** (Q41.526): the design missed this reader of paid invoices.
15. **Permissions beside TADH.** Both tracks add `advertising.read` and `advertising.money` with the
    same names and labels and an idempotent grant. The later merged keeps one line.
    `advertising.manage` is not added here.
16. **Seventeen steps, design fourteen.** The extra ones are the expected results before the ledger,
    the hardening, and documents apart from acceptance.
17. **Money that nobody claims** is refunded after 30 days. What a failed refund means in law is a
    question for the accountant (owner's line).
18. **The notice about working with third parties** goes on every advertising invoice, not only the
    first and the renewals. It is one text and cannot be forgotten.
19. **`no_customer`** also covers a customer that two organisations share. Rare, and safe.
20. **Lead finding's share is one step of its own** (TADYS09c, then TADYS09d, both built before TADYS09b), because it changes
    the ledger and the port builds on it.

## Screens for later

To `autobuild/UI_DEFERRED.md` in the documents step:

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TADY | TADYS13 | Staff, Money: fees per plan and tenant, ledger, charges, refunds waiting and failed, comparison with platform invoices; the ledger kind `shared` reads "Lead finding", not "Correction" | `advertisingFunds.fees.*`, `advertisingFunds.funds.*` |

The tenant's screens (budget, "we need something: pay") belong to TADS and use `paymentUrl`.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADYS01 | Branch scan and Stripe pages read again; migrations 4105 and 4106, schema, table lists, grants, restore classes, `ads_fee_of`, feature key, fixtures for new rows | build | the two migrations, `packages/db` lists, `features.ts`; report of what other branches change | `opus` high | `opus` high, independent, Fable owed | Q41.501, Q41.502; key of Q41.525 |
| TADYS02 | Expected results of the ledger: named cases by hand, generators and properties, all failing or skipped until S03 | test | `test/advertising/funds/ledger.cases.ts`, `ledger.properties.ts`; `fast-check` in the catalog | `opus` high | `opus` high | Q41.503, Q41.505 |
| TADYS03 | The ledger: `ledgerView`, booking, spending, corrections, absorbed | build | `funds/ledger.ts`, `book.ts`, `spend.ts` | `opus` high | `opus` high, independent, Fable owed | Q41.503, Q41.504, Q41.505 |
| TADYS04 | The fee: resolving, staff procedures, permissions, audit | build | `funds/fee.ts`; `fees.*`; router `advertisingFunds`; roles | `opus` high | `opus` high, independent, Fable owed | Q41.506; `fees.*` of Q41.524 |
| TADYS05 | The stand-in: invoices, lines, payments, credit notes, refunds, disputes, clock, control of events | test | `tools/stripe-mock/invoicing.mjs`, tests in `tools/stripe-mock/test/` | `opus` high | `opus` medium | Q41.527 |
| TADYS06 | The invoice in four steps that can be repeated; card, customer, currency, floor; footer text | build | `funds/invoice.ts`, `customer.ts`, `currencies.ts`, catalog text | `opus` high | `opus` high, independent, Fable owed | Q41.508, Q41.509, Q41.510, Q41.511 |
| TADYS07 | `syncInvoice`, the webhook branch, service credits; the existing billing tests unchanged and green | build | `funds/sync.ts`, `funds/events.ts`; `billing/events.ts`, `credits/compute.ts` | `opus` high | `opus` high, independent, Fable owed | Q41.512, Q41.513, Q41.526 |
| TADYS08 | The agreement; no card, the bank asks, tax address missing, declined; notifications, alarms, events | build | `funds/agreement.ts`, `failure.ts`, `alarm.ts`; notification kinds and texts | `opus` high | `opus` high, independent, Fable owed | Q41.507, Q41.517, Q41.525 |
| TADYS09 | First charge, raise, lower; the port | build | `funds/amounts.ts`, `set-budget.ts`, `funds-port.ts`, `funds/index.ts` | `opus` high | `opus` high, independent, Fable owed | Q41.514, Q41.515, Q41.523 |
| TADYS09c | (before TADYS09b) The share of lead finding: ledger kind `shared`, the share port, a first reader of what is paid | build | migration 4107, `share-port.ts`, `funds/share.ts`, `coverage.ts`; `ledger.ts`, `types.ts` | `opus` high | `opus` high, independent, Fable owed | Q41.529, Q41.503 |
| TADYS09d | (after TADYS09c, before TADYS09b) Which days of a month are paid, and the port's final text | build | migration 4108 (`ads_charges.paid_at`), `funds/coverage.ts` (`paidDays`), `share-port.ts`, `share.ts` | `opus` high | `opus` high, independent, Fable owed | Q41.529, Q41.501 |
| TADYS10 | The job; renewal and carry-over | build | `funds/job.ts`, `renewal.ts`; one line in `jobs/index.ts`; job isolation entry | `opus` high | `opus` high, independent, Fable owed | Q41.516, Q41.518 |
| TADYS11 | Stop and refund by credit note; waiting and failed refunds | build | `funds/stop.ts`, `refund.ts` | `opus` high | `opus` high, independent, Fable owed | Q41.519, Q41.520 |
| TADYS12 | Outside refunds and disputes | build | `funds/dispute.ts`, additions to `sync.ts` | `opus` high | `opus` high, independent, Fable owed | Q41.521 |
| TADYS13 | Staff ledger, adjust, refund, compare; deleting a tenant | build | `funds.*`; `funds/deletion.ts`; one call in `delete.ts` | `opus` high | `opus` high, independent, Fable owed | Q41.522, Q41.524 |
| TADYS14 | The measures KAD15 and KAD16 with real processes and kills; the attack cases; K1, K2 | test | `tools/kpi/ads-funds.mjs`, `ads-funds-worker.ts`, sample in `pnpm test`, isolation inputs | `opus` high | `opus` high | Q41.528; KAD15, KAD16 |
| TADYS15 | Harden: an agent that did not see the work looks for ways to charge twice, credit without money, refund too much, reach another tenant or touch a subscription | harden | findings as named tests, and the fixes | `opus` high, not seen the work | `opus` high, independent, Fable owed | all |
| TADYS16 | Licences and `THIRD_PARTY.md`; acceptance: `pnpm accept:run --only verify,check:selftest --strict`, KAD15, KAD16, K1, K2, K4, K6 | accept | report with all readings, `docs/KPI_LOG.md` | `opus` medium | `opus` medium | KPIs |
| TADYS17 | Documents | docs | `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md`, `autobuild/UI_DEFERRED.md` | `sonnet` medium | `sonnet` medium | all |

**Order.** S01 first. S02 before S03, S05 before S06: expected results before code. S04 and S05
depend only on S01 and may run beside S02 and S03 (never more than two agents at once). S06 to S13
in order: S07 needs a paid invoice, S09 needs failures, S10 needs the amounts and settled spending,
S11 needs paid charges, S12 and S13 need refunds. S14 to S17 last, in order. "Fable owed" reviews
are listed in the pull request as `autobuild/CHAIN.md` says; they do not stop the track.

**Limits of a step.** At most about 770 lines of code and tests. S05 and S07 may be split into `a`
and `b` when they grow past it.

**Gates.** As `autobuild/CHAIN_C.md` difference 8: per step its own tests, `node tools/verify.mjs
--only typecheck`, `--only lint`, `--only check`, then a full `pnpm verify` whose result stands in
the report as `Verify: exit 0`. Acceptance and closing run the full `pnpm verify`. S07 and S13 also
run all of `packages/server/test/billing/` and the service credit and deletion tests, with no test
weakened.

**Each step proves its own claim.** S03 with the properties of Q41.503; S06 with a kill after each
of the four calls and with the clock set past 24 hours; S07 with each event repeated, reversed in
order and dropped; S10 with two workers at once; S11 with a refund that waits and one that fails;
S13 with a tenant that is closed.

**Lines for `docs/HUMAN_TODO.md`** (owner work, step S17):

| Id | Line |
| --- | --- |
| TADY-1 | Set the fee per plan. Without it nothing can be charged |
| TADY-2 | Add the events of Q41.513 to the existing webhook endpoint in Stripe, before the key is switched on |
| TADY-3 | Lawyer: the terms name the agreement to later card charges, carry-over, refund with fee and what a failed refund means |
| TADY-4 | Accountant: reselling or paying on the customer's behalf; the Stripe tax code of each line; prepaid money that is never claimed |
| TADY-5 | Keep a reserve in Stripe: a refund waits while the balance is too low and fails after 45 days; Stripe keeps its own fee; a lost dispute is our loss |
| TADY-6 | One run in Stripe's test mode before the key is switched on, by a person, with the command the step writes; it needs no real money |

**Ready message.** `Deploy: nothing new runs until advertising.funds is on; the migrations are
additive; the webhook branch only looks at invoices of its own kind.`
