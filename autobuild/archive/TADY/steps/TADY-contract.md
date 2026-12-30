# TADY: the contract between the steps

Written with the plan on 21 December 2026 against the code of commit 3873efb6, corrected on 22 December after
three critics read it and a second reading of the money rules (`autobuild/PLAN_REVIEW.md`); the branch scan and Stripe's pages were read then (sections 15, 16). A brief names the
sections its builder reads. `autobuild/SPEC.md` holds the requirements (`Q41.501` to `Q41.529`); this
file holds names, signatures, the settled details and the places where the spec did not match the
code. Where both speak, section 0 here wins. A builder that must differ says so under `Deviations:`.
Paths without a package are under `packages/server/src/advertising/funds/`.

## 0. Corrections of the spec, checked against the code and Stripe's pages

`TADYS01` copies each item as one line into `docs/DECISIONS.md`.

1. **Notification keys are lower case** (`KIND_KEY` in `notifications/kinds.ts`): `advertising.funds.renewed`,
   `advertising.funds.payment_failed`, `advertising.funds.action_needed`.
2. **A notification text can hold only `{record}`, `{actor}` and `{count}`.** Amounts go in as author text: the kind
   `renewed` has `authorText: true`, and the caller passes `text: { title: { en }, body: { en } }` built from the catalog.
3. **A job runs only while the tenant has the job's `feature`, and never for a closed tenant**
   (`packages/jobs/src/run.ts`, `schedules.ts`). So a second job, `advertising.funds-closeout` (feature `core`, once a day),
   finishes what is open for tenants without the key. For closed tenants the webhook, the staff procedure and the deletion do it,
   and since the merge review (finding 1) this second job too: it is `account: 'settles'`, ends collection there and pays back after 7 days.
4. **`commitChange` needs at least one event per change.** Changes without a public event write
   `advertising.funds.updated` `{ what }`, a code only.
5. **The staff permissions belong to step S01, not S04**: role rows, `STAFF_ROLES` and the seed are compared by tests. As in
   migration 1205 the row `owner` gets both names, `support` gets `advertising.read`. **Since the merge review (finding 2) 4106 writes
   none:** main's 3901 and 4101 wrote `advertising.read`, and `owner` holds `advertising.money` by definition, never in its row.
6. **Routing of webhooks**: an invoice event is ours when the **signed payload** has `metadata.kind = 'advertising_funds'`; then
   `syncInvoice` reads the invoice again and believes only that. No extra Stripe call for subscription invoices.
7. **`createPortalLink` makes a link that lives minutes.** It is made when asked for and never stored; `payment_url` holds only the
   hosted page. Calling `setBudget` again with the same values answers the same charge with a fresh link.
8. **More columns.** `ads_funding`: `stopped_at timestamptz`, `next_budget_minor bigint`, `next_from char(7)`. `ads_charges`:
   `lease_until timestamptz`, `synced_at timestamptz`. `ads_refunds`: `via text` (`credit_note`, `refund`), `refund_minor`, `credit_minor`
   (the part to the card and to the credit balance), `synced_at timestamptz`. Reasons in sections 6, 7, 10, 11, 13.
9. **Own refunds are keyed by our id**, `refund:<ads_refunds.id>`: the ledger row is written before Stripe has made anything.
   Losses from outside are numbered, because one can be booked in parts (section 12): `refund:<re_…>:<n>`, `credit:<cn_…>:<n>`,
   `dispute:<dp_…>:<n>`, and for money that comes back `refund_failed:<re_…>:<n>`, `dispute_won:<dp_…>:<n>`.
10. **`alarm.ts` is made in S07a**, which raises the first alarms.
11. **Shared files: allowed** (chain session under `CHAIN_E.md` difference 3, commit ebf73424 on `claude/friendly-knuth-ssi1kl`):
    (a) one import and one line `startFundsPort();` in `packages/server/src/app.ts` (`createApp`) and in `packages/server-admin/src/app.ts`
    (`createAdminApp`), at the end of what is registered there. The call does nothing harmful and never throws, also while
    `advertising.funds` is off or a variable is missing: no hosted app fails to start, and a test proves it. (b) one import,
    one call and the `CONFLICT` answer in `packages/server-admin/src/procedures/delete.ts`; all logic is in `deletion.ts`. TINB2,
    TS6A, TS7A, T11E, T11F and T20E have unmerged work in these files: our lines stay apart from theirs. The ready message names both edits.
12. **There are no tenant procedures**, so no `isolation-inputs/advertising-funds.ts`: the definer function goes into
    `isolation-inputs/platform-api.ts`, the jobs into `isolation-jobs/advertising-funds.ts`, the attacks into
    `packages/server/test/isolation/advertising-funds.test.ts`.
13. **The stand-in has `GET /v1/invoices` and an idempotency store already** (T11C); both are extended.
14. **Acceptance does not run `accept:run --only verify`**: its limit is 1,000 s, this container needs 1,150 to 1,370 s.
15. **Idempotency keys carry the try or the invoice** (section 6), not only the charge: Stripe replays a saved *error* for 24 hours too, so
    a corrected address would go on failing under a fixed key.
16. **A renewal raises the budget only when its month begins** (Q41.515 and Q41.516 say "when paid"). Otherwise next month's money
    could be spent in the running month.
17. **The end of collection is one function** (`windDown`, section 11). A `first` unpaid for 14 days, a paid invoice without money and a
    dispute end collection exactly as a stop does: no renewal, no budget in force, the rest refunded after 30 days. The spec sets only
    `renew = false` for a dispute; then the rest would never be paid back, and an abandoned `first` would become a renewal. The tenant
    starts again by paying.
18. **A failed refund is tried again with `refunds.create`**, not with a second credit note: the credit notes of an invoice cannot pass its
    total, and one on a paid invoice cannot be voided.
19. **Charges whose money was received are read again once a day until 150 days after they were made** (section 10), also void ones: "a lost
    event does no harm" also holds for disputes (possible for 120 days) and dashboard refunds, which no unfinished charge would show.
20. **"Spending may be open" also looks at the booked days** (section 13), not only at 7 days since the stop.
21. **A void charge that was paid all the same** (section 7) stays void, but its money is taken off the charge that replaced it, in the transaction
    that books it, and no replacement is tried before Stripe was told of the void. The spec only books and carries the money: the tenant would pay both at once.
22. **Customer credit is given back when an invoice counts as paid without money** (section 7): Stripe has used it, and nothing may be owed.
23. **One budget also pays for lead finding** (part 39, added on 22 December 2026). Everything about it is in section 17, once; the other sections only point there.
    Where the hand-over of part 39 and an older sentence of this file disagree, section 17 wins.

## 1. Existing code used, one row per need (CHAIN_E difference 5)

| Need | Used |
| --- | --- |
| Stripe client, error classes, types | `stripe` 23.2.0 through `billing/stripe.ts` (`stripeClient`, `createStripeClient`) |
| Signed webhook | `billing/webhook.ts`, `billing/events.ts` (one branch) |
| Tenant and customer | `billing/store.ts`: `customerOfTenant`, `tenantOfCustomer` |
| Page to change address or card | `createPortalLink(tenantId, returnUrl?, deps?)` of `billing/checkout.ts` |
| Injected dependencies | `BillingDeps` of `billing/types.ts`, extended |
| Writing: audit row, outbox, transaction | `commitChange`, `getTenantDb`, `platformApi` of `@erp/db`; ids `newId` of `@erp/db/id` |
| Lock one row, then decide | pattern of `schedule/holds.ts` (`writeHold`) and `workflows/usage.ts` |
| Jobs | `defineJob`, `defineSchedule`, `jobByName` of `@erp/jobs`; form of `jobs/connections-oauth-refresh.ts` |
| Notifications and who gets them | `notify`, `defineNotificationKind`; `tenantAdmins` of `tenant-admins.ts` |
| Exact rounding, digits, currencies | `roundHalfAway`, `currencyDigits`, `isCurrency` of `@erp/money` |
| Amount as text | `Intl.NumberFormat` |
| Texts next to a module | form of `connectors/text.ts` with `locales/en.json` |
| Look up, then create, with idempotency keys | pattern of `packages/server-admin/src/credits/apply.ts` |
| Staff procedures | `adminProcedure`, `impl`, `context.audit`; `staffTenantContext` of `tenant-config.ts` as the form for `getTenantDb` with a staff actor |
| Stripe stand-in | `tools/stripe-mock/server.mjs`, extended by `invoicing.mjs` |
| Property tests | `fast-check` (npm, MIT, development only) |
| Kill-and-repeat measure | `tools/kpi/billing.mjs`, `billing-worker.ts`, `tools/kpi/lib.mjs`, `logRow` of `k3.mjs` |

Not found on `main` or npm for this shape, so written here: the ledger, prepaid charging, refunds.

## 2. Files and the step that makes them

`types.ts` S02 · `ledger.ts`, `book.ts`, `spend.ts` S03 · `fee.ts`, `index.ts` S04 · `deps.ts`, `charges.ts`, `customer.ts`,
`currencies.ts`, `text.ts`, `locales/en.json` S06a · `invoice.ts` S06b · `alarm.ts`, `sync.ts`, `stop.ts` (`windDown`) S07a ·
`events.ts`, giving credit back in `sync.ts` S07b · `agreement.ts`, `failure.ts`, `attempt.ts`, `tell.ts` S08 · `amounts.ts`, `set-budget.ts` S09a · `port.ts`,
`../funds-port.ts` S09b · `../share-port.ts`, `share.ts` S09c, `coverage.ts` (`paidDays`) and `paid_at` S09d, both built **before** S09b · `renewal.ts`, `job.ts` S10 · `refund.ts`, `loss.ts` (`splitLoss`) S11a · `stop.ts` (`stopFunds`) S11b ·
`dispute.ts` S12 · `staff.ts` S13a · `deletion.ts` S13b.
Later steps add exports to `index.ts` and entries to `locales/en.json`. Tests are in
`packages/server/test/advertising/funds/`; the shared helper there is `support.ts` (S06a).

## 3. Types and the pure ledger

```ts
// types.ts
export interface Parts { mediaMinor: number; feeMinor: number; taxMinor: number }
export type LedgerKind = 'received' | 'refunded' | 'disputed' | 'spent' | 'corrected' | 'absorbed' | 'adjusted'
  | 'shared';                                              // S09c: used by lead finding, section 17
export interface LedgerEntry extends Parts { sourceKey: string; kind: LedgerKind; currency: string;
  accountId: string | null; day: string | null; chargeId: string | null; note: string | null }
export interface LedgerView { receivedMinor: number; spentMinor: number; leftMinor: number;
  absorbedMinor: number; feeMinor: number; taxMinor: number; currency: string | null }
/** What a booking needs to know of the ledger. `rest`: received less refunded and disputed of the entry's charge; `taken`:
 * what rows of the entry's kind took from that charge so far; both null when it names none. `known`: its source key exists. */
export interface LedgerState { leftMinor: number; absorbedMinor: number; currency: string | null;
  rest: Parts | null; taken: Parts | null; known: boolean }
export type LedgerErrorCode = 'currency' | 'over_rest' | 'below_zero' | 'bad_entry';
export class LedgerError extends Error { constructor(readonly code: LedgerErrorCode) }
/** What is booked of one account's day: how many rows, and their sum as a positive spending. */
export interface SpendState { rows: number; bookedMinor: number; currency: string | null }
export interface SpendInput { accountId: string; day: string; spendMinor: number; currency: string }
/** The functions of ledger.ts: the cases of S02 take them as a parameter. */
export interface LedgerApi {
  ledgerView(rows: readonly LedgerEntry[]): LedgerView;
  stateFor(rows: readonly LedgerEntry[], entry: LedgerEntry): LedgerState;
  /** The rows to write: the entry, then its `absorbed` row if there is one; [] when known. */
  planBooking(state: LedgerState, entry: LedgerEntry): LedgerEntry[];
  /** The entry of a day's settled total; null when nothing changes. */
  planSpend(state: SpendState, input: SpendInput): LedgerEntry | null;
}
```

**Signs** (`left` is the sum of `media_minor`): `received` +; `spent` − or 0; `corrected` − when the
spending rose, + when it fell; `refunded`, `disputed` − (+ when a refund failed or a dispute was won);
`absorbed` + (− when taken back); `adjusted` either; `shared` − or 0. Fee and tax carry the sign of their row; they are 0
on `spent`, `corrected`, `absorbed`, `adjusted`, `shared`. Amounts are safe integers, −0 is written as 0, else
`bad_entry`. `spentMinor` = −(spent + corrected).

**Rules.** An entry of kind `spent`, `corrected`, `refunded`, `disputed` or `shared` with media below 0 that
brings `left` below 0 is followed by `absorbed` for the difference. One of kind `corrected`, `refunded`
or `disputed` with media above 0 first takes back `min(absorbed, media)`. `received` and `adjusted` take
nothing back. `adjusted` below 0 that would bring `left` below 0 throws `below_zero`. A loss above
`rest` in any part throws `over_rest`. A gain (`refunded`, `disputed` above 0) in any part above `taken` throws `over_rest` too. Another currency than the ledger's throws `currency`. The
`absorbed` row has the key `absorbed:<key of its row>`, the same currency, account, day and charge.

**Spending.** Key `spent:<account>:<day>:<n>`, `n` = rows + 1. First booking `spent`, also with 0; the
same total nothing; another total the difference as `corrected`.

## 4. Booking in the database (`book.ts`, `spend.ts`)

```ts
export interface FundingRow { budgetMinor: number | null; wantedMinor: number | null; currency: string | null;
  nextBudgetMinor: number | null; nextFrom: string | null;
  renew: boolean; refundAfter: Date | null; stoppedAt: Date | null; feeBpOverride: number | null;
  agreedAt: Date | null; agreedBy: string | null; agreedFeeBp: number | null; agreedBudgetMinor: number | null }
/** Makes the row when missing, then locks it `for update`. Every booking and charge starts here. */
export function lockFunding(tx: TenantWriteTx): Promise<FundingRow>;
export function readFunding(db: SqlRunner & { tenantId: string }): Promise<FundingRow | null>;
export function saveFunding(tx: TenantWriteTx, patch: Partial<FundingRow>): Promise<void>;
/** Locks, reads the LedgerState with one statement, writes `planBooking`; [] when known. */
export function bookEntry(tx: TenantWriteTx, entry: LedgerEntry): Promise<LedgerEntry[]>;
export function ledgerOf(db: SqlRunner & { tenantId: string }): Promise<LedgerView>;
export function bookSpend(tx: TenantWriteTx, input: SpendInput): Promise<void>;
```

`bigint` columns arrive as text: read them with one helper that refuses unsafe integers. Lock order:
`ads_settings`, `ads_months` (TADS), then `ads_funding`, then `finder_shares` (part 39, only inside its port); this track itself takes only `ads_funding` (section 17.2).

## 5. Dependencies, changes, events, alarms

```ts
// deps.ts (S06a)
export type FundsPoint = 'claimed' | 'draft' | 'stored' | 'line_advertising' | 'line_fee' | 'finalized' | 'opened' | 'paid'
  | 'void_marked' | 'voided' | 'credit_restored' | 'refund_booked' | 'credit_note';
export interface FundsDeps extends BillingDeps { now?: () => Date; auth?: ClientAuth;
  /** Tests and the measure: called after Stripe answered (draft, line_*, finalized, paid, voided, credit_restored, credit_note) or after a
   * commit (claimed, stored, opened, void_marked, refund_booked), before the next commit or call. */
  at?: (point: FundsPoint) => void | Promise<void> }
export type FundsErrorCode = 'feature_off' | 'account_not_open' | 'agreement_missing' | 'below_zero' | 'spend_open' | 'bad_input';
export class FundsError extends Error { constructor(readonly code: FundsErrorCode) }
export const FUNDS_FEATURE = 'advertising.funds';
export function fundsActor(): Actor;                       // system: userId null, staffId null, newId()
export function fundsOn(tenantId: string, deps?: FundsDeps): Promise<boolean>;
/** `commitChange` on object { kind: 'advertising_funds', id: tenantId }; with no event given it
 * writes `advertising.funds.updated` { what: action }. */
export function changeFunds<T>(db: TenantDb, actor: Actor, change: { action: string;
  apply(tx: TenantWriteTx): Promise<T>; audit?(r: T): Json; events?(r: T): OutboxEvent[] }): Promise<T>;
```

All time decisions use `deps.now()`, never SQL `now()`; `created_at` of a charge is written from it.
Stripe is never called inside a transaction. Events, ids and codes only: `advertising.funds.received`
`{ chargeId, purpose }`, `advertising.funds.failed` `{ chargeId, code }`, `advertising.funds.lowered`
`{ cause: 'refund' | 'dispute' | 'ended' }`, `advertising.funds.updated` `{ what }`.

```ts
// alarm.ts (S07a)
export type FundsAlarmCode = 'invoice_mismatch' | 'paid_without_money' | 'refund_failed' | 'dispute' | 'fee_missing' | 'share_open';   // share_open: S11a, section 17.6
export interface FundsAlarm { code: FundsAlarmCode; tenantId: string | null; chargeId?: string;
  invoiceId?: string; refundId?: string; disputeId?: string }
export function setFundsAlarm(listener: ((a: FundsAlarm) => void | Promise<void>) | null): void;
export function fundsAlarm(a: FundsAlarm): Promise<void>;   // no listener: console.error('advertising.funds.alarm', a)
```

An alarm never throws into its caller and holds no amount and no name.
Since the merge review the listener is `tellStaff` (`tell-staff.ts`), registered by `startFundsPort` unless one listens already: log line, count in `platform.ads_alarms` under `stripe` (migration 4173), error report. The fleet alerts `ads_funds_alarm` and `ads_funds_stranger` come from the count; `funds.get` answers what stands as `alarms`.
Since TADYS14b `invoice_mismatch` and `paid_without_money` are raised once for one invoice and one cause: `ads_funding.alarms text[]` (migration 4109, `alarmed.ts`) keeps those that stand, as `<code>:<invoice>`; an entry goes when a sync finds the invoice right.

## 6. Charges (S06a), the invoice (S06b), attempts (S08)

```ts
// fee.ts (S04)
export function feeOf(mediaMinor: number, feeBp: number): number;                 // roundHalfAway(media × bp / 10,000)
export interface FeeSource { feeBp: number; source: 'tenant' | 'plan' }
export function resolveFee(overrideBp: number | null, planBp: number | null): FeeSource | null;   // 0 is a value
export function feeOfTenant(db: TenantDb, deps?: Pick<BillingDeps, 'platform'>): Promise<FeeSource | null>;
export function setFeeOverride(db: TenantDb, actor: Actor, feeBp: number | null): Promise<void>;
// charges.ts (S06a)
export type ChargePurpose = 'first' | 'renewal' | 'raise';
export type ChargeState = 'draft' | 'open' | 'paid' | 'failed' | 'void';
export type ChargeErrorCode = 'card_declined' | 'action_needed' | 'no_card' | 'tax_location' | 'stripe';
export interface ChargeRow { id: string; purpose: ChargePurpose; period: string; throughMonth: string;
  budgetMinor: number; mediaMinor: number; feeMinor: number; feeBp: number; taxMinor: number | null; currency: string;
  stripeInvoiceId: string | null; paymentUrl: string | null; state: ChargeState; tries: number;
  nextAt: Date | null; leaseUntil: Date | null; syncedAt: Date | null; errorCode: ChargeErrorCode | null; createdAt: Date;
  paidAt: Date | null }                                    // S09d, section 17.3
export interface NewCharge { purpose: ChargePurpose; month: string; throughMonth: string;
  budgetMinor: number; mediaMinor: number; feeBp: number; currency: string }
/** Under `lockFunding`. Fee by `feeOf`, period with `#n`. Media and fee together 0 or under the floor: the row is written as
 * `paid` with media, fee and tax 0, without an invoice, and `applyPaid` is called: such a charge holds at once. */
export function insertCharge(tx: TenantWriteTx, c: NewCharge, now: Date): Promise<{ charge: ChargeRow; events: OutboxEvent[] }>;
/** The one place where a paid charge takes effect: state `paid`, budget in force (section 8), event `advertising.funds.received`.
 * Used by `insertCharge` for 0 and by `syncInvoice`; never for a `void` charge (section 7 has the rule for those). */
export function applyPaid(tx: TenantWriteTx, charge: ChargeRow, now: Date): Promise<OutboxEvent[]>;
export function readCharge(db, id: string): Promise<ChargeRow | null>;
export function unpaidCharges(db, purpose?: ChargePurpose): Promise<ChargeRow[]>;  // draft, open, failed
export function saveCharge(tx: TenantWriteTx, id: string, patch: Partial<ChargeRow>): Promise<void>;
// currencies.ts
export const FUNDS_CURRENCIES: ReadonlySet<string>;        // upper case; Stripe's minor unit = currencyDigits
export function floorOf(currency: string): number;          // 500 for two digits
// customer.ts
export function fundsCustomer(tenantId: string, deps?: FundsDeps): Promise<string | null>;   // Q41.511
export function cardOf(customerId: string, tenantId: string, deps?: FundsDeps): Promise<string | null>; // Q41.510
// invoice.ts (S06b): Stripe's errors are thrown on unchanged
/** 'void': the row is void. 'again': the draft was removed, or another attempt stored its own; the next try goes on. */
export function ensureInvoice(db: TenantDb, charge: ChargeRow, deps?: FundsDeps): Promise<Stripe.Invoice | 'void' | 'again'>;
export type PayOutcome = { paid: true } | { paid: false; reason: 'no_card' | 'not_open' };
export function payInvoice(db: TenantDb, charge: ChargeRow, deps?: FundsDeps): Promise<PayOutcome>;
/** Under `lockFunding`: draft, open or failed becomes `void`; `next_at` = now ("Stripe still has to be told": the void is
 * **unsettled**) when an invoice id is stored, else null: without one there is nothing that could be paid. */
export function markVoid(tx: TenantWriteTx, chargeId: string, now: Date): Promise<void>;
/** Tells Stripe about an unsettled void, then clears `next_at`. 'paid' when the invoice was paid meanwhile: `next_at` stays, the
 * caller calls `syncInvoice`, which settles it (section 7). Throws when Stripe does not answer: the void stays unsettled. */
export function settleVoid(db: TenantDb, chargeId: string, deps?: FundsDeps): Promise<'void' | 'paid'>;
```

`ads_charges` stores the currency in upper case; Stripe gets it in lower case.

**The four calls.** Draft (`stripe.invoices.create`); two `stripe.invoiceItems.create` with `invoice`, `amount`, `tax_code`, `tax_behavior`,
`metadata.part` (only this call takes a tax code with a bare amount); `finalizeInvoice` with `auto_advance: false`; `pay`. Before each call the
invoice is read, and the work goes on from what it already has. Without a stored id the customer's invoices created since
`created_at` less one hour are listed (every page) and the one with this `chargeId` is taken. Before finalising, the invoice must hold exactly the
two lines of the row; else the draft is deleted. An error that lasts while a line is added deletes the draft too.

**A draft that was deleted is made anew by the next try, never in the same one**, whose key would replay the deleted invoice. After the deletion one transaction under the lock
sets `stripe_invoice_id` to null if it still holds that id; `ensureInvoice` answers `'again'`, and the attempt ends as `stripe` with its plan kept. The same when the stored invoice turns
out to be deleted (`deleted: true` or `resource_missing`), so a crash between the deletion and that transaction is repaired by the next try.

**Keys.** `ads:<charge>:draft:<tries>`, `ads:<invoice>:advertising`, `ads:<invoice>:fee`, `ads:<invoice>:finalize:<tries>`, `ads:<charge>:pay:<tries>`.
A new try has a new key, so an old saved error is not replayed; this is safe because the state is read first and one try holds the lease.

**Voiding against a running attempt.** The row decides first, then Stripe:

1. `markVoid` commits under the lock, before anything is said to Stripe.
2. Storing the invoice id is a transaction under the same lock. It is refused when the row is `void` (`'void'`) or already has another id (`'again'`); the attempt then
   deletes its own draft and ends. Storing the state `open`, or a failure, is refused for a void row in the same way.
3. `settleVoid` reads the invoice again: a draft is deleted, an open one voided, a deleted or voided one is settled, a paid one answers `'paid'`; when it changed under the call, it
   reads again (3 times at most). If Stripe does not answer, or refuses because a payment is under way, it throws, `next_at` stays and the job repeats it.
4. **While a tenant has an unsettled void, none of its charges is claimed.** So a replacement has no invoice, no try and no payment before it is known whether the replaced charge was paid.

From the moment the id is stored, Stripe decides whether the void or the payment was first, so there is never a payment we do not see.

```ts
// failure.ts, attempt.ts (S08)
export function chargeErrorOf(error: unknown): ChargeErrorCode;
/** The next planned try after `now`, or null. first, raise: createdAt, +1 day, +3 days. renewal: 5, 3 and
 * 1 day before the first day of `throughMonth` at 00:00 UTC, and 1 day after it. */
export function nextTry(c: Pick<ChargeRow, 'purpose' | 'createdAt' | 'throughMonth'>, now: Date): Date | null;
export interface AttemptResult { state: ChargeState; code: ChargeErrorCode | null; paymentUrl: string | null }
/** Claim, ensureInvoice, payInvoice, syncInvoice, and on failure the state, the event, the message. */
export function attemptCharge(db: TenantDb, chargeId: string, deps?: FundsDeps, opts?: { asked?: boolean }): Promise<AttemptResult>;
```

The **claim** is one transaction under `lockFunding`: `tries + 1` and `lease_until` = now + 10 minutes. `next_at` is only the plan of tries; `lease_until`
alone says that an attempt runs. The claim is refused, and the present state answered, when the row is `paid` or `void`, when `lease_until` lies ahead, when the tenant has an
unsettled void (section 6, "Voiding" 4; `next_at` of the refused charge stays), when the charge's `budget_minor` is above `agreed_budget_minor`, or when `renew` is false. `asked`: a person asked again, so `next_at` is not looked at (the lease is).
The end of an attempt clears the lease in the transaction that writes the outcome; that transaction runs under the lock and never changes a row that is `paid` or `void`.
After a failure `next_at` is `nextTry`; after `action_needed` null (only the customer can go on). `no_card` leaves the state `open`, the others `failed`;
`tax_location` leaves the draft. An error that is no answer of Stripe (network, 429, 5xx) is `stripe` and keeps the plan.

## 7. `syncInvoice` (S07a; S11a and S12 add stages)

```ts
export interface SyncResult { tenantId: string | null; chargeId: string | null; booked: number; state: ChargeState | null }
export function syncInvoice(invoiceId: string, deps?: FundsDeps, opts?: { refused?: string }): Promise<SyncResult>;   // `refused`: section 11, from S11a
```

Reads everything from Stripe first (invoice with all lines, `invoicePayments.list`, from S11a and S12 on refunds, credit notes and disputes). Then **one change under
`lockFunding` books all that this sync found**, planned from the rows as they are under the lock, and stamps `synced_at`. Stages inside it, in order: 1 received, 2 our own refunds, 3 losses
from outside. So nobody ever sees a state between two of them. Without anything to book only `synced_at` is written.

**Stage 1** books `received` by all the rules of Q41.512. It acts when the `received` row is missing, and also when the row is there while the charge is still unpaid or an unsettled void. Then

- the charge is `draft`, `open` or `failed`: `applyPaid`, with its tax;
- the charge is `void`: **it stays void, its money counts, and what replaced it becomes cheaper by it.** In this order:
  1. `next_at` null (the void is settled), `paid_at` (S09d, section 17.3); event `advertising.funds.received`;
  2. while `renew` is true and it is a `first` or `raise`: `budget_minor` rises to the lower of its `budget_minor` and `agreed_budget_minor`, if that is above the budget in force, and `next_budget_minor`, `next_from` are treated as by `applyPaid`; never down;
  3. an unpaid `renewal` of the tenant is `markVoid`: the job makes it anew in phase 3 with the amount from `left`, which holds the money now;
  4. an unpaid `first` or `raise`, when the paid one is a `first` or `raise` too: `markVoid`, and `insertCharge` of a `raise` with the same month, `throughMonth`, budget and percentage and
     `mediaMinor` = its media less the media just paid, at least 0. With 0, or under the floor, it holds at once.
  A tenant has at most one unpaid charge (whoever inserts one voids the other in the same transaction), and here it was never claimed (section 6), so 3 and 4 touch nothing at Stripe. A paid void `renewal` changes no budget; its money is carried over.
- After a stop (`renew` false): `refund_after` = now + 30 days, no budget changes.

Example: 100 in force; raise A to 200 costs 50 and is replaced by raise B to 300 for 100; A turns out to be paid. The budget 200 is in force, B is void, a raise to 300 for 50 is due. Lowered to 80
instead: the budget stays 80 and the 50 are carried over.

**The money covers the total** when `paid + max(0, −starting) − max(0, −ending) − max(0, starting) ≥ total`, with `starting_balance` and `ending_balance` of the invoice, and
`paid` the sum of its `paid` invoice payments made through Stripe (a payment out of band or a payment record does not count). An invoice under Stripe's minimum is marked
paid and the amount is put on the customer's balance as a debit: then this fails, nothing is booked, and in this order

1. **the customer's balance is put back** (S07b): when no payment was made through Stripe and `ending − starting` equals the total, one credit note for both lines in full with `credit_amount` = total, metadata
   `{ kind, tenantId, restores: <chargeId> }`, key `ads:<invoice>:restore`, looked up among the credit notes of the invoice first. Stage 3 leaves it out. When Stripe refuses it, or the numbers are others (marked paid
   out of band), nothing is given back by itself: staff read the alarm;
2. the row becomes `void` and settled; for a `first` or `renewal` that was not void before, collection ends (`windDown`), because the next renewal would do the same again;
3. the alarm `paid_without_money`.

Example: total 1,000, credit 970. Stripe marks it paid and leaves a debit of 30; the credit note of 1,000 brings the balance back to a credit of 970.

A mismatch books nothing, raises `invoice_mismatch` and leaves the row; only an unsettled void is settled, so that it does not block the tenant for ever. An invoice voided in Stripe makes the row `void`.
Repeats change nothing.

## 8. Amounts (S09a, S10): UTC, whole minor units, pure

`daysIn(month)`, `monthOf(date)`, `nextMonth(month)`, `daysLeft(now)` (today included), `shareUp(minor, part, whole)` = the quotient rounded up, by `bigint`.

- **Budget in force** (`inForce(funding, now)`): `next_budget_minor` when `next_from` is reached, else `budget_minor`. `applyPaid`: a renewal for a month ahead with a
  budget above the one in force sets `next_budget_minor` and `next_from`; every other paid charge sets `budget_minor` and clears the two. The job writes the next budget
  over when its month begins; every reader uses `inForce`, so nothing waits for the job.
- first: `shareUp(budget, daysLeft, daysIn)`, plus one budget and `throughMonth` = next month when `daysLeft < 10`; less `left`; never below 0.
- raise: `shareUp(new − inForce, daysLeft, daysIn)`, plus `new −` the budget paid for next month (`next_budget_minor`, else `budget_minor`; before this call lowers it) when the next month is paid; never below 0.
- renewal for month M: `max(0, wanted − max(0, left − need))`. **`need`** = what the budget in force can still cost up to the last day before M, less what is already booked of it:
  `max(0, shareUp(inForce, 1, daysIn) × days after the last settled day − spending booked for those days, all accounts together)`.
  **Last settled day**: the latest of three days: (a) today − 35; (b) the day before collection began, that is before the UTC day of `paid_at` of the newest `first` whose money was received (or that cost 0), for nothing can be spent before the money is there (without `paid_at`: the day the charge was made);
  (c) the smallest of the accounts' latest booked days, **of the accounts whose latest booked day is at most 7 days before the latest booked day of any account**: one that is closed or silent for longer has
  no days to come. Only accounts booked in the last 35 days are looked at; with none, (a) and (b) alone. "Booked" means rows of kind `spent` or `corrected` with an account, never `shared`.
  This is **today's rule**. While lead finding has a share, `need` follows section 17.4, which uses it.
  Examples for 3,100 in December (100 a day), renewal on the 27th, received on 1 December: account A settled to 26 December at 100 a day, B to 20 December with 0: `need` = 11 × 100 − 600 = 500, not 1,100.
  A closed, last booked on 27 November, B settled to 26 December, 1,300 spent in all: `need` = 5 × 100 = 500, of `left` 1,800 are 1,300 carried, 1,800 charged (not 3,100).
- late renewal (after the second day of M, for the running month): `shareUp(wanted, daysLeft, daysIn)` in place of `wanted`, `need` up to yesterday.
- A renewal is made only while `renew` is true, a budget is in force and no `first` is unpaid. A month is **covered** when a renewal for it or a `first` whose
  `throughMonth` reaches it is not `void`. (`paidDays` of section 17.3 is another question: what is *paid*.)

## 9. `setBudget` (S09a) and the port (S09b)

`../funds-port.ts` is word for word the block of Q41.523; `registerFundsPort` replaces what was there.
`startFundsPort(): void` (`port.ts`, exported by `index.ts` and `@erp/server`) registers the port made by `createFundsPort(deps?)`; safe to repeat.

`startFundsPort()` makes no client, reads no variable and never throws (section 0 item 11). `setBudget` in this order: feature (`FundsError('feature_off')`); an account that is open, that is neither `restricted` nor `shut` (`account_not_open`, since the merge review); actor with a user id (`agreement_missing`);
safe integer above 0 (`bad_input`); currency listed and equal to the ledger's and to an unfinished charge's (`reason: 'currency'`); fee (`fee_not_set`); customer (`no_customer`). Then

1. **one transaction** under `lockFunding`: read `unpaidCharges` there, work out the amount, `markVoid` every one that is replaced, write the agreement, `wanted_minor`, `renew` true, `refund_after` and
   `stopped_at` null, bring the present budgets down ("Lower" below), insert the new charge. Nothing can come between the void and the new budget, so no renewal of an old, higher amount survives a lowering;
2. `settleVoid` for **every** unsettled void of the tenant, also one an earlier call left behind; `'paid'`: `syncInvoice`, which counts the money and makes the new charge cheaper (section 7). When `settleVoid` or the sync
   throws, `setBudget` ends here with `paid: false` and no page: the claim would be refused, and the job goes on with both;
3. `attemptCharge` with `asked` of the tenant's unpaid charge **as it is read now** (section 7 may have replaced it); none: everything is paid.

Two calls at once meet on the lock: the second finds the charge of the first and answers it, or replaces it when its budget differs.

- **Which purpose.** `renew` true and a budget in force: raise, lower or the same (compared with the budget in force and the next one). Else `first`.
- The same budget with an unpaid charge: that charge is tried again and answered.
- Lower: `budget_minor` and `wanted_minor` fall at once, nothing is charged. **The budget paid for next month falls too**: every call sets `budget_minor` and `next_budget_minor` to at most the new budget and clears
  `next_budget_minor` and `next_from` when they equal `budget_minor`. So 100 in force, 300 renewed for January, then 50 or 100 asked: 50 or 100 also in January; what was paid is carried over.
- Raise and lower also void an unpaid `renewal` of the old amount; the job makes the new one.
- As built in S09a (`docs/DECISIONS.md`): a raise under the floor holds without payment, and the next raise counts from the budget last *paid for*; an unpaid `first` or `raise` of an earlier month
  is made anew also for the same budget; a call whose budget another call replaced answers amount 0 and no page.
  After its review: a raise of 0 that the money of a replaced charge covered is no free step, so the next raise counts from its budget (told from a free one by its cost, `paidBudgets`); a call that paid the charge of another call, for another
  budget, answers amount 0 too, and `paid` only when a budget at least as high as asked for is in force. An unpaid renewal that is tried again answers `paid: true` while this month still has the lower budget:
  **what holds now is `budgetInForce`, not `paid`**.
- Fee used: `chargeableFee(funding, currentBp)` = the lower of agreed and current; `setBudget` has just
  agreed to the current one.
- `paymentUrl`: for `tax_location` a fresh portal link, for every other unpaid charge its hosted page.

`view`: null without a ledger row; `receivedMinor` is that of `ledgerOf` (one code, no list of kinds: every row but `spent` and `corrected`, so a `shared` row lowers it), without fee and tax and
**without taking off what lead finding may still use**: TADS subtracts `openMinor` itself (section 17.5); takes the funding row `for share`. `budgetInForce(tx)`: `inForce` with its currency, null when none. `summary.nextChargeOn`: the next
day a renewal is made, null without `renew`.

## 10. The jobs (S10, S11b)

`registerFundsJobs()` defines both and their schedules unless `jobByName` knows them, and calls `startFundsPort()`; it is the one line in `registerServerJobs()`.

- `advertising.funds`: queue `automation`, feature `advertising.funds`, every 900 s. Phases in order:
  1. unsettled voids (`settleVoid`; `'paid'`: `syncInvoice`); unfinished charges with an invoice and open refunds **whose `synced_at` is older than 15 minutes**, oldest first, at most 10;
  2. due tries (`next_at` reached, no lease); a `first` unpaid for 14 days: `markVoid` and `windDown`; unpaid charges of a tenant without `renew` voided;
  3. the next budget written over when its month begins; renewals: the unpaid charge a renewal replaces is `markVoid` in the same transaction and settled before the renewal is tried;
  4. `refund_after` reached and spending not open: refunds (S11b);
  5. charges **with a `received` row, whatever their state**, made in the last 150 days, whose `synced_at` is older than 24 hours, oldest first (section 0 item 19).
  It starts nothing new after 4 s or once `ctx.signal` aborts, and then answers `{ again: { afterSeconds: 0 } }`. A continuation starts at phase 1, but what was synced a moment ago is not taken
  again, so every phase is reached. A tenant without an `ads_funding` row costs one read. An error in one item does not stop the others; the run then throws an error that names a class only.
- `advertising.funds-closeout` (S11b): queue `automation`, feature `core`, every 86,400 s. Returns after one read when the key is on or the tenant has no row. Else phases 1, 4 and 5, and
  unpaid charges are voided. It makes no try and no renewal. `account: 'settles'` (merge review): in a closed workspace, until its
  deletion began to remove rows, it runs phase 1, then ends collection as `stopFunds` with `refundNow` does, once
  (`closing.ts`), then phases 4 and 5.

## 11. Stop and refund (S11a, S11b)

```ts
// stop.ts: `windDown` in S07a (sync needs it), `stopFunds` in S11b
/** Under the lock: renew false; budget_minor, wanted_minor, next_budget_minor, next_from null; stopped_at = now unless set;
 * refund_after = the earlier of what is set and now + days; every unpaid charge `markVoid`. Event `lowered` { cause: 'ended' }. */
export function windDown(tx: TenantWriteTx, now: Date, days: 7 | 30): Promise<OutboxEvent[]>;
export function stopFunds(db: TenantDb, actor: Actor, input: { refundNow: boolean }, deps?: FundsDeps): Promise<void>;
// refund.ts (S11a)
/** `failed`: the part of the rest that a credit note of ours already took off the invoice although the card refund failed. */
export interface PaidRest extends Parts { chargeId: string; invoiceId: string; paidAt: string; failed: Parts }
export interface PlannedRefund { chargeId: string; via: 'credit_note' | 'refund'; mediaMinor: number; feeMinor: number }
/** `retry` (staff only): also what failed before. Without it the `failed` part is left out. */
export function planRefunds(leftMinor: number, paid: readonly PaidRest[], retry: boolean): PlannedRefund[];
export type RefundCause = 'stopped' | 'asked' | 'staff' | 'deleted';
/** Media paid back, 0 when nothing can be. `isShareOpen`: lead finding is still under way, so nothing was planned (section 17.6). */
export function beginRefunds(db: TenantDb, actor: Actor, cause: RefundCause, deps?: FundsDeps): Promise<{ refundMinor: number; isShareOpen: boolean }>;
export function continueRefund(db: TenantDb, refundId: string, deps?: FundsDeps): Promise<void>;
```

`PaidRest` comes from the `received` rows, so a paid `void` charge is in it. A second stop with `refundNow` moves `refund_after` forward only. Phase 4 plans
once: when every planned refund has its row, `refund_after` is null, whatever becomes of them. A failed refund waits for staff.

**One refund, in this order.** (0) Once per `beginRefunds`: a transaction that calls `settleShare` (section 17.6). (1) `syncInvoice` of the invoice, so that losses from outside are known. (2) `creditNotes.preview` gives the tax and what the card and the balance get. (3) One transaction under
the lock calls `settleShare` again, plans again, writes the `ads_refunds` row (`sending`, `via`, `refund_minor`, `credit_minor`) and the ledger row `refund:<ads_refunds.id>`, event `lowered`. (4) `creditNotes.create`, key `ads:refund:<id>`,
metadata `{ kind, tenantId, refundId }`. States: `sending`, then `waiting` (`pending`, `requires_action`) or `done` (`succeeded`), or `failed` (`failed`, `canceled`).

- **Looking for it at Stripe** is one function for every purpose, `findRefund(row, facts)`: with `via: 'credit_note'` among the credit notes of the invoice, with `via: 'refund'` among the refunds of its payment
  intent (`refunds.list`), every page, by `metadata.refundId`. A `sending` row is looked for before each call, so an answer that was lost, also longer ago than 24 hours, never pays twice.
- **Stripe refuses** (a definite 4xx, not 409 or 429): look for it once more; if it is not there, the refund is `failed`, the whole row is booked back
  (`refund_failed:<id>`) and the alarm `refund_failed` raised. **This is done by a sync that is told so** (`syncInvoice(invoiceId, deps, { refused: id })`, stage 2), never by a transaction of its own: a refund made outside may
  have been the reason, and stage 3 books it in the same change. Network errors, 429 and 5xx leave `sending`: the next sync looks for it and goes on, or makes it.
- **The refund fails later.** The credit note stays and its balance part reached the customer. Only the card part is booked back, split by `splitLoss` over the parts of the row.
- **Trying again** (staff only): what a credit note already covers (`failed`) goes out by `refunds.create` on the payment intent of the invoice, a new row with `via: 'refund'`, metadata and key as above; what lies
  above it by a new credit note. Media, fee and tax of such a row are in the proportion of the failed one. **The credit note for the rest is made first**, then the `refunds.create`: Stripe takes refunds
  of the Refund API off what can still be credited, so the other order is refused (TADYS05b). `planRefunds` lists them in that order per invoice.
- **A refusal ends it.** A retry that is refused, or a credit note that is refused after a retry, ends in `failed` with one alarm: the booking is reversed once, there is no second booking, no other way is tried in the
  same call, and no job takes it up again. When `creditNotes.preview` already refuses (a definite 4xx), nothing is booked: the `ads_refunds` row is written as `failed` with tax, card and balance part 0, no ledger row,
  one alarm. Such a row has no credit note and so is in no `PaidRest.failed`; it counts as "has its row" for phase 4, which therefore does not loop.

## 12. Losses from outside (S12; `splitLoss` in S11a)

`splitLoss(rest: Parts, lossMinor: number): Parts`: in proportion to the rest, media rounded up, then fee, tax what remains; no part above its rest; a loss above the rest is cut to it.

**Whose a refund is.** Ours: `metadata.refundId`, or the refund of a credit note with our `refundId`. A credit note with `metadata.restores` is no loss (section 7). Every other refund and credit note is from outside.

**Losses from outside are compared, not counted**: refunds, credit notes and disputes by the same function. For each object of the invoice, oldest first,

- the **target** is what Stripe has taken for it now: a refund its amount while it is not `failed` or `canceled`, else 0; a credit note the part that went to the customer's balance; a dispute what is **withdrawn less what was
  reinstated**: 0 before money moved, `dispute.amount` (in the currency of the charge) while all of it is withdrawn, 0 when all of it came back, and **between the two when a part came back**. A *lost* dispute can return
  part of the money (a payment refunded in part before; Stripe's page `disputes/best-practices`), so the state `lost` decides nothing. The `balance_transactions` of a dispute are in the currency of our Stripe account, so they give
  only the proportion: `won` is 0; else `shareUp(dispute.amount, out − back, first)`, at least 0 and at most `dispute.amount`, with `out` and `back` the sums of the withdrawn and the reinstated amounts and `first` the first withdrawal,
  all without Stripe's fees. Example: 1,000 disputed, 1,100 dollars out, 330 back: target 700;
- **booked** is the sum of the ledger rows with its keys (section 0 item 9), read under the lock;
- a target above it is booked as a loss, as far as the rest of the charge allows; one below it as money that came back. `<n>` is the number of its rows + 1.

So a part that did not fit is booked by the next sync that finds room. That matters after a refund of ours failed because of the dispute (`charge_for_pending_refund_disputed`) or was refused because staff had refunded
in the dashboard: stage 2 books the money back and stage 3 takes it **in the same change**, and `left` never shows money Stripe has taken. Example: 1,000 paid, our refund of 800 booked and `sending`, 1,000 refunded in
the dashboard: 200 are booked for it (`:1`); ours is refused: 800 back and 800 for the outside refund (`:2`), `left` 0 throughout.

The **first** ledger row of a dispute comes with `windDown(…, 30)`, the alarm `dispute` and the event `lowered` with cause `dispute`; later rows do not, for the tenant may have started again. When a change as a whole
raises `left` of a stopped tenant, `refund_after` = now + 30 days again.

## 13. Staff and deletion (S13a, S13b)

**Spending may be open**: `spendOpen(f: { stoppedAt: Date | null; everReceived: boolean; lastDays: { accountId: string; day: string }[] }, now)` in `spend.ts`
(S11b), pure, used by phase 4, staff and the deletion. False when the tenant never had a `received` row. Else true while

- it is not stopped, or stopped less than 7 days ago; or
- an account with a booked day in the last 35 days has its latest booked day before the last day of the stop (`lastDayOfStop`: the UTC day 14 hours after `stopped_at`, the latest day it can have been in any zone; since the merge review): spending of its last days is still missing.

The 35 days bring every case to an end, also a closed tenant, for which no job of TADS runs any more. **TADS must book every day of every managed account up to and including `lastDayOfStop`, the UTC day 14 hours after the stop, 0
included** (behind UTC these are one or two days after the account's own day of the stop; all are over within 3 days); otherwise a refund waits up to 35 days.

```ts
// staff.ts: engine functions the staff handlers call; amounts and ids, no names
export function fundsOverview(db: TenantDb, deps?: FundsDeps): Promise<FundsOverview>;
export function fundsRows(db: TenantDb, q: { cursor?: string; limit?: number }): Promise<{ rows: LedgerRowOut[]; nextCursor: string | null }>;
/** Money put in also makes an unpaid renewal anew (section 17.7). */
export function adjustFunds(db: TenantDb, actor: Actor, input: { mediaMinor: number; reason: string }, deps?): Promise<{ leftMinor: number }>;
export function staffRefund(db: TenantDb, actor: Actor, deps?): Promise<{ refundMinor: number }>;
export function ledgerSpendOf(db: TenantDb, q: { accountId: string; month: string }): Promise<{ spentMinor: number; currency: string | null }>;
// deletion.ts
export class FundsNotSettledError extends Error { constructor(readonly reason: 'advertising_not_settled' | 'advertising_refund_open') }
export function settleFundsForDeletion(tenantId: string, deps?: FundsDeps): Promise<void>;
```

Deletion always comes to an end: no row in `ads_funds` and `ads_charges`: return without a Stripe
call. Else tell Stripe of voids and sync every charge with an invoice; not stopped: stop it (system actor, `refundNow`) and refuse
`advertising_not_settled`; `spendOpen`: the same refusal; lead finding still under way (`isShareOpen`, section 17.6): the same refusal; else void unpaid charges and refund with
cause `deleted`; a refund `sending` or `waiting`: `advertising_refund_open`. A `failed` refund refuses while
its money is still refundable; staff either call `funds.refund` (tries again with a new row) or, having paid by
hand, take the amount out with `funds.adjust`. Then nothing is refundable and the deletion goes on.

With many invoices this takes several calls (TADYS14b): a call begins nothing new after 14 s and refuses, the next goes on where it stopped; an invoice counts as read for 7 days (`READ_DAYS`); a call with time left reads the others again. Refunds are written in batches of four.

## 14. Tests and measures

- `support.ts` (S06a): `fundsRig()` = the stand-in on port 0, a client, one clock for both (the rig's
  `now` and `POST /mock/clock`), `tenant({ card?, address?, feeBp?, currency? })` with a member, an
  organisation row with its Stripe customer, the key switched on by an override; `deps(at?)`;
  `deliver(event)` through `onBillingEvent` from S07b on. Each file makes its own tenants and plans.
- Vitest's limit is 5 s a case, stays so, and cases double under load. So **each case takes under 2 s alone**; one that takes over 1 s is also shown to pass
  `node tools/test/under-load.mjs --runs 20 --file <file> --name '<case>'`. One stand-in per file, no sleeping. Volume belongs in `tools/kpi/ads-funds.mjs`.
- A crash is `at` throwing at a point; the same function is then called again. A race is `at` waiting at a point while the other call runs.
- The local databases fill with closed test tenants, and `tools/db/prune-test-tenants.test.ts` then runs into its limit. Before a full run, after many runs of your own:
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (with plain `node` it fails; it leaves tenants closed in the last 5 minutes).
- `describe` titles named in a brief are required, and every case in them must have run and passed: the gate looks for them.

## 15. Stripe's pages, read on 22 December 2026

Each is `https://docs.stripe.com/<page>.md` and answers in this container. These points are settled; read a page again only for more. **Save a long page to `.tmp` and `grep` it**
(`api/events/types` is 53 KB, `error-codes` 39 KB); from S06a on look first at the commented routes of `tools/stripe-mock/`.

| Point | Page |
| --- | --- |
| The first answer of a key is saved after execution began, errors and 500 included, for at least 24 hours; failed parameter checks, 429 and a request in conflict with a running one (409, `idempotency_key_in_use`) are not saved; GET and DELETE take no key | `api/idempotent_requests`, `error-low-level` |
| After a 500 the outcome is unknown: read the object before trying with a new key | `error-low-level` |
| `auto_advance: false`: no finalising, no charge, no retry, no reminder by Stripe | `invoicing/integration/automatic-advancement-collection` |
| Finalising by API without a usable customer address: 400 `customer_tax_location_invalid`, and the invoice stays a draft; it can be finalised after the address is corrected | `tax/customer-locations` |
| Only drafts can be deleted, only finalised invoices voided | `api/invoices/delete`, `api/invoices/void` |
| The credit balance is used by the next finalised invoice in its currency and cannot be steered; a too small amount due marks the invoice paid and becomes a debit on the balance (`invoice_too_small`) | `invoicing/customer/balance` |
| Minimum by currency and by settlement currency of our account (US account, dollars): 0.50 USD, 175.00 HUF | `currencies` |
| ISK and UGX are written with two decimals although they have none; HUF and TWD charge with two | `currencies` |
| Payments of an invoice, and the invoice of a payment intent: `invoicePayments.list` with `invoice` or `payment[type]=payment_intent` | `api/invoice-payment/list` |
| `refund_amount` + `credit_amount` + `out_of_band_amount` = `post_payment_amount`; refunds made by the Refund API lower what can be credited | `api/credit_notes/create` |
| The credit notes of an invoice cannot pass its total; a credit note is voided only on an open invoice | `invoicing/dashboard/credit-notes` |
| Refund states `pending`, `requires_action`, `succeeded`, `failed`, `canceled`; reasons include `charge_for_pending_refund_disputed` and `insufficient_funds` (after 45 days) | `api/refunds/object`, `refunds` |
| `charge_disputed`: a charged-back payment cannot be refunded | `error-codes` |
| A credit note on a paid invoice may go to the customer's balance in whole or in part (`credit_amount`), also where a credit balance had paid it; an undone balance entry needs a new one | `invoicing/dashboard/credit-notes`, `invoicing/customer/balance` |
| Refunds of a payment intent: `refunds.list` with `payment_intent`; a deleted draft is gone for good | `api/refunds/list`, `api/invoices/delete` |
| A dispute can be partial; inquiries have states `warning_…` and move no money; `balance_transactions` shows withdrawn and reinstated funds | `api/disputes/object`, `disputes/how-disputes-work` |
| The twelve events of Q41.513 exist under these names | `api/events/types` |

Not settled by a page, so for the live check (`pnpm test:live ads-funds`): whether the metadata of an invoice item stands on the invoice's line; whether `starting_balance` and `ending_balance` behave as section 7 says
for a too small amount, and whether the credit note over the whole invoice then brings the balance back; the order of events around a failed refund.

## 16. Unmerged work in the files we edit (compared with `main` on 22 December 2026)

| File | Branches |
| --- | --- |
| `billing/events.ts`, `credits/compute.ts`, `tools/stripe-mock/server.mjs`, `notifications/kinds.ts` and its texts, `api-contract-admin/src/roles.ts`, `coverage.test.ts`, `staff-roles.test.ts` | none |
| `procedures/delete.ts` | T20E (one line lower down); T11F moves the whole deletion to `lifecycle/delete.ts` |
| `api-contract-admin/src/contract.ts`; its `contract.test.ts` | T11E, T11F, T13E; T11E |
| `server-admin/src/procedures/index.ts`; `audit.ts`; `gate.test.ts`, `no-record-data.test.ts` | T11E, T13E; T11E, T12G; T11E, T13E |
| `server/src/app.ts`; `server-admin/src/app.ts` | TINB2, TS6A, TS7A; T11E, T11F, TS6A, TS7A |
| `features.ts` and `packages/api-contract/test/contract.test.ts` | c-T14E, T13D, T13E, T13F, T20E, TINB2, TINT, TS6A, TS7A |
| `jobs/index.ts`; `server/src/index.ts` | TINT; c-T14E, T11E, T13E, TS6A, TS7A |
| `packages/db`: `schema/tenant.ts`, `tenant-tables.ts` and its test, `tenant-rows.ts`, `client-role.extras.json` | c-T14E, T13D, TINB2, TINT, TS10A, TS6A |
| `packages/db/src/contract.ts`, `platform-api.ts`; `isolation-inputs/platform-api.ts`, `client-functions.test.ts` | T12G, T20E, TINB2, TS10A, TS6A, TS7A, TS9A |
| `server/src/testing.ts`, `test/billing/support.ts` | c-T14E, T13D, T13E, T20E, TINT |
| `pnpm-workspace.yaml`, `tools/checks/pins.mjs` | T12E (and TADK, the same line) |

TADH, TADW, TADK had not reached these files on that day. An edit of ours stays lines in a list or one branch.

## 17. The share of lead finding (part 39): the one place for it

Written on 22 December 2026 from the hand-over of part 39, final text of that day. A tenant's one budget pays for advertising and for lead finding. The money stays in this ledger; part 39 (track TLFM) says through a
port how much of it is kept, and books what it used. **With no port registered, or one that answers 0 and 0 and `settled`, every amount and every charge and refund row of this track is what it is without this section.** Tests prove that. The one exception is the guard of 17.2: no port, but a `shared` row or the key `finder.core`.

### 17.1 The ledger kind `shared` (S09c)

What lead finding used: `media_minor` − or 0, fee and tax 0, **no charge and no account**, `day` allowed, source key `finder:<day>:<n>`. Else `bad_entry`. It is booked with `bookEntry` by `packages/server/src/finder/money/` only, but for the row of 0 that marks a raised alarm (17.6).

- `ledgerView` and the SQL `VIEW` take as received every row that is not `spent` or `corrected`, so they need no change and a `shared` row lowers `receivedMinor` and `leftMinor` by its amount.
- `absorbedBy` treats every kind but `received` and `adjusted` as a loss or a gain, so a `shared` row the ledger has no money for is followed by `absorbed`: our loss, and the booking never fails for lack of money.
- `rest` and `taken` go by the charge, `bookSpend` by the account: neither sees a `shared` row. `splitLoss` neither. Refundable is the lower of `left` and the rest of the paid invoices, so what was used is not paid back.
- **Migration 4107**, `4107_ads_funds_shared.sql`, puts the kind into `ads_funds_kind_check`. 4105 is not edited: it is applied in databases that exist (`MigrationChangedError`), and `docs/HOWTO.md` forbids it.
  The same list stands in `packages/db/src/schema/tenant.ts`, the type in `types.ts`, the shape in `isWellFormed`.

### 17.2 The port and the locks (S09c, S09d)

`../share-port.ts` holds the block of Q41.529 word for word, comments included, so that the later merged file can replace it without a difference. S09c built it with the hand-over's first text; **S09d brings in the final one**. What the block does not say stands word for word in the
comment at the head of the file (the gate looks for it there, and compares the block by itself):

> `view` and `settle` lock nothing but `finder_shares` and finder tables after it, and call nothing that locks. (`budgetShareChanged` and the watchdog run later, in a
> transaction of their own.) `view` reads only; only `settle` writes, and its caller holds `ads_funding` for update.

`share.ts` is the only file of this track that calls the port:

```ts
/** What lead finding claims of this month and keeps open; 0 and 0 without a port. A negative or unsafe answer throws. */
export function shareView(tx: TenantWriteTx, now: Date): Promise<{ claimedMinor: number; openMinor: number }>;
/** Whether the tenant has the feature key `finder.core`. Read BEFORE the transaction, as `fundsOn`; also for a closed tenant. */
export function hasFinderKey(tenantId: string, deps?: Pick<FundsDeps, 'platform'>): Promise<boolean>;
/** The port's answer. Without a port: 'open' when the ledger holds a `shared` row or the tenant has the key, else 'settled'. */
export function settleShare(tx: TenantWriteTx, hasKey: boolean): Promise<'settled' | 'open'>;
/** A port is registered, or the ledger holds a `shared` row other than the marker `share_open:`, or the tenant has the key: when none, a refund makes no transaction for it (17.6). */
export function hasShare(tx: Reader, hasKey: boolean): Promise<boolean>;
```

- **The two amounts**: `claimedMinor` is what lead finding takes from the month's budget; `openMinor` is money kept free for it that the ledger does not show yet.
- **Which month.** `shareView` asks `view` once, with **the present UTC month alone**, for both amounts. The months decide `claimedMinor` only, as the highest claim over them: a larger share that begins next month would make advertising's part of *this* month look smaller, and the
  next charge too low. TADS's helper `shareMonths` is for its guard, which compares several months with one total; this track does not use it.
- **Lock order: `ads_settings`, `ads_months`, `ads_funding`, `finder_shares`.** This track never takes the first two (they are TADS's) and always has `ads_funding` (`lockFunding`) before it calls. If the port locked `ads_settings` or `ads_months`, the order
  would be turned round. `settle` books with `bookEntry`; that takes `ads_funding` once more, which its caller already holds for update, so it waits for nobody and is no exception. `view` must not call it: a caller of TADS may hold the row only
  `for share` (`view` of the funds port), and two such callers that both go on to `for update` block each other for ever.
  When part 39 books by itself it calls `lockFunding` before it locks `finder_shares`.
- **`settle` can be repeated**: after a commit it finds nothing more to book, and once settled it goes on saying `settled`.
- **Part 39 registers its port with `startBudgetShare()` in `createApp`, `createAdminApp` and `registerServerJobs`**, like `startFundsPort` (section 9), and proves it with a test: `funds.refund`, `funds.adjust` and the deletion run in the staff app.
  A process without it would take the share for 0 and pay back money for letters already sent, also before the first `shared` row is booked. This track guards it too: no port, and a `shared` row or the key
  `finder.core`, is `open`. `shareView` still answers 0 and 0 without a port: it only sizes a renewal, and that is then today's rule. Without a stop such an `open` never ends; that is right, for a running tenant is not refunded.
- **The key is read outside the transaction.** A `TenantWriteTx` knows no features, and nothing joins platform and tenant tables. `hasFinderKey` asks `platformApi().tenant_runtime(tenantId)` and looks for the text `finder.core` in `features`, without a look at the
  status: a closed tenant's letters were sent too. **While no track has defined the key** the answer is false: no plan can hold it (`platform.plan_features` refers to `platform.features`), and `features` is a list of texts, not of `FeatureKey`, so it compiles and nothing changes.
- The port is called inside a transaction, so it never calls out of the database.

### 17.3 Which days of a month are paid: `paidDays` (`coverage.ts`, S09d)

**This is the one place for the definition**; every other text only points here. It replaces `paidThrough`, which S09c built, and `monthMedia`, which was never built.

```ts
/** How many of the month's days (UTC, 'YYYY-MM') the money covers, from the day it was there to the end of the month, both included. */
export function paidDays(tx: Reader, month: string, now?: Date): Promise<{ days: number; of: number }>;
```

`of` is the number of days of the month. It is no amount: part 39 multiplies percentage × budget × `days` ÷ `of`. It locks nothing; a caller that decides by it holds `ads_funding`. `days` is the first of these that fits:

1. **`stopped_at` is set: 0 for every month**, whoever stopped (the tenant, a dispute, an abandoned `first`: all go through `windDown`).
2. **The tenant has no charge at all**: money from staff counts, for the present month only (`now`); another month is 0. The day is that of the oldest `adjusted` row above 0 (its `day`, which `adjustFunds` writes from the track's clock; without one the UTC day of
   `created_at`): put in in an earlier month, the whole month counts, in the present one the days from that day on. 0 when the `adjusted` rows together are not above 0.
3. **Else the charges whose money came decide.** A charge counts when `paid_at` is set, it is a `first` (also a void one) or a `renewal` that is not void, and it belongs to the present order: it was made with or after the newest `first` of any state, or **it is a void `first`
   and its `paid_at` is not before** the moment that newest one was made (its money then went into the present order: `countVoid` puts a budget in force and makes the charge that replaced it cheaper). A `renewal` made before the newest `first` never counts. So a renewal paid before a stop does not count after a new start, a new `first` that is not paid yet gives 0, and a replaced `first` that turns out to be paid does count.
   - It covers: a `first` every month from its `period` to `through_month`, a `renewal` its `through_month`.
   - For a month it covers: paid in an earlier month, `of`; paid in this month, the days from the UTC day of `paid_at` on, that day included; paid later, 0. Several: the highest. None: 0.

What follows from it: a charge of 0 is paid at once and counts like any other, so money carried over and `adjusted` need no rule. **A `raise` never counts and a lowering changes nothing**: neither pays for a month that was not paid.
A void `renewal` does not count: its money is in `left` and makes the next renewal cheaper. The answer for a month does not change as the month goes on, nor afterwards, until a stop or a new start; only a payment that comes raises it from 0.

**`paid_at` (migration 4108, S09d)**: `ads_charges.paid_at timestamptz`, may be null, no default, no check. It is the moment this track learned of the money, by the track's clock (`now` of the change, never SQL `now()` and not Stripe's time): from then on it could be spent. It is written in the
change that books the money, only where it is still null, and never changed afterwards: in `applyPaid` for every charge that becomes `paid`, a charge of 0 too, and **in `countVoid` of `sync.ts` for a void charge whose money came** (`applyPaid` throws for those), before its first return, so also after a stop.
Rows that were paid before the column keep null and count as not paid; there are such rows in tests only, nothing is in production. No row is filled in by guess.

Examples, by the day of payment:

| Case | December | January |
| --- | --- | --- |
| `first` made and paid on 10 December | 22 of 31 | 0 |
| `first` made on 10 December, paid on the 14th | 18 of 31 | 0 |
| `first` made and paid on 28 December, through January | 4 of 31 | 31 of 31 |
| the same, paid on 2 January | 0 | 30 of 31 |
| the first row, then the renewal of January paid on 27 December, also with a charge of 0 | 22 of 31 | 31 of 31 |
| the first row, that renewal unpaid until 8 January | 22 of 31 | 0, then 24 of 31 |
| paid for January, stopped on 5 January | 0 | 0 |
| started again on 12 January, the new `first` paid on the 13th | 0 | 19 of 31 |
| the same, but what was left covers the new `first` (a charge of 0) | 0 | 20 of 31 |
| `first` A of 1 December unpaid, stopped on the 3rd, `first` B made on the 10th, A turns out to be paid on the 10th | 22 of 31 | 0 |
| the same, but A's money came on the 5th, before B: it lowers B only | 0, B's days once B is paid | 0 |

### 17.4 The renewal (S10)

`renewal for M = max(0, wanted − max(0, left − need))` as in section 8. With `claimed` and `open` of `shareView`, read under the lock in the transaction that makes the renewal, and `ads(b)` = today's rule of section 8 for a budget `b`
(`max(0, shareUp(b, 1, daysIn) × days after the last settled day − spending booked for those days)`):

0. **M is paid already**, `paidDays(M).days` above 0: its money came with a void `first` (sections 7 and 8), and no renewal or `first` that is not void covers it: `need = ads(inForce)`. The port reads the same `paidDays`, so its `open` then holds M's own share, and `wanted` holds it too:
   kept twice, the tenant would be charged a whole share too much.
1. No port, or `claimed` and `open` both 0: `need = ads(inForce)`. Nothing changes, also for a tenant without any account.
2. Else, **no account has a booked day in the last 14 days** (none on or after the day 14 days before today) **and the newest `first` whose money came was made more than 14 days before today**: `need = open`. Nothing manages an account there, no day would ever be
   settled, and the rule would collect more every month. (Until day 14 of a tenant an account may still be starting, or its days not be settled yet: rule 3, which then counts from the beginning of collection.)
3. Else `need = max(ads(inForce), ads(max(0, inForce − claimed)) + open)`.

A `shared` row, also one with a `day`, is neither spending booked nor a settled day. A late renewal uses the same `need` up to yesterday. `wanted` stays the whole budget: it holds the share.

An account that is paused is booked with 0 every day, and days settle within 7: it always has a booked day in the last 14, so rule 3 holds, with only its unsettled days in `ads`. When no figures come for more than 14 days although accounts run, rule 2 takes the tenant for one without accounts;
the next charge is then too low, with the same effect as below.

**An account that starts late.** TADS books every day of an open managed account, also with 0, and 0 for the day before its first day (`bookSpend`). That is a settled day, so rule 3 counts from the account's first day. Without that booking, and more than 14 days after the beginning, rule 2 takes its tenant for one without accounts and keeps nothing for its first days. The next month is then collected too low, at an even pace by the days between its start and the end of
the month, at most by the budget less `claimed`. Nothing is spent that was not paid for: the guard goes by the money received, so advertising only pauses earlier, and the renewal after that asks for the whole budget again. Example: collection
since 1 December, first day of the account 22 December, nothing booked by the 27th, lead finding used 100.00 of 400.00: `need` 300.00, charge 400.00; advertising uses 193.60 by the 31st, and January has 806.40 instead of 1,000.00.
With TADS's booking of 0 for 21 December: `need` = 10 × 19.36 + 300.00 = 493.60 by the second part of rule 3, 10 × 32.26 = 322.60 by the first, so 493.60; charge 593.60, and January has 1,000.00.

### 17.5 One example for all (budget 1,000.00, share 400.00, 27 December)

Paid 1,000.00 on 1 December. Advertising is settled to 25 December at 500.00; lead finding used 100.00 and booked it. `claimed` 400.00, `open` 300.00.

| Figure | Amount | Who works it out |
| --- | --- | --- |
| `left` | 1,000 − 500 − 100 = 400.00 | ledger |
| `receivedMinor` of the port's `view` | 1,000 − 100 = 900.00 | S09b |
| money the guard may use | 900 − 300 = 600.00, of which 500.00 are spent | TADS |
| `ads(1,000.00)`: 32.26 × 6 days | 193.56 | S10 |
| `ads(600.00)`: 19.36 × 6 days, plus `open` | 116.16 + 300.00 = 416.16 | S10 |
| `need`, carried, charge | 416.16; 0; **1,000.00** | S10 |

With today's rule alone the charge would be 793.56 and January 206.44 short once lead finding uses its 300.00. Lead finding books 50.00 more: `receivedMinor` 850.00, `open` 250.00, the guard still sees 600.00.
Taking `openMinor` off inside the port's `view` as well would count it twice.

Rule 2: nobody manages an account; lead finding has booked 300.00 of 400.00: `left` 700.00, `need` = `open` = 100.00, carried 600.00, charge 400.00.

### 17.6 Paying back (S11a, S11b, S13a, S13b)

Money for letters that are sent but not booked yet must not go back. So **every refund of ours first calls `settleShare`**: the planned one, the closing job's, `funds.refund` by staff, and the deletion.

- **First under the lock, in both transactions: `renew` is true, so the tenant has started again: nothing is asked, planned or booked**, and the answer is 0. Else a restart between the job's look and the refund would close the running month of
  lead finding and pay back money that the new `first` was already made cheaper by.
- **With nothing to refund the port is not asked** (a plan from `left` as it is; `settle` can only lower it), except for cause `deleted`. So `funds.refund` for a tenant whose money comes only from staff, for whom `spendOpen` is always
  false, never closes its month. **When `hasShare` is false (no port, no `shared` row, no key `finder.core`) there is no first transaction**, so no audit row and no event that was not there before. `hasFinderKey` is read once, before the first transaction.
- It is called in `beginRefunds` twice, each time after `lockFunding` and before `left` is read: in a first transaction, before anything is asked of Stripe, and in the transaction that plans again and writes the rows, for something may have been
  used in between. A refund that is already `sending` goes on without it.
- **`open`: no refund is planned or booked, but what `settle` booked is kept.** So the transaction commits and the refusal follows after it; an error thrown inside `apply` would undo the bookings. `beginRefunds` answers `isShareOpen: true`;
  `refund_after` stays, and the job asks again at its next run; `staffRefund` throws `spend_open`; the deletion refuses `advertising_not_settled`.
- **`spendOpen` is asked first, always.** `settle` closes lead finding's month, so it is never called for a tenant whose refund is refused anyway (not stopped, or days of advertising missing), and there is no earlier question by a job: part 39 watches its own first days after a stop and raises its own alarm.
- **`open` is reported, and comes to an end.** Its age is read from `stopped_at`: part 39 promises to settle within about a day of the stop. An `open` answer
  1. at least **2 days** after `stopped_at` raises the alarm `share_open`, once for each stop. Nobody asks before `spendOpen` is false, so with a paid tenant the alarm comes the first time the job looks at a refund that is due, on day 7 or later (agreed with part 39);
  2. less than **35 days** after `stopped_at` (the same 35 days as `spendOpen`) holds the refund and the deletion;
  3. from 35 days on is taken for `settled`: `beginRefunds` goes on (`isShareOpen: false`), what `settle` booked is kept, and the alarm is raised now if it was not before. What is booked later is our loss (`absorbed`). It is bounded: after a stop no hold is taken, so only what was held at the stop can still be charged, one letter for each mailbox and one call entry for each hand-over under way.

  **"Once" is kept by the ledger**, without a column: the transaction that sees the `open` books a `shared` row of 0 with the key `share_open:<stopped_at as ISO text>` (the currency of the ledger, else of the funding row), and the alarm is raised after the commit
  only when `bookEntry` wrote it. It changes no total; a new stop has a new key. It is the only `shared` row this track writes itself. A process that dies between the commit and the alarm loses that alarm, as with every other alarm here.
  The rule stands in `refund.ts`, so the job, the closing job, staff and the deletion share it. A tenant that was never stopped is not concerned: `spendOpen` or the check of `renew` refuses it first, or nothing can be refunded.
- A loss from outside (section 12) asks nobody: that money has already left. It takes the whole rest of the charge, also what lead finding used of it, and the difference is `absorbed`: **we bear it**, until the dispute is won.
  Example: 1,000.00 paid, 400.00 `shared`, 1,000.00 disputed: `left` 0, `absorbed` 400.00; won: `left` 600.00, `absorbed` 0. What is booked after the dispute is ours too.

### 17.7 Money put in by staff (S13a)

A tenant whose money comes only from `funds.adjust` would stand still after its first unpaid renewal, since an unpaid renewal covers its month. So when `adjustFunds` **wrote a row above 0**, `renew` is true and the key is on, the
same transaction does `markVoid` for the unpaid renewal and makes it anew by the job's own function (`renewIn` of `renewal.ts`) from what is `left` now, for the month of the voided one; is that month over, none is made here and the job makes the one that is due. With enough at hand its charge is 0: `paid` at once, the budget holds, `paidDays` of its month is no longer 0,
the message `renewed` is sent. Else a smaller renewal is due. After the commit Stripe is told of the void (`settleVoid`); when it is silent the job does it. A repeat of the same request makes nothing anew. Money taken out changes no renewal. The `adjusted` row carries its UTC day by the track's clock in `day`, for `paidDays` (17.3).
