// Types and error classes of docs/contracts/tenancy.md. The document is the specification; this
// file is its TypeScript form. Implementing steps may add members, never rename or remove one.

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };
export type Row = Record<string, unknown>;

/**
 * The five database roles: `erp_client`, `erp_admin`, `erp_ops`, `erp_migrator` and `erp_dispatch`
 * (tenancy.md §1). `ops` is the background work of the staff side on tenant databases, reached only
 * through its own addresses (§4.1). `dispatch` reaches only schemas `jobs` and `pgboss` of a tenant
 * database (§1.8): no tenant data, no platform database. A sixth login role, `erp_finder_import`
 * (§1.10), is not one of these: only the import of the place catalogue (`tools/finder`) signs in as
 * it.
 */
export type DbRole = 'client' | 'admin' | 'ops' | 'migrator' | 'dispatch';

/** Runs one SQL statement. A failed statement rejects with an Error whose `code` is the SQLSTATE. */
export interface SqlRunner {
  query<R extends Row = Row>(text: string, params?: readonly unknown[]): Promise<R[]>;
}

// ---------- tenant context (tenancy.md §4) ----------

/**
 * Where a tenant's records live (design part-02 2.15): `legacy` the old table, `copying` the old
 * table while the online step copies it (changed ids are noted), `split` the new table.
 */
export type RecordStorage = 'legacy' | 'copying' | 'split';
/** The storage state a tenant transaction read in its prologue (§4.1). */
export interface TenantStorage {
  readonly records: RecordStorage;
}

export interface TenantReadTx extends SqlRunner {
  readonly tenantId: string;
  /** The tenant's storage state, read once at the start of the transaction. */
  readonly storage: TenantStorage;
  /**
   * Where a read of a handle made with `{ copy: 'reporting' }` ran: on the reporting copy or on
   * the database itself (§4.1). Absent on every other handle.
   */
  readonly source?: 'reporting' | 'main';
  /**
   * Up to when the data of such a read reaches: the copy's state (`reportingState`), or the time
   * the transaction began on the database itself. Absent on every other handle.
   */
  readonly asOf?: Date;
}
/**
 * Options of `getTenantDb` (§4.1). `copy: 'reporting'` makes the reads of role `client` run on the
 * tenant database's reporting copy when one is configured and usable; such a handle never writes.
 */
export interface TenantDbOptions {
  copy?: 'reporting';
}
export interface TenantWriteTx extends SqlRunner {
  readonly tenantId: string;
  /** The tenant's storage state, read after the shared lock of a write (§4.1). */
  readonly storage: TenantStorage;
}
export interface TenantDb {
  readonly tenantId: string;
  /**
   * `reporting` on a handle made with `{ copy: 'reporting' }`, absent on every other: its answers
   * may be older than the database, so they are never kept for, or mixed with, reads of the
   * database itself. A wrapper of a handle keeps it.
   */
  readonly copy?: 'reporting';
  /** One read-only transaction with `app.tenant_id` set for its duration. */
  read<T>(fn: (tx: TenantReadTx) => Promise<T>): Promise<T>;
}

export interface Branding {
  logoFileId?: string;
  colors?: Record<string, string>;
}
export type TenantStatus = 'active' | 'closed';
export interface TenantRef {
  tenantId: string;
  status: TenantStatus;
  databaseId: string;
  region: string;
  name: string;
  branding: Branding;
}
export interface ResolveTenantOptions {
  /** A tenant subdomain from query `__tenant` or header `x-tenant`; ignored in production. */
  previewTenant?: string;
}
/** The reserved subdomains (§3); the list and its look-alike rule live in reserved-subdomains.ts. */
export { RESERVED_SUBDOMAINS } from './reserved-subdomains.ts';

// ---------- platform functions (tenancy.md §3) ----------

export interface TenantRuntime {
  status: TenantStatus;
  databaseId: string;
  planKey: string;
  /** Keys that are on, sorted. */
  features: string[];
  limits: Record<string, number>;
  pastDueSince: Date | null;
  graceUntil: Date | null;
  billingUserId: string | null;
  locked: boolean;
}
/**
 * The non-payment stage of a tenant (`platform_api.billing_stage`, docs/design/part-01.md 2.5,
 * computed by `billing_state` since docs/design/part-06.md 2.13): `ok` while nothing is overdue,
 * `past_due` before `restrictedAt`, `restricted` (read-only) before `shutAt`, then `shut`.
 */
export const BILLING_STAGES = ['ok', 'past_due', 'restricted', 'shut'] as const;
export type BillingStageName = (typeof BILLING_STAGES)[number];
export interface BillingStage {
  stage: BillingStageName;
  /**
   * When the workspace becomes read-only; null while nothing is overdue and no card-less trial
   * runs (for one, the end of the trial).
   */
  restrictedAt: Date | null;
  /**
   * When the workspace shuts; null while nothing is overdue and no card-less trial runs (for one,
   * when it closes).
   */
  shutAt: Date | null;
}
/**
 * The billing state of a tenant (`platform_api.billing_state`, docs/design/part-06.md 2.13 and
 * 3.3), computed from dates and rules on every read; `stage` is the `BillingStage` the request
 * path follows. Only a card-less trial that ended unpaid is `closed` by the dates; a failed
 * payment never is, nor a workspace whose subscription was cancelled: that one is `shut` from the day
 * it was open until (`shutAt`, with no other date; migration 5990, `WorkspaceEnd`).
 */
export const BILLING_STATES = [
  'trialing',
  'active',
  'past_due',
  'restricted',
  'shut',
  'closed',
] as const;
export type BillingStateName = (typeof BILLING_STATES)[number];
export interface BillingState {
  state: BillingStateName;
  stage: BillingStageName;
  /** The end of a trial: the card-less trial's, or the trialing subscription's; else null. */
  trialEndsAt: Date | null;
  /** When the workspace becomes (or became) read-only; null with nothing overdue and no card-less trial. */
  restrictedAt: Date | null;
  /** When the workspace shuts; for a card-less trial the same as `closeAt`. */
  shutAt: Date | null;
  /** When a card-less trial that ended unpaid is closed; null otherwise. */
  closeAt: Date | null;
  /** The policy the tenant follows: its overrides', else its plan's, else `default`. */
  policyKey: string;
  /** Days after the start of an overdue payment on which a reminder is due. */
  reminderDays: number[];
  /** Feature keys that stay on in `restricted`; null means all of them. */
  readonlyFeatures: string[] | null;
  /**
   * The features the offer in force switches off; null: none is in force. In force is the offer of a
   * running trial (`trialing`), and one without an end of a company that never had a subscription, which
   * is `active` without a date (migration 5998), or that took it after its plan had ended, in whatever state
   * (migration 6190). `offerInForce` asks for it, never the state alone.
   */
  trialFeaturesOff: string[] | null;
  /**
   * The limits of the offer in force, as they are stored; null: none is in force. Read them through
   * `applyTrial` of `@erp/server`, which never takes a damaged value for "no limits".
   */
  trialLimits: Record<string, number> | null;
}
/**
 * Who is gone, since when, and until when the data is kept (`platform_api.workspace_end`, migration
 * 5990): the one answer both servers and the lifecycle read. Days are the last ones that are paid.
 */
export interface WorkspaceEnd {
  /** The planned last paid day while every current subscription is cancelled; else null. */
  endsAt: Date | null;
  /** The last paid day a cancellation made now would have, while a subscription runs on; else null. */
  wouldEndAt: Date | null;
  /** The last paid day of a workspace ended because it was cancelled; null while a debt decides. */
  endedAt: Date | null;
  /** It ended and no day is known: it stays open. */
  dayUnknown: boolean;
  /** The day access ends or ended, once it is cancelled; null while `held`, closed, or a debt decides. */
  openUntil: Date | null;
  /** Open without a day: until its customer was told. */
  held: boolean;
  /** `openUntil` without the dates staff gave: the last paid day and a dated hold. */
  ownUntil: Date | null;
  /** The days paying the debt opens it for, when its subscriptions are over; else null. */
  payOpensDays: number | null;
  /** Since when nobody can use it: closed, or ended and shut; never for a debt. */
  goneAt: Date | null;
  /** The days its data is kept after that. */
  keepDays: number;
  /** The day its data is kept until: `deleteAt`, or while it is open `keepDays` from the day it would be gone. */
  keepUntil: Date | null;
  /**
   * `goneAt` and `keepDays`; of a closed one from its last paid day, or the day it would be open until, when
   * that is later, also when it is to come (D19). Null while it is not gone.
   */
  deleteAt: Date | null;
  /**
   * It is over because an end was asked for, also while a debt decides and `endedAt` is null; false when
   * Stripe gave up the subscription that was over last and nobody had asked for its end, also when
   * `endedAt` has a day. It says nothing about access.
   */
  cancelled: boolean;
}
/** A current subscription whose end or renewal is late, so that Stripe is asked (migration 5991). */
export interface EndToCheck {
  tenantId: string;
  subscriptionId: string;
  /** The day it is cancelled to, which passed; null: it is cancelled to none and its renewal is late. */
  plannedEnd: Date | null;
  /** It has been asked for more than a day without an answer: tell us, once a day. */
  report: boolean;
}
/**
 * What is to be done about the end of an older subscription that holds a debt (migration 5995):
 * `ask`: Stripe is asked for it, also where the one it has comes too early for a last paid day that moved.
 * `record`: our row has it by now, so it only has to be put on record. `back`: the workspace goes on, so the end
 * that was asked for here has to be taken back. `look`: a request may have reached Stripe, so it is read.
 */
export type EndTodo = 'ask' | 'record' | 'back' | 'look';
/** One that is due (`billing_end_wishes_take`, migrations 5994 and 5995). */
export interface EndWish {
  tenantId: string;
  subscriptionId: string;
  /** The last paid day of the workspace; the subscription is not ended before it. */
  lastDay: Date;
  todo: EndTodo;
  /** This try; another one has another time. */
  triedAt: Date;
}
/**
 * What is to be done about it now (`billing_end_next`); `keep`: nothing; `drop`: it is followed no more; `wait`:
 * the tenant is closed, or what a closing set is not settled yet (migration 5997).
 */
export interface EndNext {
  todo: EndTodo | 'keep' | 'drop' | 'wait';
  lastDay: Date;
  /** The end it has was asked for here, not by staff at Stripe. */
  ours: boolean;
  /** The last paid day the end that is on record was set for; null: none is on record. */
  setFor: Date | null;
}
/** Why Stripe did not set it: it answered no, or gave no answer and may have done it all the same. */
export type EndWishFailure = 'refused' | 'no_answer';
/** A tenant whose stored billing state `platform_api.billing_advance` moved. */
export interface BillingAdvance {
  tenantId: string;
  fromState: BillingStateName;
  toState: BillingStateName;
}
/**
 * The kinds of billing notice (`platform_api.billing_notices_claim`, docs/design/part-06.md
 * 3.3): a reminder of an overdue payment, a reminder before a trial ends, the entry into
 * `restricted`, `shut` or `closed`, and of a subscription that is over (migration 5991): until when the
 * workspace is open (`ending`) and that access ended (`ended`). A server that does not know a kind leaves
 * its notice alone, and it is claimed again after an hour.
 */
export const BILLING_NOTICE_KINDS = [
  'payment_failed',
  'trial_ending',
  'restricted',
  'shut',
  'closed',
  'ending',
  'ended',
] as const;
export type BillingNoticeKind = (typeof BILLING_NOTICE_KINDS)[number];
/**
 * The Checkout session stored for a tenant (`tenant_billing.checkout_*`, migration 5980) or a signup
 * (`signup_checkouts`, 5981).
 */
export interface StoredCheckout {
  /** The Stripe id of the session; null when none is stored. */
  sessionId: string | null;
  /** The SHA-256 (hex) of what the session was made for. */
  terms: string | null;
  /** Raised by every change; `billing_checkout_store` takes the one that was read. */
  version: number;
}
/** The trace of a paid subscription a tenant does not keep (an alert, rule `billing_duplicate`). */
export interface BillingDuplicate {
  keptSubscriptionId: string;
  state: 'not_cancelled_yet' | 'cancelled';
  /**
   * `second_checkout`: a second purchase was paid. `late_payment`: an old subscription of the tenant
   * was paid late, which may be owed for a past period. Fixed when the trace is opened.
   */
  kind: 'second_checkout' | 'late_payment';
}
/** What is known before a payment event is applied (`platform_api.billing_event_state`, 5981). */
export interface BillingEventState {
  /** The event was applied before. */
  applied: boolean;
  /** Changes with every write of the subscription; `billing_subscription_save` takes the one read. */
  token: string;
  /**
   * The event is newer than any time known of the subscription. The payment events no longer decide by
   * it (TUI08S13b): `billing_event_older` does.
   */
  believed: boolean;
  /** The last paid invoice of the subscription. */
  paidInvoiceId: string | null;
}
/**
 * How `platform_api.billing_subscription_save` ended (5981). Only `saved` wrote something. `changed`:
 * somebody else wrote meanwhile, look again. `second`: the tenant has another current subscription.
 * `ended`: the row says it ended for good. `refused`: another tenant's row.
 */
export type SubscriptionSaved = 'saved' | 'changed' | 'second' | 'ended' | 'refused';
/**
 * How `platform_api.billing_event_applied` ended (5983). `first`: recorded; `again`: it had been
 * recorded before; `changed`: nothing written, the subscription was written meanwhile, look again.
 */
export type BillingEventApplied = 'first' | 'again' | 'changed';
/** A paid signup without a workspace (`platform_api.billing_unprovisioned`, 5981). */
export interface SignupUnprovisioned {
  subscriptionId: string | null;
  invoiceId: string | null;
  /** `address_taken`: another workspace has its subdomain, so trying again does not help. */
  reason: 'address_taken' | 'failed';
}
/** A paid Checkout session that is not what our signup bought (`billing_unmatched_open`, 5987). */
export interface UnmatchedPayment {
  sessionId: string;
  /** The signup it names, when that is an id at all; whether there is such a signup is not checked. */
  signupId: string | null;
  subscriptionId: string | null;
  invoiceId: string | null;
  /**
   * `other_reference`: its `client_reference_id` is not the signup our server wrote on it, or a payment
   * link made it.
   * `unknown_signup`: there is no such signup. `other_subscription`: its subscription names another
   * signup. `other_purchase`: another price than the plan's, or another number of seats.
   */
  reason: 'other_reference' | 'unknown_signup' | 'other_subscription' | 'other_purchase';
}
/** A subscription a tenant runs on now, by its Stripe ids. */
export interface CurrentSubscriptionIds {
  subscriptionId: string;
  customerId: string | null;
}
/** Why a subscription a tenant pays for could be neither attached nor cancelled (migration 5980). */
export type BillingUnattachedReason =
  | 'workspace_closed'
  | 'other_customer'
  | 'customer_of_another_workspace';
/** A claimed billing notice: its tenant, its key (unique per tenant) and its kind. */
export interface BillingNotice {
  tenantId: string;
  key: string;
  kind: BillingNoticeKind;
}
/** The seats a plan is sold with: at least `seatMin`, at most `seatMax` (null: no upper bound). */
export interface SeatBounds {
  seatMin: number;
  seatMax: number | null;
}
/** An active plan an offer opens to one signup (`platform_api.plan_by_offer`, migration 5986). */
export interface OfferedPlan extends SeatBounds {
  key: string;
}
/** The present plan of a workspace, public or not (`platform_api.tenant_own_plan`, migration 5988). */
export interface OwnPlan extends SeatBounds {
  key: string;
  /** False: staff retired it. */
  active: boolean;
  /** Feature keys of the plan, sorted. */
  features: string[];
}
/** A price of a plan as a line whose amount never changes (`platform.plan_prices`, migration 4220). */
export interface PlanPrice {
  id: string;
  planKey: string;
  /** Who sells at this price: the key and the name of a row of `platform.sellers`. */
  seller: string;
  sellerName: string;
  /** True: a price of Stripe's live mode. */
  livemode: boolean;
  currency: string;
  /** Per user and interval, in the minor units of `@erp/money`. */
  amountMinor: number;
  interval: 'month' | 'year';
  tax: 'exclusive' | 'inclusive';
  /** Null while the price is being made at Stripe. */
  stripePriceId: string | null;
  inUse: boolean;
  /** Since when it is, or last was, in use; null: it never was. */
  usedFrom: Date | null;
}
/** What a plan is sold for in one mode (`platform_api.plan_prices_in_use`, migration 4220). */
export interface PlanPricesInUse {
  /** A line of the plan and mode is, or once was, in use. One that was only made does not count. */
  everInUse: boolean;
  /** The currency a visitor is shown; null: no line was ever put in use, or no such plan. */
  saleCurrency: string | null;
  prices: PlanPrice[];
}
/** What is wrong with the price at Stripe (`platform_api.billing_price_differs`, migration 4220). */
export type PriceDiffersReason = 'archived' | 'differs' | 'missing';
/**
 * A price staff gave one company that something is to be done about (`platform_api.tenant_prices_due`,
 * migration 4246). `tell`: the company has no subscription and was not told. `look`: the subscription is to be
 * read at Stripe. `back`: what the company was told does not come, and it was not told that. `billed`: the row
 * ended with its plan or its subscription, and whether a bill came against the mail before that is to be seen.
 */
export interface TenantPriceDue {
  tenantId: string;
  id: string;
  todo: 'tell' | 'look' | 'back' | 'billed';
  /** The one to read; null: the company has none. */
  subscriptionId: string | null;
}
/** Such a price as it is now (`platform_api.tenant_price_get`); never why it was given or by whom. */
export interface TenantPriceRow {
  /** The subscription it is meant for; null: it counts from the day the company buys. */
  subscriptionId: string | null;
  /** The company's subscription that runs, by our rows. */
  runsSubscriptionId: string | null;
  priceId: string;
  /** The line held before; null: none, or a price that is no line of ours. */
  wasPriceId: string | null;
  /** That line is not higher than this one. */
  wasNotHigher: boolean;
  notBefore: Date | null;
  toldAt: Date | null;
  applied: boolean;
  /** Null also when it is over with its subscription and nobody noted it. */
  endedAt: Date | null;
  /** Null: it is not over. */
  endedWhy: 'replaced' | 'taken_back' | 'plan_changed' | 'subscription_over' | null;
  /** It was told of it, it does not come, and the company is to be told that now. */
  backDue: boolean;
  /** When the company was told of an earlier one that did not come and that nothing was said of since. */
  replacesToldAt: Date | null;
  /** It ended while a change to it was on its way to Stripe, which can have arrived after that. */
  onItsWay: boolean;
}
/** What is paid per user on a subscription, as Stripe says it; `amountMinor` null: it cannot be said. */
export interface PaidPrice {
  amountMinor: number | null;
  /** Three capital letters. */
  currency: string;
  interval: string;
  tax: string;
}
/** Whether a subscription may be changed to the price given now (`platform_api.tenant_price_may_change`). */
export type TenantPriceMay = 'yes' | 'wait' | 'untold' | 'unannounced' | 'gone';
/** A price per user that is still to come (`platform_api.tenant_price_next`, migration 4249). */
export interface TenantPriceNext {
  amountMinor: number;
  /** Three capital letters. */
  currency: string;
  interval: 'month' | 'year';
  tax: 'exclusive' | 'inclusive';
  /** The day the mail named; null: from the next bill. */
  notBefore: Date | null;
}
/** A closed workspace of a member (`platform_api.closed_tenants_of`, migration 5989). */
export interface ClosedTenant {
  tenantId: string;
  name: string;
  /** Since when; null for a tenant closed without a date. */
  closedAt: Date | null;
  /** `trial_ended`: a card-less trial whose read-only days are over; `closed`: staff closed it. */
  reason: 'trial_ended' | 'closed';
}
/** The metric of `platform.meter_reports` (migration 0670): the AI tokens of a UTC month. */
export type MeterMetric = 'ai_tokens';
/** What the meter job has to do for one tenant and month (`platform_api.meter_due`). */
export interface MeterDue {
  tenantId: string;
  metric: MeterMetric;
  /** The first day of the UTC month, `YYYY-MM-DD`. */
  month: string;
  /** The use of the month. */
  used: number;
  /** The allowance as last noted; null when the row is stopped. */
  allowance: number | null;
  /** What should be reported: the use beyond the allowance, or what a stopped row is settled up to. */
  owed: number;
  reported: number;
  /** The total an event under way reports up to; null when none is. */
  pending: number | null;
  planKey: string;
  /** The row is open: its month runs and the tenant is billed beyond its allowance. */
  live: boolean;
  /** The metered item is known to be there for this subscription and plan. */
  itemKnown: boolean;
  /** The Stripe customer and subscription of the tenant's newest current subscription. */
  customerId: string;
  subscriptionId: string;
}
/** What is under way for a tenant and month (`platform_api.meter_claim`). */
export interface MeterClaim {
  reported: number;
  /** The total to report up to; null: nothing to send. */
  pending: number | null;
  /** The customer the pending total is for; null when nothing is pending. */
  customerId: string | null;
  /** Pending for 23 hours or more: the event's identifier no longer protects a repeat. */
  stale: boolean;
  /**
   * Part of `reported` went to another customer than the pending total is for, or to one that is
   * not known: that customer's sum does not tell whether the event arrived.
   */
  otherCustomer: boolean;
}
/** An active public plan (`platform_api.plans_public`). */
export interface PublicPlan {
  key: string;
  name: string;
  /** A language map. */
  description: Record<string, string>;
  seatMin: number;
  seatMax: number | null;
  sort: number;
  /** Feature keys of the plan, sorted. */
  features: string[];
  limits: Record<string, number>;
}
export interface TemplateVersion {
  templateId: string;
  key: string;
  version: number;
  doc: Json;
  publishedAt: Date;
}
/** `trial`: a trial without card whose address was proven (`signup_mark_trial`, migration 0643). */
export type SignupStatus = 'started' | 'paid' | 'trial' | 'provisioned';
export interface SignupInput {
  id: string;
  email: string;
  /** Null only for `signup_create_staff`. */
  userId: string | null;
  companyName: string;
  subdomain: string;
  planKey: string;
  seats: number;
}
export interface Signup extends SignupInput {
  status: SignupStatus;
  tenantId: string | null;
  createdAt: Date;
  /**
   * The line it was shown and pays (`signup_set_price`, migration 4220). Absent, never null, while
   * none is stored: such a signup reads as tenancy.md §3 lists it.
   */
  priceId?: string;
}
/** The trial offer a signup gets (`platform_api.trial_offer_resolve`, docs/design/part-06.md 3.3). */
export interface TrialOfferMatch {
  id: string;
  /** The trial's length in days (1 to 90); null: it has no end, and then it needs no card. */
  days: number | null;
  /** True: a Stripe subscription with a trial period; false: a card-less trial (T06BS07b). */
  cardRequired: boolean;
}
/**
 * What a visitor may see of an active version of an offer (`platform_api.offer_get`, migration 4201).
 * Both `limits` hold `seats` and `records.count` only, each only when it is stored.
 */
export interface ShownOffer {
  /** The offer's plan, public or not; `description` is a language map. */
  plan: { name: string; description: Record<string, string>; limits: Record<string, number> };
  /** The features of the plan the offer leaves out, sorted. */
  featuresOff: string[];
  /** The offer's own limits; they lie over the plan's. */
  limits: Record<string, number>;
  /** The title and the text of the version, language maps. */
  title: Record<string, string> | null;
  description: Record<string, string> | null;
  /** The keys of the record types it is limited to; null: all. */
  recordTypes: string[] | null;
  /** The title of the offer that follows it, while that one is offered; null too when it has no title. */
  next: Record<string, string> | null;
}
/** The offer a company went on with (`platform_api.tenant_take_offer`, migration 4201). */
export interface TakenOffer {
  /** False: the company was on this version already, and nothing was changed. */
  taken: boolean;
  planKey: string;
  offerId: string;
}
/**
 * The offer a company could go on with now (`platform_api.tenant_next_offer`, migration 4203), by the rules
 * of `tenant_take_offer`; the people of the company are not counted and no payment is asked for.
 */
export interface NextOffer {
  /** The version `tenant_take_offer` is asked for. */
  id: string;
  planKey: string;
  /** Language maps. */
  title: Record<string, string> | null;
  description: Record<string, string> | null;
  /** Null: no end. */
  days: number | null;
  /** The keys of the record types it is limited to; null: all. */
  recordTypes: string[] | null;
  /** What it leaves out, and its own limits as they are stored (`storedMap` reads them). */
  featuresOff: string[];
  limits: Record<string, number> | null;
  /** Of its plan with what staff gave this company, as `tenant_runtime` puts them together. */
  features: string[];
  planLimits: Record<string, number>;
  /**
   * ISO UTC, the day access ends: of a company that is cancelled and still open, which can take the offer from then
   * on (migration 6190). Absent: now.
   */
  from?: string;
}
/** The offer in force, as its company is told of it (`platform_api.tenant_present_offer`, migration 4203). */
export type PresentOffer = Pick<NextOffer, 'title' | 'description' | 'days' | 'recordTypes'>;
/** How a company came to an offer it went on with (`platform_api.tenant_offer_change`, migration 4203). */
export interface OfferChange {
  offerId: string;
  planKey: string;
  /** When, in the words of the database: the same text in every answer about this change. */
  at: string;
  /** The version it was on before, and that version's plan. */
  beforeOfferId: string | null;
  beforePlanKey: string | null;
}
export interface HandoffTicket {
  id: string;
  /** Shown once; only its SHA-256 is stored. */
  token: string;
  expiresAt: Date;
}
export interface Handoff {
  id: string;
  kind: 'self' | 'support';
  userId: string;
  tenantId: string;
  staffId: string | null;
}
/** The staff member of a `support` hand-off; `staffName` is null for one made without a name. */
export interface HandoffStaff {
  staffId: string;
  staffName: string | null;
}
/**
 * The sign-in a session or a hand-off carries (docs/design/part-05.md 2.9): how the person proved
 * who they are, when, and the stay-signed-in choice.
 */
export interface SigninProof {
  methods: string[];
  authenticatedAt: Date;
  remember: boolean;
}
/** What `signin_handoff_proof` reads; the three values are null on a row of `handoff_create`. */
export interface HandoffProof {
  methods: string[] | null;
  authenticatedAt: Date | null;
  remember: boolean | null;
  expiresAt: Date;
}
/** A session as `signin_sessions_of_user` lists it: never its token. */
export interface SigninSession {
  id: string;
  tenantId: string | null;
  host: string | null;
  userAgent: string | null;
  createdAt: Date;
  /** `created_at` for a session from before migration 0500. */
  authenticatedAt: Date;
  updatedAt: Date;
  expiresAt: Date;
  /** `['email-code']` for a session from before migration 0500. */
  methods: string[];
}
/** The arguments of `signin_sessions_apply_policy`: a tenant's policy in seconds. */
export interface SigninPolicyApply {
  tenantId: string;
  /** The first factors the policy accepts. */
  methods: string[];
  /** A second factor is required. */
  secondFactor: boolean;
  idleSeconds: number;
  /** Null when "Stay signed in" is not offered. */
  rememberIdleSeconds: number | null;
  absoluteSeconds: number;
  /** The caller's own session: never deleted. */
  keepToken: string | null;
  /** Count only; change nothing. */
  dryRun: boolean;
}
/** The arguments of `signin_sessions_sso_required`: the policy of `apply_policy` plus who it ends. */
export interface SigninSsoRequired extends SigninPolicyApply {
  /** The email domains of the verified company domains, lower case. */
  domains: string[];
  /** The break-glass person: never ended. */
  exemptUserId: string | null;
}
export interface UsageItem {
  tenantId: string;
  /** `YYYY-MM-DD` (UTC). */
  day: string;
  metric: string;
  value: number;
  /** True replaces the counter (daily gauges); otherwise the value is added. */
  set?: boolean;
}
/** One metric of a tenant from `usage_now`: the newest day's value and the month's sum. */
export interface UsageNow {
  metric: string;
  /** The value of the newest day within the last 35 days. */
  latest: number;
  /** `YYYY-MM-DD` (UTC) of `latest`. */
  latestDay: string;
  /** The sum from the first UTC day of the current month. */
  monthSum: number;
}
/** The calls of one API key in one UTC hour, from `api_key_usage_of`. */
export interface ApiKeyHour {
  keyId: string;
  /** The start of the hour. */
  hour: Date;
  calls: number;
  errors: number;
  /** At most five caller addresses, each of at most 64 characters, in the order first seen. */
  addresses: string[];
}
export type FunnelEvent =
  | 'signup_started'
  | 'payment_completed'
  | 'workspace_first_opened'
  | 'trial_started'
  | 'trial_refused';

/** A name a deletion waits for (`hostnames_leaving`). */
export interface LeavingHostname {
  tenantId: string;
  kind: 'workspace' | 'portal' | 'site';
  hostname: string;
  status: 'pending' | 'active';
  requestedAt: Date;
}

/** One method per function of schema `platform_api`, under the SQL name. */
export interface PlatformApi {
  resolve_host(host: string): Promise<TenantRef | null>;
  tenant_runtime(tenantId: string): Promise<TenantRuntime | null>;
  /** The tenant's non-payment stage and its two dates; `TENANT_NOT_FOUND` for an unknown tenant. */
  billing_stage(tenantId: string): Promise<BillingStage>;
  /**
   * The tenant's billing state, its stage, dates and rules (docs/design/part-06.md 3.3);
   * `TENANT_NOT_FOUND` for an unknown tenant.
   */
  billing_state(tenantId: string): Promise<BillingState>;
  /** Who is gone, since when, until when the data is kept (migration 5990). `TENANT_NOT_FOUND`. */
  workspace_end(tenantId: string): Promise<WorkspaceEnd>;
  /**
   * Keeps the workspace open for 14 days from now, or to `end` when that is later (migration 5990).
   * `end`: one that Stripe names and our row does not hold. Null: before a clock stops because somebody
   * paid; it does nothing unless `workspace_end` answers `payOpensDays`, and it gives no period: that is
   * `billing_invoice_paid`'s (5993). The day that stands after the call; null when nothing was written or
   * the workspace is `held`.
   */
  billing_end_hold(tenantId: string, end: Date | null): Promise<Date | null>;
  /** Sets the tenant's plan. `UNKNOWN_PLAN`, `TENANT_NOT_FOUND`. */
  tenant_set_plan(tenantId: string, planKey: string): Promise<void>;
  /** The active public plans, by `sort` then key. */
  plans_public(): Promise<PublicPlan[]>;
  /** The plan the tenant is on now, whatever its status (migration 5988); null: no such tenant. */
  tenant_own_plan(tenantId: string): Promise<OwnPlan | null>;
  /**
   * The keys of the record types the tenant may add to and change by the offer in force: the one whose
   * limits `billing_state` answers (migration 4201). Null: no offer is in force, or it has all.
   * `TENANT_NOT_FOUND`.
   */
  tenant_offer_kinds(tenantId: string): Promise<string[] | null>;
  /**
   * Goes on with the offer that follows the tenant's present one, from the version the caller read, and
   * counts its use; the tenant's people are not counted here (migration 4201). `TENANT_NOT_FOUND`,
   * `HAS_SUBSCRIPTION`, `NOT_OPEN`, `NO_OFFER`, `OFFER_CHANGED`, `OFFER_NEEDS_CARD`, `ALREADY_USED`:
   * nothing was written. A company whose plan ended goes on with the offer its plan names (migration 6190),
   * and may also be refused `NOT_ENDED`, `HAS_DEBT`, `DELETION_STARTED`.
   */
  tenant_take_offer(tenantId: string, versionId: string): Promise<TakenOffer>;
  /**
   * The offer `tenant_take_offer` would give the tenant now, or null (migrations 4203, 4248, 6190); with `from`,
   * the one it would give from that day on. It takes no lock. `TENANT_NOT_FOUND`.
   */
  tenant_next_offer(tenantId: string): Promise<NextOffer | null>;
  /**
   * What the tenant could go on with if its subscription were cancelled now, as things stand, with `from`, the day
   * its access would then end; null unless one runs on (migration 6191). `TENANT_NOT_FOUND`.
   */
  tenant_offer_after_end(tenantId: string): Promise<NextOffer | null>;
  /**
   * Whether that subscription of the tenant was over by our row when it went on with the offer after its plan that it is
   * on now (migration 6190). False for another tenant's.
   */
  subscription_left_behind(tenantId: string, stripeSubscriptionId: string): Promise<boolean>;
  /** How the tenant came to its offer; null: it never went on with one (migration 4203). */
  tenant_offer_change(tenantId: string): Promise<OfferChange | null>;
  /** The offer in force; null: none is (migration 4203). `TENANT_NOT_FOUND`. */
  tenant_present_offer(tenantId: string): Promise<PresentOffer | null>;
  /**
   * The prices of a plan that are in use in this mode (migration 4220), by currency, interval and
   * seller. Whether the plan may be sold at all is not said here.
   */
  plan_prices_in_use(planKey: string, livemode: boolean): Promise<PlanPricesInUse>;
  /** One price, in use or not; null: no such line. */
  plan_price_get(id: string): Promise<PlanPrice | null>;
  /** The price a Stripe price is the line of; null: none. */
  plan_price_by_stripe(stripePriceId: string): Promise<PlanPrice | null>;
  /**
   * Stores a price in use of the signup's plan on a `started` signup that has none. True: the signup
   * has this price, now or since before. False: nothing was written.
   */
  signup_set_price(signupId: string, priceId: string): Promise<boolean>;
  /**
   * The price a version of an offer names, in use or not (migration 4240); null: it names none, is a draft,
   * or there is no such version.
   */
  offer_price(offerId: string): Promise<PlanPrice | null>;
  /**
   * The price a signup stored because the offer it stored names it; null: it has none, or one of the
   * plan's own. Read from `signup_get` and `offer_price`.
   */
  signup_offer_price(signupId: string): Promise<PlanPrice | null>;
  /**
   * Stores the price an active version of an offer names, which is not out of time, on a `started` signup
   * that has none. True: the signup has this price, now or since before. False: nothing was written. The
   * offer itself is stored by `signup_set_offer`, which is given the same version: a signup that got the
   * price and then not the offer is never charged.
   */
  signup_set_offer_price(signupId: string, offerId: string, priceId: string): Promise<boolean>;
  /**
   * The price a company without a subscription that runs holds: the one staff gave it while it had none
   * (migration 4245), also when it was a customer before. Else, when it never had a subscription, that of
   * the version of an offer it went on with, else that of the signup it came from, in use or not, unless
   * that is the own price of the signup's version and the company is on another version by now. Only of its
   * present plan and of this mode. Else null.
   */
  tenant_held_price(tenantId: string, livemode: boolean): Promise<PlanPrice | null>;
  /**
   * The price of that mode the company was told of by mail and does not pay yet on its subscription (migration
   * 4249), for its own billing page; null without one. Never why it was given or by whom. Only for the client API.
   */
  tenant_price_next(tenantId: string, livemode: boolean): Promise<TenantPriceNext | null>;
  /**
   * Keeps the price a company now pays for staff's lists, and what that means for the price staff gave it
   * (migrations 4245 and 4246): over when its subscription is, else still due, and looked at by the next sweep
   * when it is the one paid; it never counts as applied by this alone (a change of the plan ends it by itself).
   * Called after the subscription was saved. `TENANT_NOT_FOUND`, `PRICE_NOT_FOUND`.
   */
  tenant_price_note(tenantId: string, priceId: string | null): Promise<void>;
  /**
   * The prices staff gave that something is to be done about, of companies the region serves, at most `limit`,
   * the longest not handed out first (migration 4246). Each one handed out is not again for 60 minutes, whether
   * the caller comes to it or not. `INVALID_LIMIT`.
   */
  tenant_prices_due(region: string, limit: number): Promise<TenantPriceDue[]>;
  /** One price staff gave the company, as it is now; null when the company has no such row. */
  tenant_price_get(tenantId: string, id: string): Promise<TenantPriceRow | null>;
  /**
   * Right before the company is told, by the subscription the mail speaks of (null: none) and what is paid on it
   * now. Null: nothing is to be told. Else from when the price may count, stored with the row; `notBefore` null:
   * from the next bill on, or from the day the company buys.
   */
  tenant_price_telling(
    tenantId: string,
    id: string,
    subscriptionId: string | null,
    paid: PaidPrice | null,
  ): Promise<{ notBefore: Date | null } | null>;
  /**
   * The company was told by mail; the days before a higher price are counted from now. False: it is meant for
   * another subscription by now, or was told before.
   */
  tenant_price_told(tenantId: string, id: string, subscriptionId: string | null): Promise<boolean>;
  /**
   * The company was told that the price it was told of does not come, or it stays and nothing is to be told, or it
   * was looked at what was billed until the row ended with its plan or its subscription.
   */
  tenant_price_back_told(tenantId: string, id: string): Promise<boolean>;
  /** Whether the subscription may be changed to the price now, by what Stripe says at this moment. */
  tenant_price_may_change(
    tenantId: string,
    id: string,
    subscriptionId: string,
    paid: PaidPrice,
    periodEnd: Date,
  ): Promise<TenantPriceMay>;
  /** The subscription was read at Stripe and has the price. False: the row was over by then. */
  tenant_price_applied(tenantId: string, id: string, subscriptionId: string): Promise<boolean>;
  /**
   * It did not come to pass this time, for `code`: one alert for staff, `billing_price_untold` for `nobody` and
   * `mail_failed`, else `billing_price_refused`. False: nothing says it, because there is nothing to say any more
   * or staff closed the alert for that code.
   */
  tenant_price_missed(tenantId: string, id: string, code: string): Promise<boolean>;
  /**
   * Opens the alert that the price at Stripe is not what the line says, one per line.
   * `INVALID_PRICE_REASON`, `PRICE_NOT_FOUND`.
   */
  billing_price_differs(priceId: string, reason: PriceDiffersReason): Promise<void>;
  /**
   * The closed workspaces the user is a member of (migration 5989), by name; none for anybody who is
   * no member, an invited person included.
   */
  closed_tenants_of(userId: string): Promise<ClosedTenant[]>;
  /**
   * Stores the computed billing state of at most `limit` tenants whose stored copy differs and
   * closes a card-less trial that ended unpaid; answers what changed. A workspace that ended because
   * it was cancelled is stored `shut`, never closed (migration 5991). `INVALID_LIMIT`.
   */
  billing_advance(limit: number): Promise<BillingAdvance[]>;
  /** Claims at most `limit` due billing notices, each once (again after an hour, 3 times at most). `INVALID_LIMIT`. */
  billing_notices_claim(limit: number): Promise<BillingNotice[]>;
  /** As `billing_notices_claim`, only the notices of tenants the region serves. `INVALID_LIMIT`. */
  billing_notices_claim_region(region: string, limit: number): Promise<BillingNotice[]>;
  /** Marks a claimed notice sent; a sent or unknown one stays as it is. */
  billing_notice_sent(tenantId: string, key: string): Promise<void>;
  /**
   * The day the mail of a claimed `ending:...:held` notice names, the same in every repeat (migration
   * 5991); null for any other notice and an unknown one.
   */
  billing_notice_day(tenantId: string, key: string): Promise<Date | null>;
  /**
   * After every mail that names an open-until day, with that day, and before `billing_notice_sent`: a hold
   * without a day gets it, at least 14 days from now, and the notice of that day counts as sent. The day
   * that stands; null while there is none, and for an unknown tenant.
   */
  billing_end_told(tenantId: string, until: Date): Promise<Date | null>;
  /**
   * The late ends and renewals of tenants the region serves, at most `limit`, the longest not asked first;
   * each one handed out counts as asked now, whether the caller comes to it or not. `INVALID_LIMIT`.
   */
  billing_ends_to_check(region: string, limit: number): Promise<EndToCheck[]>;
  /** Stripe answered about the subscription; it changes nothing else, its token neither. */
  billing_end_answered(subscriptionId: string): Promise<void>;
  /**
   * Notes, before Stripe is asked, that the tenant's subscription, which holds a debt, is to end after
   * `lastDay` (migrations 5994 and 5995). True: Stripe may be asked for it now, if `billing_end_next` says `ask`.
   * False: the tenant has a subscription that goes on, and it is noted only to be looked at again; or nothing is
   * noted, because it is not the tenant's or owes nothing any more.
   */
  billing_end_wish(tenantId: string, subscriptionId: string, lastDay: Date): Promise<boolean>;
  /** What is to be done about its end now, by our rows (migration 5995); null when nobody wished for one. */
  billing_end_next(subscriptionId: string): Promise<EndNext | null>;
  /**
   * Notes, before Stripe is asked, the end it is asked for, or with null that the one it has is taken back
   * (migration 5995). False: Stripe must not be asked: that end is not wanted any more, or it is one of staff.
   */
  billing_end_asking(subscriptionId: string, end: Date | null): Promise<boolean>;
  /**
   * Notes, before Stripe is asked, that the tenant's subscription is to end at once (migration 5995): whoever
   * hears of its end knows that it was asked for. False: it is not the tenant's, not left behind (`unpaid`,
   * `paused`) any more, or may hold the debt whose clock runs.
   */
  billing_end_at_once(tenantId: string, subscriptionId: string): Promise<boolean>;
  /**
   * The customer cancelled, or took that back, and no end of a closing is left on what he acted on (migration
   * 5997): what his subscriptions have from now on is his, though staff's closing is not settled yet.
   */
  billing_end_pressed(tenantId: string): Promise<void>;
  /**
   * Stripe did not set it, or did not take it back: one alert for staff, brought up to date while it is open; `code` is Stripe's own.
   * False: nothing says it, because nobody wishes it any more or staff closed the alert for that reason.
   */
  billing_end_wish_failed(
    subscriptionId: string,
    reason: EndWishFailure,
    code: string | null,
  ): Promise<boolean>;
  /**
   * What Stripe has now, and our row too: an end or none; null when the subscription is over or was paid. An end
   * stays on record from then on, with whose it is. True: nothing is left to do, and the alert is closed. False:
   * an end beside a tenant that goes on, or none where one is wished for; it is handed out again.
   */
  billing_end_wish_settled(subscriptionId: string, hasEnd: boolean | null): Promise<boolean>;
  /** Brings what is known of the ends of the tenant's subscriptions, and their alerts, in line with its rows. */
  billing_end_wishes_dropped(tenantId: string): Promise<void>;
  /**
   * Drops what is to be followed no more, then hands out at most `limit` that are due, of tenants the region
   * serves: an end that is missing a day after its last try, the others after 10 minutes. `INVALID_LIMIT`.
   */
  billing_end_wishes_take(region: string, limit: number): Promise<EndWish[]>;
  /**
   * Brings the meter rows of the running UTC month in line with the limits of every active tenant:
   * the only function that creates them (tenancy.md §3).
   */
  meter_open(): Promise<void>;
  /**
   * The meter rows of the running and the previous month with something to do, for at most `limit`
   * tenants with an id above `after`, by tenant, then month. `INVALID_LIMIT`.
   */
  meter_due(limit: number, after?: string | null): Promise<MeterDue[]>;
  /**
   * Whether `meter_due` could list the tenant for its subscription: the newest current one has a
   * customer and a subscription id at the payment provider.
   */
  meter_subscribed(tenantId: string): Promise<boolean>;
  /** Notes the metered item (`<subscription id>:<plan key>`) that is there; no row: nothing. */
  meter_item_noted(
    tenantId: string,
    metric: MeterMetric,
    month: string,
    itemFor: string,
  ): Promise<void>;
  /**
   * Fixes the total an event reports up to before it is sent, in the running month never above what
   * the limits in force now allow, and answers what is pending now; null without a row and for a
   * month before the previous one. `INVALID_METER`.
   */
  meter_claim(
    tenantId: string,
    metric: MeterMetric,
    month: string,
    total: number,
    customerId: string,
  ): Promise<MeterClaim | null>;
  /** The use up to `reported` was reported: never lowers, settles a pending total at or below it. */
  meter_reported(
    tenantId: string,
    metric: MeterMetric,
    month: string,
    reported: number,
  ): Promise<void>;
  template_version(templateId: string, version: number): Promise<TemplateVersion | null>;
  latest_template(key: string): Promise<TemplateVersion | null>;
  signup_create(input: SignupInput): Promise<Signup>;
  /** `erp_admin` only. */
  signup_create_staff(input: SignupInput): Promise<Signup>;
  signup_get(id: string): Promise<Signup | null>;
  signup_mark_paid(id: string): Promise<Signup>;
  /**
   * The first active offer with a free place for the plan, in the version that is offered: the campaign of
   * `code` (null skips it), the prospect offer of `email`, the plan's offer. Null: no trial. A place that
   * a started signup of `email` itself holds does not count as taken (migration 4242).
   */
  trial_offer_resolve(
    planKey: string,
    code: string | null,
    email: string,
  ): Promise<TrialOfferMatch | null>;
  /** What a visitor may see of an active version, offered or not (migration 4201); null for any other id. */
  offer_get(offerId: string): Promise<ShownOffer | null>;
  /**
   * The active plan `planKey` when an active offer for it, in time and with uses left, is bound to
   * `code` or to `email` (migration 5986). Null for anything else, whatever the reason; an offer for
   * the whole plan opens nothing.
   */
  plan_by_offer(planKey: string, code: string | null, email: string): Promise<OfferedPlan | null>;
  /** The active plan of a signup whose stored offer opened it and is still valid; else null. */
  signup_plan_by_offer(signupId: string): Promise<OfferedPlan | null>;
  /**
   * Stores the offer on a started signup after checking it again (active, in time, a free place,
   * the signup's plan and, for a prospect offer, its address); an older version that is still active
   * too. Of an offer with a card and a limit the signup holds a place from then on, for as long as its
   * payment page can be paid and 30 minutes more, and once paid until its company is made (migration
   * 4242). Call it outside a transaction, or in one that is read committed: any other finds no place. `SIGNUP_NOT_FOUND`,
   * `SIGNUP_NOT_STARTED`, `OFFER_NOT_VALID`, also when `signup_offer_mine` names a signup.
   */
  signup_set_offer(signupId: string, offerId: string): Promise<Signup>;
  /**
   * `signup_set_offer` for a client address (`ipHash`: `clientAddressHash`; null: none is known): besides, one
   * person and one address may hold only so many places at once, and take only so many in 24 hours, without
   * having paid (migration 4243). Over that `OFFER_HOLDS_LIMIT`, and no place is taken; who holds a place of this
   * offer with another signup hears it before `OFFER_NOT_VALID`, so that the other one is not ended for nothing.
   */
  signup_take_place(signupId: string, offerId: string, ipHash: string | null): Promise<Signup>;
  /**
   * Whether a started signup had a place of an offer and holds it no longer for as long as a payment page made
   * now can be paid, or is closed (migration 4243). False for one that never held any.
   */
  signup_place_lost(signupId: string): Promise<boolean>;
  /**
   * Closes a started signup that holds a place: no payment page is made for it any more (`signup_place_lost`),
   * and its place stays held until `signup_offer_release` (migration 4243). False: it holds none, or is paid.
   */
  signup_offer_close(signupId: string): Promise<boolean>;
  /**
   * Gives the place of a started signup back as if it had never been taken, because no payment page could be made
   * for it: it does not count among those of a day (migration 4243). False: it holds none, or is paid.
   */
  signup_offer_undo(signupId: string): Promise<boolean>;
  /** The other started signups of the same person that hold a place of this offer, in any version. */
  signup_offer_mine(signupId: string, offerId: string): Promise<string[]>;
  /** Gives the place of a started signup back; false: it held none, or it is paid and keeps it. */
  signup_offer_release(signupId: string): Promise<boolean>;
  /** The regions a new workspace may choose (open and serving themselves), `eu` first, then by id. */
  regions_open(): Promise<string[]>;
  /**
   * Sets the region a signup's workspace will live in; waits for a running `provision_tenant` of
   * it. `SIGNUP_NOT_FOUND`, `SIGNUP_PROVISIONED`, `REGION_CLOSED` (not one of `regions_open`).
   */
  signup_set_region(signupId: string, region: string): Promise<void>;
  /**
   * Makes a started signup whose offer needs no card a `trial` (its address was proven): true
   * once; false, the signup unchanged, when it is not started, its offer needs a card or is no
   * longer active, in time or with uses left, the address had a card-less trial with an end before (a
   * prospect offer excepted), or 3 card-less trials came from `ipHash` in the last 24 hours. For an
   * offer without an end the address may have fewer open workspaces on it than its `per_person`.
   */
  signup_mark_trial(signupId: string, ipHash: string): Promise<boolean>;
  /** One transaction: `offer_family_lock` first (migration 4201), so the uses of an offer are counted in turn. */
  provision_tenant(
    signupId: string,
    tenantId: string,
    ownerUserId: string,
    hostname: string,
  ): Promise<string>;
  billing_set_past_due(tenantId: string, since: Date | null): Promise<void>;
  /** Records a payment event id: true the first time, false when it was recorded before. */
  billing_event_once(eventId: string): Promise<boolean>;
  /**
   * Takes a payment event for the run `token` (an id of `newId()` made for this run; migration
   * 0647). `run`: the caller holds the event, does the work and then calls
   * `billing_event_finish`, or `billing_event_release` when the work failed. `busy`: another run
   * took it less than 300 seconds ago and has not answered; the caller does nothing and the
   * sender must come again. `done`: its work was finished.
   */
  billing_event_begin(eventId: string, token: string): Promise<BillingEventClaim>;
  /**
   * The work of the event is finished: it is recorded and every later `billing_event_begin`
   * answers `done`. False, and nothing written, when `token` does not hold the claim.
   */
  billing_event_finish(eventId: string, token: string): Promise<boolean>;
  /**
   * The run failed: no run holds the event, so the next delivery does its work at once. False,
   * and nothing written, when `token` does not hold the claim.
   */
  billing_event_release(eventId: string, token: string): Promise<boolean>;
  /**
   * What is known of a payment event and its subscription before it is applied (migration 5981).
   * `subscriptionId` is null for an event that is not about one.
   */
  billing_event_state(
    eventId: string,
    subscriptionId: string | null,
    eventAt: Date,
  ): Promise<BillingEventState>;
  /**
   * `billing_event_finish` with a note, in one step: `eventAt` is given for an event about the
   * subscription itself, `paidInvoiceId` for a paid or voided invoice of it. False, and nothing written,
   * when `token` does not hold the claim.
   */
  billing_event_done(
    eventId: string,
    token: string,
    about?: { subscriptionId: string | null; eventAt?: Date; paidInvoiceId?: string | null },
  ): Promise<boolean>;
  /**
   * True when an event about a subscription is older than the last one applied and the row still holds
   * what the events left (migration 5983): it is then recorded as `older`, not to be applied.
   */
  billing_event_older(eventId: string, subscriptionId: string, eventAt: Date): Promise<boolean>;
  /**
   * Records an event about a subscription as applied, with its time and id as the last one unless a
   * later one was applied (migration 5983). `token` (`billing_event_state`) is given when nothing was
   * saved for it: `changed`, and nothing recorded, when the subscription was written since. `missing`:
   * Stripe has no such subscription, which the record then says.
   */
  billing_event_applied(
    eventId: string,
    about: { subscriptionId: string; eventAt: Date; token: string | null; missing?: boolean },
  ): Promise<BillingEventApplied>;
  /**
   * Notes an event that was received and could not be applied (migration 5983). It does not count as
   * applied: the next delivery is.
   */
  billing_event_failed(eventId: string, subscriptionId: string | null): Promise<void>;
  /**
   * Saves a subscription (`row`: the row of `auth_subscription_save`) and, while it is current, the
   * tenant's plan `planKey` when there is such a plan, in one step under the lock of its tenant.
   * `token`: from `billing_event_state`, read before Stripe was asked for what is saved; it changes with
   * every save and every event applied (5983). `asOf`: null; `billing_event_applied` says by which event
   * the row is known. `beside`: it may be current beside another current one (staff made it at Stripe).
   */
  billing_subscription_save(
    row: Record<string, unknown>,
    save: { planKey: string | null; token: string; asOf: Date | null; beside: boolean },
  ): Promise<SubscriptionSaved>;
  /** The time the clock of the tenant's unpaid invoice is known as of; null when never written. */
  billing_clock_at(tenantId: string): Promise<Date | null>;
  /**
   * `billing_set_past_due` while the clock is still as of `seen`; it is then known as of `asOf`.
   * False, and nothing written, when it is not. `TENANT_NOT_FOUND`. `paid`: the subscription whose invoice
   * was paid, told while no clock runs; its debt is settled then (5993). Left out by a server from before:
   * the period of each subscription that was given up counts as paid.
   */
  billing_clock_save(
    tenantId: string,
    since: Date | null,
    seen: Date | null,
    asOf: Date,
    paid?: string | null,
  ): Promise<boolean>;
  /**
   * An invoice of the subscription was paid whose period ends on `until`, as Stripe names it: that period
   * counts from now on, in whatever order this and the end are told (migration 5993). Whether it is news;
   * false too when the tenant has no such subscription. `tenantId` null: the workspace that bought it is not
   * made yet; false when a tenant has the subscription by now.
   */
  billing_invoice_paid(
    tenantId: string | null,
    subscriptionId: string,
    until: Date,
  ): Promise<boolean>;
  /**
   * Tells staff (an alert, code `billing_unprovisioned`) of a paid signup whose workspace could not
   * be made; null: it is made, the alert is resolved. True when something was written.
   */
  billing_unprovisioned(signupId: string, failed: SignupUnprovisioned | null): Promise<boolean>;
  /**
   * Tells staff (an alert, code `billing_unmatched`) of a payment that made no workspace, because it is
   * not what the signup bought. False: staff closed that alert before. Throws rather than tell nobody.
   */
  billing_unmatched_open(payment: UnmatchedPayment): Promise<boolean>;
  /** The tenant's subscriptions that are active, trialing or past due (migration 5987). */
  billing_current_subscriptions(tenantId: string): Promise<CurrentSubscriptionIds[]>;
  /** The Checkout session stored for the signup (migration 5981), as `billing_checkout_session`. */
  signup_checkout_session(signupId: string): Promise<StoredCheckout>;
  /** As `billing_checkout_store`; a session is stored only while the signup is `started`. */
  signup_checkout_store(
    signupId: string,
    version: number,
    sessionId: string | null,
    terms: string | null,
  ): Promise<boolean>;
  /** The Checkout session stored for the tenant (migration 5980); version 0 when there never was one. */
  billing_checkout_session(tenantId: string): Promise<StoredCheckout>;
  /**
   * Stores the tenant's Checkout session (or, with null and null, forgets it) and raises the
   * version. True only while the version is still `version` and, for a session, while the tenant
   * has no current subscription and is not closed; a closing or deletion under way is waited for
   * (migration 5992). `terms` is 64 hex digits, given exactly when a session is.
   */
  billing_checkout_store(
    tenantId: string,
    version: number,
    sessionId: string | null,
    terms: string | null,
  ): Promise<boolean>;
  /**
   * The trace (an alert, rule `billing_duplicate`) of a paid subscription the tenant does not keep,
   * opened when there is none, with the current subscription it keeps. Null, and nothing written,
   * when it is no second subscription: its row is current (it is the one kept) or another
   * tenant's, or the tenant has no current one.
   */
  billing_duplicate_open(
    tenantId: string,
    subscriptionId: string,
    invoiceId: string | null,
  ): Promise<BillingDuplicate | null>;
  /**
   * Says how an open trace ended; true when this call changed it. An open `billing_unattached` of
   * the subscription is resolved with it.
   */
  billing_duplicate_settle(subscriptionId: string, state: 'cancelled' | 'kept'): Promise<boolean>;
  /**
   * Tells staff (an alert, code `billing_unattached`) of a subscription the tenant pays for and does
   * not get. False, and nothing written, when it has a row or the tenant is unknown.
   */
  billing_unattached_open(
    tenantId: string,
    subscriptionId: string,
    invoiceId: string | null,
    reason: BillingUnattachedReason,
  ): Promise<boolean>;
  /**
   * Stores what companies paid (`platform.revenue_entries`, migration 4312): at most 500 rows, each
   * written once and never changed. The database finds the company and the person of a row itself.
   * `added`: the rows that are new. `unknown`: rows of a subscription no company has; nothing is
   * written for them. `INVALID_BATCH` refuses all.
   */
  revenue_put(rows: readonly RevenueRowInput[]): Promise<{ added: number; unknown: number }>;
  /**
   * `erp_admin` only. The entries of these persons and of these companies, each once, the oldest
   * payment first; at most 500 ids of each (`INVALID_BATCH`).
   */
  revenue_of(userIds: readonly string[], tenantIds: readonly string[]): Promise<RevenueEntry[]>;
  /**
   * `erp_admin` only. When these persons made a workspace, those of deleted companies that paid
   * included; at most 500 ids (`INVALID_BATCH`).
   */
  revenue_workspaces_of(userIds: readonly string[]): Promise<RevenueWorkspace[]>;
  handoff_create(userId: string, tenantId: string): Promise<HandoffTicket>;
  handoff_redeem(tokenHash: string): Promise<Handoff | null>;
  /** The staff member of a `support` hand-off; null for a `self` one or an unknown id. */
  handoff_staff(handoffId: string): Promise<HandoffStaff | null>;
  /**
   * True only when the `support` hand-off's staff member is not banned and holds `support.signin`
   * now (`owner` always); false for anything else, never another detail.
   */
  handoff_staff_allowed(handoffId: string): Promise<boolean>;
  // The sign-in functions of migration 0501 (docs/design/part-05.md 3.2).
  /**
   * Extends the session of the token by its idle limit, never past its total limit, when less
   * than 90 % of the idle limit is left; the first touch of a session from before migration 0500
   * sets its total limit. The new expiry, or null when it did not move (unknown, expired or
   * support session, more than 90 % left).
   */
  signin_session_touch(token: string): Promise<Date | null>;
  /** Adds `passkey` to the session's methods when its user made a passkey in the last 5 minutes. */
  signin_session_add_passkey(token: string): Promise<boolean>;
  /** The user's unexpired sessions that are not support sessions, oldest first, at most 200. */
  signin_sessions_of_user(userId: string): Promise<SigninSession[]>;
  /** Ends that session when it is that user's and not a support session. */
  signin_session_end_one(userId: string, sessionId: string): Promise<boolean>;
  /** Ends the user's sessions but `keepToken`'s and the support sessions; the number ended. */
  signin_sessions_end_others(userId: string, keepToken: string | null): Promise<number>;
  /** As `signin_sessions_end_others`, only the sessions without passkey, totp or backup code. */
  signin_sessions_end_weak(userId: string, keepToken: string | null): Promise<number>;
  /** Ends the user's sessions of that tenant, support sessions excepted; the number ended. */
  signin_sessions_end_in_tenant(userId: string, tenantId: string): Promise<number>;
  /**
   * Applies a tenant's new policy to its sessions: deletes those that no longer satisfy it or
   * are past its limits, shortens the others (never lengthens). The number deleted, or that
   * would be with `dryRun`. `SIGNIN_POLICY_INVALID`.
   */
  signin_sessions_apply_policy(input: SigninPolicyApply): Promise<number>;
  /**
   * Ends the sessions of that tenant that hold `method` (a null `methods` read as `email-code`),
   * support sessions excepted; the number ended. A null tenant or an empty method: 0.
   */
  signin_sessions_end_method(tenantId: string, method: string): Promise<number>;
  /**
   * The sessions of that tenant that `signin_sessions_apply_policy` with the same policy keeps,
   * that hold no `sso`, and whose user's email domain (after the last `@`, lower case) is one of
   * `domains`, except `keepToken` and `exemptUserId`: counted with `dryRun`, else ended. Disjoint
   * from what `apply_policy` ends. `SIGNIN_POLICY_INVALID`.
   */
  signin_sessions_sso_required(input: SigninSsoRequired): Promise<number>;
  /**
   * Records which session an unused `self` hand-off was made from, by its token; false when that
   * session has ended: the hand-off is then handed to nobody.
   */
  signin_handoff_from(handoffId: string, token: string): Promise<boolean>;
  /** Ends that token's session and the others of the same sign-in in that browser; the number ended. */
  signin_sign_out(token: string): Promise<number>;
  /**
   * Joins that token's session, and its sign-in, to the sign-in `browserId` when the same person still
   * has a session of it; the sign-in it belongs to then, null for no session.
   */
  signin_browser_join(token: string, browserId: string): Promise<string | null>;
  /** As `handoff_create`, plus the sign-in the hand-off carries. `TENANT_NOT_FOUND`. */
  signin_handoff_create(
    userId: string,
    tenantId: string,
    proof: SigninProof,
  ): Promise<HandoffTicket>;
  /** The sign-in a hand-off carries; null for an unknown id. */
  signin_handoff_proof(handoffId: string): Promise<HandoffProof | null>;
  /** True when the tenant has a pending, unexpired invitation for the address (case ignored). */
  signin_invitation_open(tenantId: string, email: string): Promise<boolean>;
  /**
   * Gives a user their first name: only while their name is still `was`, which the caller read and
   * judged to be empty. True when it was set (migration 5940).
   */
  signin_user_name_first(userId: string, was: string, name: string): Promise<boolean>;
  branding_set(tenantId: string, branding: Branding): Promise<void>;
  usage_add(batch: UsageItem[]): Promise<void>;
  /**
   * One row per metric the tenant has in `usage_daily` over the last 35 days, by metric; the caller
   * names the tenant and has checked it (tenancy.md §3). An unknown tenant gives no row.
   */
  usage_now(tenantId: string): Promise<UsageNow[]>;
  /**
   * Adds the calls and errors of one key in one UTC hour, and its caller's address when one is
   * given; the caller names the tenant and has checked it (tenancy.md §3). `INVALID_HOUR`,
   * `INVALID_COUNT`.
   */
  api_key_usage_add(
    tenantId: string,
    keyId: string,
    hour: Date,
    calls: number,
    errors: number,
    address: string | null,
  ): Promise<void>;
  /**
   * The tenant's key hours with `from <= hour < to`, by key and hour. `INVALID_RANGE` over 35
   * days or when `to` is before `from`.
   */
  api_key_usage_of(tenantId: string, from: Date, to: Date): Promise<ApiKeyHour[]>;
  /** Deletes at most 5,000 of the tenant's key hours older than 100 days; the number deleted. */
  api_key_usage_prune(tenantId: string): Promise<number>;
  funnel_track(
    signupId: string | null,
    tenantId: string | null,
    event: FunnelEvent,
  ): Promise<boolean>;
  sweep_tenants(after: string | null, limit: number): Promise<string[]>;
  /** As `sweep_tenants`, only the tenants the region serves. `INVALID_LIMIT`. */
  sweep_region_tenants(region: string, after: string | null, limit: number): Promise<string[]>;
  /**
   * Ids of `active` tenants whose tenant database is `databaseId`, greater than `after` (null: from
   * the start), ascending, at most `limit`. `INVALID_LIMIT` outside 1 to 1000.
   */
  database_tenants(databaseId: string, after: string | null, limit: number): Promise<string[]>;
  /**
   * Whether rows of the tenant may still be written: it exists, and no deletion of it began to
   * remove them (also one that failed since). Asked for a `closed` tenant by the few who settle
   * there (`account: 'settles'` of `@erp/jobs`, the events of tenant payments).
   */
  tenant_settles(tenantId: string): Promise<boolean>;
  /**
   * Ids of the `closed` tenants whose tenant database is `databaseId` and for which `tenant_settles`
   * is true, paged as `database_tenants`. `INVALID_LIMIT` outside 1 to 1000.
   */
  settling_tenants(databaseId: string, after: string | null, limit: number): Promise<string[]>;
  job_cursor_get(name: string): Promise<string | null>;
  job_cursor_set(name: string, cursor: string): Promise<void>;
  /**
   * Adds a pending custom domain to the tenant and returns it. `INVALID_HOSTNAME`,
   * `RESERVED_HOSTNAME` (the app domain or a name under it), `HOSTNAME_TAKEN` (any tenant has
   * it), `TOO_MANY_DOMAINS`, `TENANT_NOT_FOUND`.
   */
  domain_request(tenantId: string, hostname: string): Promise<CustomDomain>;
  /**
   * Activates the tenant's pending custom domain (the caller has verified its DNS), or with
   * `remove` deletes it; another tenant's hostname changes nothing. Returns the tenant's custom
   * domains afterwards, so a null hostname lists them.
   */
  domain_activate(
    tenantId: string,
    hostname: string | null,
    remove?: boolean,
  ): Promise<CustomDomain[]>;
  /**
   * Records the outcome of one check of the tenant's custom domain (docs/design/part-01.md 2.7):
   * `checkedAt` now; `ok` clears `failingSince`, a failure sets it when it is null. Returns
   * `failingSince` afterwards. `DOMAIN_NOT_FOUND` when the tenant has no such custom domain.
   */
  domain_check_record(tenantId: string, hostname: string, ok: boolean): Promise<Date | null>;
  /**
   * Deletes the tenant's custom domain and every session of that tenant created on that
   * hostname; returns the number of sessions ended. `DOMAIN_NOT_FOUND` when the tenant has no
   * such custom domain (nothing is deleted then).
   */
  domain_deactivate(tenantId: string, hostname: string): Promise<number>;
  /**
   * The tenant's custom domains that are pending, or active and checked 60 minutes ago or more
   * (or never), or failing for 48 hours or more; oldest first.
   */
  domain_due(tenantId: string): Promise<DueDomain[]>;
  /** Every custom domain of the tenant with its clocks; oldest first. */
  domain_list(tenantId: string): Promise<ListedDomain[]>;
  /**
   * The tenant of an active portal name (`platform.portal_domains`, docs/design/part-20.md 3.3),
   * as `resolve_host` answers a workspace name; a closed tenant with `status` `closed`. A pending
   * or unknown name: null.
   */
  portal_domain_resolve(hostname: string): Promise<TenantRef | null>;
  /**
   * Adds a pending portal name to the tenant and returns the tenant's portal names, oldest first;
   * a null hostname only lists them. `TENANT_NOT_FOUND`, `INVALID_HOSTNAME`, `HOSTNAME_TAKEN`
   * (a portal or a workspace name of any tenant), `RESERVED_HOSTNAME` (at or under the parent
   * domain of any tenant's subdomain address), `TOO_MANY_DOMAINS` (5).
   */
  portal_domain_request(tenantId: string, hostname: string | null): Promise<ListedDomain[]>;
  /**
   * Activates the tenant's pending portal name (the caller has verified its DNS record) and
   * returns the tenant's portal names. `DOMAIN_NOT_FOUND` when the tenant has no such name.
   */
  portal_domain_activate(tenantId: string, hostname: string): Promise<ListedDomain[]>;
  /** As `domain_check_record`, for the tenant's portal name. `DOMAIN_NOT_FOUND`. */
  portal_domain_check_record(tenantId: string, hostname: string, ok: boolean): Promise<Date | null>;
  /**
   * Deletes the tenant's portal name. `DOMAIN_NOT_FOUND` when the tenant has no such name. The
   * caller deletes the portal sessions of that host (tenant rows).
   */
  portal_domain_deactivate(tenantId: string, hostname: string): Promise<void>;
  /** As `domain_due`, for the tenant's portal names. */
  portal_domain_due(tenantId: string): Promise<DueDomain[]>;
  /** Every name of the tenant's websites (`platform.site_domains`) with its clocks; oldest first. */
  site_domain_list(tenantId: string): Promise<SiteDomain[]>;
  /**
   * Adds a name to the tenant's site and returns every website name of the tenant, oldest first. A
   * `custom` name is pending, at most 3 for one site; a `subdomain` (the site's free address) is
   * active at once, one for each site. `TENANT_NOT_FOUND`, `INVALID_HOSTNAME`, `HOSTNAME_TAKEN` (a
   * workspace, a portal or a website of any tenant has it), `RESERVED_HOSTNAME` (`custom`: at or
   * under the parent domain of any tenant's workspace address; `subdomain`: a reserved first
   * label), `TOO_MANY_DOMAINS`. The caller has checked that the site is the tenant's.
   */
  site_domain_request(
    tenantId: string,
    siteId: string,
    hostname: string,
    kind: SiteDomain['kind'],
  ): Promise<SiteDomain[]>;
  /**
   * Activates the tenant's pending website name (the caller has verified its DNS record) and
   * returns the tenant's website names. `DOMAIN_NOT_FOUND` when the tenant has no such name.
   */
  site_domain_activate(tenantId: string, hostname: string): Promise<SiteDomain[]>;
  /** As `domain_check_record`, for the tenant's website name. `DOMAIN_NOT_FOUND`. */
  site_domain_check_record(tenantId: string, hostname: string, ok: boolean): Promise<Date | null>;
  /** Deletes the tenant's website name. `DOMAIN_NOT_FOUND` when the tenant has no such name. */
  site_domain_deactivate(tenantId: string, hostname: string): Promise<void>;
  /**
   * `erp_admin` only. With `on`, gives the tenant's site the platform's own domain and `www.` before it
   * as two active `custom` names; else takes these two from that site, whatever became of the tenant.
   * Whether a row changed. Only for the one active tenant whose overrides switch on the entitlement
   * `staff`: `NOT_THE_OWNER`, `MORE_THAN_ONE_OWNER`, `SITE_NOT_FOUND` (the tenant has no name of this
   * site), `INVALID_HOSTNAME`, `HOSTNAME_TAKEN`.
   */
  site_domain_give_main(
    tenantId: string,
    siteId: string,
    domain: string,
    on: boolean,
  ): Promise<boolean>;
  /** As `domain_due`, for the tenant's `custom` website names; a subdomain is never checked. */
  site_domain_due(tenantId: string): Promise<DueDomain[]>;
  /** The site of an active website name; a pending or unknown name: null. */
  site_host(hostname: string): Promise<SiteHostRow | null>;
  /** The one switch of every website; `on` is false when the table has no row. */
  site_switch(): Promise<{ on: boolean; changedAt: Date }>;
  /**
   * Writes what was read of a site of the tenant into the list of staff (`platform.site_states`).
   * True when written; false, and nothing changed, when a later reading stands there already.
   * `TENANT_NOT_FOUND` (a closed tenant is known).
   */
  site_state_put(tenantId: string, siteId: string, reading: SiteStateReading): Promise<boolean>;
  /** The tenant's rows of the list of staff, by the id of the site. */
  site_states_of(tenantId: string): Promise<SiteStateRow[]>;
  /**
   * Keeps how far the nightly look of `day` (`YYYY-MM-DD`) has come on a site: the last version
   * looked at (null: the site is done) and how many looks of that day failed so far. False, and
   * nothing changed, when the site has no row or the row is of a later day.
   */
  site_look_note(
    tenantId: string,
    siteId: string,
    day: string,
    after: string | null,
    failed: number,
  ): Promise<boolean>;
  /**
   * Stores what a visitor reported of a site (`platform.site_reports`, for staff alone). True when it
   * is new; false, and nothing written, when `commandId` was stored before. `SITE_NOT_FOUND` when the
   * tenant has no name of this site. No function gives a report back.
   */
  site_report_put(tenantId: string, siteId: string, report: SiteReportInput): Promise<boolean>;
  /**
   * Adds 1 to 500 counts of websites (`platform.site_measures`) and answers how many rows changed.
   * `INVALID_BATCH`, and nothing written, for a wrong one among them; a site without a name is left
   * out. With `limitMs` it is cancelled after that time and throws `PlatformTimeout`; whether it was
   * counted is then unknown.
   */
  site_measures_add(rows: readonly SiteMeasure[], limitMs?: number): Promise<number>;
  /**
   * Notes in `platform.hostname_holds` that the tenant holds the name of the hash (a keyed hash the
   * database cannot make; packages/server/src/domain-proof.ts). False for an unknown tenant. `asOf`:
   * when the caller saw it (left out: now); what another tenant noted later stands.
   */
  hostname_hold(tenantId: string, nameHash: string, asOf?: Date): Promise<boolean>;
  /** Whether another tenant held that name last, one deleted since included; never says who. */
  hostname_held_by_other(tenantId: string, nameHash: string): Promise<boolean>;
  /**
   * Notes the call `call` to the hosting about the tenant's name for `seconds`, again: from now on
   * (migration 6007); until it ends or runs out no other tenant gets the name (`HOSTNAME_TAKEN`). False
   * when the name is another tenant's or there is no such tenant. `INVALID_LEASE`.
   */
  hosting_call_begin(
    tenantId: string,
    hostname: string,
    call: string,
    seconds: number,
  ): Promise<boolean>;
  /** Takes the tenant's note back; none is no error. */
  hosting_call_end(tenantId: string, call: string): Promise<void>;
  /**
   * At most `limit` names of the workspaces the region serves whose deletion holds until their names
   * are off the hosting (migrations 2091 and 4503), the one looked at longest ago first. `INVALID_LIMIT`.
   */
  hostnames_leaving(region: string, limit: number): Promise<LeavingHostname[]>;
  /**
   * Leases such a name for `seconds` to whoever takes it off the hosting (migration 6003); false when
   * the deletion does not wait for it any more or somebody's lease stands. A lease only ends by
   * `hostname_release_end` or by its time. `INVALID_LEASE`.
   */
  hostname_release_begin(
    name: Pick<LeavingHostname, 'tenantId' | 'kind' | 'hostname'>,
    lease: string,
    seconds: number,
  ): Promise<boolean>;
  /** Ends the name as its `deactivate` does while `lease` stands; false otherwise: nothing is deleted. */
  hostname_release_end(
    name: Pick<LeavingHostname, 'tenantId' | 'kind' | 'hostname'>,
    lease: string,
  ): Promise<boolean>;
  /**
   * The connected names of the next `limit` workspaces after `after` (null: from the first) that have
   * any and that the region serves, closed ones included (migration 6001; the free address of a website
   * too since 6010), by the workspaces' ids; all names of each. `INVALID_LIMIT`.
   */
  hostnames_connected(
    region: string,
    after: string | null,
    limit: number,
  ): Promise<{ tenantId: string; hostname: string }[]>;
  /**
   * Stores reference rates of `provider` (`platform.fx_rates`) and returns how many rows it
   * inserted; a stored day and currency is never changed. `INVALID_BATCH` refuses the whole batch
   * (docs/design/part-14.md 3.1): nothing is written.
   */
  fx_rates_put(provider: 'ecb', batch: FxRateItem[]): Promise<number>;
  /**
   * The reference rates of the latest stored day not after `day` (`YYYY-MM-DD`), one row per
   * currency; none when nothing is stored on or before it. `UNKNOWN_PROVIDER`.
   */
  fx_rates_on(provider: 'ecb', day: string): Promise<FxRateRow[]>;
  /**
   * The platform's default design pack key (`platform.design_settings`), or `default` when none is
   * stored (QDSN.3). The caller checks the key against the registry.
   */
  design_default(): Promise<string>;
  /**
   * The release of the place catalogue in use (`platform.finder_catalogues`, state `active`), or
   * null when none is (track TLFC, migration 3900). The same for every tenant.
   */
  finder_catalogue_active(): Promise<string | null>;
  /**
   * The release in use and, by country, the SHA-256 of its `index.json.gz` as the import noted it; a
   * country without one is absent. Null when none is in use (track TLFC, migration 3902). The same
   * for every tenant.
   */
  finder_catalogue_in_use(): Promise<{ release: string; index: Record<string, string> } | null>;
  /**
   * Those of `ids` (at most 1,000, else `TOO_MANY_IDS`) that staff took out of the place catalogue
   * (`platform.finder_removals`, migration 3902). Never the list itself. The same for every tenant.
   */
  finder_removed(ids: string[]): Promise<string[]>;
  /**
   * The assistant's mode for everyone (`platform.assistant_switch`): `on`, `ask_always`,
   * `read_only` or `off`; `off` when the row is missing, because it is the emergency stop. It
   * rejects after 4 s without an answer, and its query is cancelled then.
   */
  assistant_mode(): Promise<string>;
  /**
   * Which parts of the personal layer may work at all (`platform.personal_switch`, set by staff);
   * four times false when the row is missing, because it is the emergency stop. It rejects after
   * 4 s without an answer, and its query is cancelled then.
   */
  personal_switch(): Promise<{
    layout: boolean;
    fields: boolean;
    pages: boolean;
    share: boolean;
  }>;
  /**
   * Adds a pending sending domain to an active tenant (`platform.email_domains`) and returns it.
   * `INVALID_DOMAIN` (not a lower-case DNS name), `DOMAIN_TAKEN` (a tenant, this one included,
   * holds it), `TOO_MANY_DOMAINS` (5 per tenant), `TENANT_NOT_FOUND`. The platform's own domains
   * are the caller's to refuse.
   */
  email_domain_add(tenantId: string, domain: string, provider: string): Promise<EmailDomain>;
  /**
   * Sets the members of `patch` on the tenant's own domain and returns it; another tenant's or
   * an unknown domain: null, nothing changes.
   */
  email_domain_set(
    tenantId: string,
    domain: string,
    patch: EmailDomainPatch,
  ): Promise<EmailDomain | null>;
  /** Deletes the tenant's own domain: true when it was there. */
  email_domain_remove(tenantId: string, domain: string): Promise<boolean>;
  /** The tenant's sending domains, by name. */
  email_domains_of(tenantId: string): Promise<EmailDomain[]>;
  /** The tenant's sending domains whose next check is due (`nextCheckAt` not in the future). */
  email_domains_due(tenantId: string): Promise<EmailDomain[]>;
  /**
   * Notes the provider's id of a message the tenant sent (a repeated provider id is ignored),
   * then deletes at most 100 notes of any tenant older than 30 days.
   */
  email_send_note(tenantId: string, messageId: string, providerId: string): Promise<void>;
  /** The tenant and message of a provider's message id; null for an unknown id. */
  email_send_find(providerId: string): Promise<EmailSend | null>;
  /** The tenant's name, subdomain, mail pause and last resume. `TENANT_NOT_FOUND`. */
  email_tenant_info(tenantId: string): Promise<EmailTenantInfo>;
  /**
   * Pauses the tenant's external mail unless it is paused already (the first pause stays).
   * True only when this call paused it, so the caller alerts once.
   */
  email_tenant_pause(tenantId: string, reason: EmailPauseReason): Promise<boolean>;
  /**
   * Claims a provider's account id (`kind`, `externalId`) for the tenant's inbox channel. Held
   * already by the same tenant and channel: nothing changes. `ROUTE_TAKEN` when another tenant,
   * or another channel of this one, holds it; `TENANT_NOT_FOUND` for an unknown or closed tenant.
   */
  inbox_route_claim(
    tenantId: string,
    kind: string,
    externalId: string,
    channelId: string,
  ): Promise<void>;
  /** Releases the tenant's own route: true when it was there; another tenant's stays. */
  inbox_route_release(tenantId: string, kind: string, externalId: string): Promise<boolean>;
  /**
   * Releases the tenant's own route only while it still names `channelId`: true when it went; a
   * route of another tenant or another channel stays (TINB2S15a).
   */
  inbox_route_release_channel(
    tenantId: string,
    kind: string,
    externalId: string,
    channelId: string,
  ): Promise<boolean>;
  /**
   * The tenant and channel holding an account id; null for an unknown one, and for a tenant that
   * is closed or whose billing stage is `shut` (TINB2S15a).
   */
  inbox_route_find(kind: string, externalId: string): Promise<InboxRouteTarget | null>;
  /** The tenant's routes, by kind and account id (the reconcile job). */
  inbox_routes_of(tenantId: string): Promise<InboxRoute[]>;
  /**
   * Mirrors what the tenant's jobs know of its type moves into `platform.record_type_moves`
   * (docs/design/part-33.md 2.13): per type the reported columns are inserted or replaced, with
   * `reportedAt`; the staff requests and confirmations are never touched. At most 50 items;
   * `INVALID_BATCH` refuses the whole batch for any other shape (nothing is written). An unknown
   * tenant: nothing is written.
   */
  record_type_move_report(tenantId: string, items: RecordTypeMoveReport[]): Promise<void>;
  /**
   * Mirrors the tenant's published configuration into `platform.tenant_config_state`, which the
   * staff pages read (docs/design/part-12.md 3.1); version 0 without pins: read, and nothing is
   * published. A report of the client role replaces a lower version only, one of the staff side
   * whatever is there. `INVALID_CONFIG_REPORT` for a version below 0, more than 64 pins or 16,384
   * bytes of them, and a time that is not finite. An unknown tenant: nothing is written.
   */
  tenant_config_report(
    tenantId: string,
    version: number,
    pins: readonly { templateId: string; version: number }[],
    publishedAt: Date | null,
  ): Promise<void>;
  /**
   * The move settings, the generated tables counted on the tenant's database, and the staff
   * requests of this tenant's types (by type id).
   */
  record_type_moves_for(tenantId: string): Promise<RecordTypeMovesFor>;
  /**
   * The script of the tenant with id `scriptId` (when not null) or key `key`, with what a run
   * needs of its active version (docs/design/part-19.md 3.1); never its code. Another tenant's or
   * an unknown script: null. The tenant id is trusted: the server passes the host's tenant.
   */
  script_run_target(
    tenantId: string,
    scriptId: string | null,
    key: string | null,
  ): Promise<ScriptRunTarget | null>;
  /** The tenant's scripts that have or had an active version, by key; never their code. */
  scripts_of_tenant(tenantId: string): Promise<TenantScript[]>;
  /**
   * Stores a new OAuth state of the tenant's connection: its SHA-256 (hex) and the sealed PKCE
   * verifier. Removes the tenant's states older than 10 minutes first. `TENANT_NOT_FOUND` for an
   * unknown or closed tenant, `OAUTH_STATE_LIMIT` when it holds 20 live states; a stored hash is
   * never overwritten (the unique violation, 23505).
   */
  oauth_state_put(
    stateHash: string,
    tenantId: string,
    connectionId: string,
    box: JsonObject,
  ): Promise<void>;
  /**
   * The state of that hash when it is less than 10 minutes old and its tenant active, else null.
   * Consumes nothing.
   */
  oauth_state_peek(stateHash: string): Promise<OAuthState | null>;
  /**
   * Deletes the state of that hash and answers it when it was less than 10 minutes old and its
   * tenant active, else null (an expired state is deleted all the same). Answers a state once.
   */
  oauth_state_take(stateHash: string): Promise<OAuthState | null>;
  /**
   * Every setting of one preset (`plan:<plan key>` or a named preset), ordered by module and key;
   * an unknown preset has none. Presets are platform data of no tenant (track TSET).
   */
  module_setting_presets_of(preset: string): Promise<ModuleSettingPresetRow[]>;
  /**
   * The named preset staff assigned to the tenant (`tenant_overrides.setting_preset`); null when
   * none, or for an unknown tenant. A plan's preset is never assigned: the caller builds
   * `plan:<plan key>` from the tenant runtime.
   */
  module_setting_preset_name(tenantId: string): Promise<string | null>;
  /**
   * The advertising fee of a plan in basis points (`platform.ads_fees`, track TADY); null when none
   * is set or the plan is unknown. A fee of 0 is a value. Platform data of no tenant.
   */
  ads_fee_of(planKey: string): Promise<number | null>;
  /**
   * The published industry playbook of a segment (a trade): its version and document only; null
   * when the segment has none. Platform data of no tenant, the same for every caller (TKNW2).
   */
  knowledge_playbook_published(segment: string): Promise<KnowledgePlaybookPublished | null>;
  /**
   * Claims a Calendly route key (`kind`, `externalId`) for the tenant's scheduling connection.
   * Held already by the same tenant and connection: nothing changes. `ROUTE_TAKEN` when another
   * tenant, or another connection of this one, holds it; `TENANT_NOT_FOUND` for an unknown or
   * closed tenant.
   */
  schedule_route_claim(
    tenantId: string,
    kind: string,
    externalId: string,
    connectionId: string,
  ): Promise<void>;
  /** Releases the tenant's own route: true when it was there; another tenant's stays. */
  schedule_route_release(tenantId: string, kind: string, externalId: string): Promise<boolean>;
  /** The tenant and connection holding a route key; null for an unknown one. */
  schedule_route_find(kind: string, externalId: string): Promise<ScheduleRouteTarget | null>;
  /**
   * The stored policy of a kind of test, read as one state: the row of `kind` when there is one,
   * and the row of every family that has one (`family:<family>`), ordered by kind. A row with
   * `rev` 0 reads like no row. Never who confirmed the limits, why, or the history (track TAB3).
   */
  experiment_policy(kind: string): Promise<ExperimentPolicyRow[]>;
  /**
   * How often each limit refused each version of the tenant's test, summed from the day `since`
   * (`YYYY-MM-DD`, UTC) on. Only rows of both that tenant and that test: a test of another tenant
   * or of the platform has none (track TAB3).
   */
  experiment_touch_counts(
    tenantId: string,
    testId: string,
    since: string,
  ): Promise<ExperimentTouchCount[]>;
  /**
   * Reports an act of `version` that the limit `code` refused, and counts it for today (UTC). Without
   * `tenantId` and with `never` (a limit of kind `never`) the version of that open platform test is
   * not given out again after this call: `dropped`, or for a watched winner `return_wanted`; a
   * version dropped before, `a`, and a test that is not open are `counted`. With `tenantId` it only
   * counts, the tenant's own test is moved in the tenant. `testId` null: no open test.
   * `INVALID_TOUCH` for a kind that is none, a code without 1 to 80 characters or a version that is
   * no key; `TENANT_NOT_FOUND`; `TEST_TAKEN` when the test is another owner's (track TAB3).
   */
  experiment_touch(
    kind: string,
    testId: string | null,
    version: string,
    code: string,
    never: boolean,
    tenantId: string | null,
  ): Promise<ExperimentTouchEffect>;
  /**
   * Counts one more under `key` in the door's own table (`platform.door_marks`) and answers the
   * count with the end of its window; a window that is over starts again with 1. Null, and nothing
   * counted, for a key shorter than 16 or longer than 200 characters or in the form of a ticket's
   * id, and for a window outside 1 to 86,400 seconds: the caller treats null as over its limit.
   * With `limitMs`, a call that takes longer, the wait for a connection included, is cancelled and
   * throws `PlatformTimeout`; whether it was counted is then unknown.
   */
  door_count(key: string, seconds: number, limitMs?: number): Promise<DoorCount | null>;
  /**
   * Counts one more under each of 1 to 8 keys, one after the other as `door_count` does, and stops
   * after the first count over its `max`: the answer has one count for each key counted, in their
   * order. All or nothing: a call that fails has counted none of them. Name what many callers share
   * last. Empty, and nothing counted, when `door_count` would answer null for one of them.
   * `limitMs` as for `door_count`.
   */
  door_count_all(counters: readonly DoorCounter[], limitMs?: number): Promise<DoorCount[]>;
  /**
   * Uses a ticket of the door up: true the first time, false ever after. The id is kept until
   * `until`, at most 26 hours. `limitMs` as for `door_count`; whether the ticket was used up is
   * then unknown.
   */
  door_use(ticketId: string, until: Date, limitMs?: number): Promise<boolean>;
  /**
   * Deletes at most `limit` (1 to 10,000) rows of the door whose end is past, the oldest first,
   * and answers how many; it waits for no row a sending holds. `INVALID_LIMIT`.
   */
  door_clean(limit: number): Promise<number>;
  /** Every open test of the platform (`running`, `waits` or `watching`), by id (design part 43). */
  experiments_open(): Promise<ExperimentRow[]>;
  /**
   * Notes which version a unit of a platform test got and answers the stored row, which wins over
   * the drawn one. `before` is the unit this one was until now (the visitor who became the person
   * `userId`): the person keeps its version, also after the last day of intake. Null: the test is
   * not open, or takes no new units and this one has no row. `USER_REQUIRED` for `before` without
   * `userId`; `INVALID_DRAW` when the stage has no such version with that share; `INVALID_UNIT`
   * unless the unit has 1 to 120 characters. One call per transaction (this one is).
   */
  experiment_unit_note(
    testId: string,
    unit: string,
    before: string | null,
    version: string,
    stage: number,
    share: number,
    userId: string | null,
  ): Promise<ExperimentUnitRow | null>;
  /**
   * Writes the row by which staff find a test of a tenant; false when the stored one has the same
   * or a higher `rev`. `TENANT_NOT_FOUND` for an unknown tenant, `TEST_TAKEN` when the index holds
   * the test under another tenant. A signpost, never the truth about a test: a tenant and a test
   * the index does not contradict are trusted.
   */
  experiment_index_put(
    tenantId: string,
    testId: string,
    kind: string,
    state: string,
    outcome: string | null,
    rev: number,
  ): Promise<boolean>;
  /** Whether testing is off for all, for this kind or for this tenant; never which, why or by whom. */
  experiment_off(kind: string, tenantId: string | null): Promise<boolean>;
  /**
   * The state of an automation for one tenant, read before every run (docs/design/part-44.md
   * section 7): null when the key is unknown or has no version in use. The tenant id is trusted:
   * the server passes the host's tenant (or the job's own).
   */
  automation_state(key: string, tenantId: string): Promise<AutomationStateRow | null>;
  /**
   * The content of one version, which never changes; null for an unknown one. Platform data of no
   * tenant, the same for every caller.
   */
  automation_content(
    key: string,
    number: number,
  ): Promise<{ format: number; content: JsonObject; sha256: string } | null>;
  /**
   * Sets (never adds) what a version did for the tenant on one UTC day (`YYYY-MM-DD`); `trialId`
   * is the zero id outside a trial. False, and nothing written, for a tenant that is unknown or
   * not active, an unknown version, a day later than tomorrow or more than 181 days ago, and a
   * `seq` lower than the stored one. `INVALID_TOTALS` for anything but whole counts and finite
   * figures. The tenant id is trusted, as in `automation_state`.
   */
  automation_totals_put(
    tenantId: string,
    key: string,
    number: number,
    trialId: string,
    stage: number,
    day: string,
    seq: number,
    totals: AutomationTotals,
  ): Promise<boolean>;
  /** Every tenant database of the registry that is not `retired`, by id (part 30, 3.1). */
  databases_list(): Promise<DatabaseEntry[]>;
  /**
   * The region of a tenant database whatever its state, a `retired` one included; null for an id
   * without a row (TS7BS17).
   */
  database_region(databaseId: string): Promise<string | null>;
  /**
   * The sealed connection URL of the calling login role for one database (the `client` row for
   * erp_client, `admin` for erp_admin); null when that role has none there.
   */
  database_endpoint(databaseId: string): Promise<string | null>;
  /**
   * The tenant's payment account that is not `closed`, else the one that was closed last, and the
   * time of this look (`askedAt`, for `payment_account_set`: take it before asking the provider);
   * null for a tenant that never had one.
   */
  payment_account_get(tenantId: string): Promise<PaymentAccount | null>;
  /**
   * The tenant an account belongs to, also after it was closed or replaced, with its state; null
   * for an unknown one.
   */
  payment_account_find(accountId: string): Promise<PaymentAccountOwner | null>;
  /**
   * Stores a new account of the tenant and answers the tenant's account that is not `closed`. A
   * tenant that has one keeps it, and the new one is stored as `closed`: the answer then names
   * another account than the one given. `ACCOUNT_TAKEN` when another tenant has the account,
   * closed or not, or when it is a closed one of this tenant, which never opens again;
   * `TENANT_NOT_FOUND` for an unknown or closed tenant.
   */
  payment_account_put(
    tenantId: string,
    provider: PaymentAccountProvider,
    accountId: string,
  ): Promise<PaymentAccountRow>;
  /**
   * Stores the state of an account of the tenant; true when it has that state afterwards. `closed`
   * is stored whatever the time, and a closed account never changes again; another state only when
   * `askedAt` (of `payment_account_get`, never the caller's own clock) is not older than the
   * stored `checkedAt`.
   */
  payment_account_set(
    tenantId: string,
    accountId: string,
    state: PaymentAccountState,
    askedAt: Date,
  ): Promise<boolean>;
  /**
   * Notes that the dedicated database was written to (`touched_at`, part 30, 3.4); any other kind or
   * an unknown id changes nothing. Rejects, its statement cancelled, without an answer in 5 seconds.
   */
  database_touch(databaseId: string): Promise<void>;
  /**
   * The sealed `dispatch` credential of a database, for a process that runs the queue
   * (`erp_dispatch` itself reads nothing here, tenancy.md §1.8); null when it has none and for a
   * database of kind `restore`.
   */
  dispatch_endpoint(databaseId: string): Promise<string | null>;
  /**
   * Takes requests from a bucket of an advertising platform and from the tenant's share of it, both
   * or neither: 0 when taken, else the milliseconds until the caller may ask again (at least 1).
   * `ADS_PACE_INPUT` for a cost below 1 or above `max`, a window outside 1 to 3,600 seconds, a
   * share below 1 or a tenant without one.
   */
  ads_pace_take(take: AdsPaceTake): Promise<number>;
  /**
   * What the account still has to wait, the platform-wide stop included, and both streaks, which
   * stay after a stop has ended. `platformAccount` is the account of the platform-wide row (`*`);
   * only tests pass their own.
   */
  ads_hold_get(
    platform: AdsPlatformKey,
    account: string,
    platformAccount?: string,
  ): Promise<AdsHold>;
  /**
   * Stops the account (`*`: the whole platform) for the wait the platform named, at most 24 hours;
   * with null, or below 1, for 60 seconds, doubled each time to 30 minutes. Never shortens a stop.
   */
  ads_hold_put(
    platform: AdsPlatformKey,
    account: string,
    retryAfterMs: number | null,
  ): Promise<void>;
  /** Resets the streak of the account; a stop that still runs keeps its time. */
  ads_hold_clear(platform: AdsPlatformKey, account: string): Promise<void>;
  /**
   * Adds one to the tenant's count of the code on today (UTC), for the staff alarm, and removes the
   * tenant's counts older than 30 days. Writes nothing for an id that names no tenant. Under
   * `stripe` (prepaid advertising money) the tenant may be null: counted under the nil id.
   */
  ads_alarm_note(platform: AdsPlatformKey, tenantId: string, code: AdsAlarmCode): Promise<void>;
  ads_alarm_note(
    platform: 'stripe',
    tenantId: string | null,
    code: AdsFundsAlarmCode,
  ): Promise<void>;
  /**
   * Notes that the vendor of a connector type refused the platform's own OAuth client now, for the
   * staff alert `oauth_client_refused`; one row per connector type, naming no tenant.
   */
  oauth_client_refusal_note(connector: string, code: string): Promise<void>;
  /**
   * Notes that a refresh of the connector type worked (`refreshed`) or was refused with a code
   * nobody listed, for the staff alert `oauth_refusal_unlisted`; names no tenant.
   */
  oauth_refresh_outcome_note(connector: string, outcome: string): Promise<void>;
  /** When a refresh of the connector type last worked, for any customer; null for never. */
  oauth_refreshed_at(connector: string): Promise<Date | null>;
  /**
   * The manager credential of an advertising platform, still sealed (`box`) or still encrypted
   * (`inbox`); null without a row. This and the next four are the client role's alone.
   */
  ads_manager_get(platform: AdsPlatformKey): Promise<AdsManager | null>;
  /**
   * Takes the row's lease for 1 to 120 seconds under a new id (`newId()`) and answers its end; null
   * while a lease runs or without a row. `ADS_MANAGER_INPUT` for a time outside that range.
   */
  ads_manager_lease(
    platform: AdsPlatformKey,
    leaseId: string,
    seconds: number,
  ): Promise<Date | null>;
  /**
   * Writes the outcome, empties the inbox and ends the lease, and answers true; false, with nothing
   * written, when the row no longer holds the lease id (a new credential was set, or another took
   * over the lease after it ran out). `ADS_MANAGER_INPUT` for a value the table refuses.
   */
  ads_manager_store(store: AdsManagerStore): Promise<boolean>;
  /** Ends the lease and changes nothing else; false when the row does not hold the lease id. */
  ads_manager_release(platform: AdsPlatformKey, leaseId: string): Promise<boolean>;
  /** Notes the first accepted request of a `ready` credential; false when nothing was to note. */
  ads_manager_verified(platform: AdsPlatformKey): Promise<boolean>;
  /**
   * Offers how a file of the tenant was read to the shelf of learned import profiles (migration
   * 4030, track TIMPL1). `body` is a checked `LearnedBody` of `@erp/server`; `unfamiliar` its
   * headers no dictionary knows. The same id again does nothing. `INVALID_OFFER` for anything
   * out of its limits, `TENANT_NOT_FOUND` for an unknown or closed tenant, `TOO_MANY_OFFERS`
   * when the tenant has 50 open ones or made 1,000 in all.
   */
  intake_profile_offer(
    tenantId: string,
    offerId: string,
    offeredBy: string,
    signatures: string[],
    body: Json,
    unfamiliar: string[],
  ): Promise<void>;
  /** The tenant's offers, newest first, also those of a closed tenant. */
  intake_profile_offers_of(tenantId: string): Promise<IntakeProfileOffer[]>;
  /**
   * Withdraws the tenant's offer: its text goes, and the profile made from it too, unless another
   * tenant offered the same text. An id nobody has is remembered, so that the offer is not taken
   * when it comes later (`TOO_MANY_OFFERS` after 200 of them). An offer of another tenant:
   * nothing, no error. `SHELF_BUSY` when the tenant's row is held for more than 5 seconds: nothing
   * was changed, and the same call may be made again.
   */
  intake_profile_withdraw(tenantId: string, offerId: string): Promise<void>;
  /**
   * The published profiles that share a signature, the best match first; at most 20. Asked with
   * more than 20 signatures, or with one that is not 64 lower-case hexadecimal characters, it finds
   * nothing and says nothing: a caller with more tables than that asks more than once.
   */
  intake_profiles_by_signature(signatures: string[]): Promise<IntakeProfile[]>;
}

/** A counter `door_count_all` counts: `max` is a whole number from 0. */
export interface DoorCounter {
  key: string;
  seconds: number;
  max: number;
}

/** What `door_count` answers: the count with this call, and the end of its window. */
export interface DoorCount {
  count: number;
  expiresAt: Date;
}

/** The advertising platforms the checks of migrations 4100 and 4101 know. */
export type AdsPlatformKey = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';
/** What `platform.ads_alarms` counts for an advertising platform. */
export type AdsAlarmCode = 'wrong_account';
/** What it counts under `stripe`: the alarms of prepaid advertising money (migration 4173). */
export type AdsFundsAlarmCode =
  | 'invoice_mismatch'
  | 'paid_without_money'
  | 'refund_failed'
  | 'dispute'
  | 'fee_missing'
  | 'share_open';
/** The input of `ads_pace_take`; `tenant: null` skips the tenant's share. */
export interface AdsPaceTake {
  platform: AdsPlatformKey;
  /** At most 120 characters. */
  bucket: string;
  windowSeconds: number;
  /** What the whole app may use in one window of the bucket. */
  max: number;
  /** The tenant and what it may use in one window of the platform. */
  tenant: { id: string; max: number } | null;
  cost: number;
}
/** What `ads_hold_get` answers; 0 milliseconds: no stop. */
export interface AdsHold {
  normalMs: number;
  safetyMs: number;
  /** The stops of the account in a row; above 0, an accepted answer calls `ads_hold_clear`. */
  streak: number;
  /** The same of the platform-wide row. */
  platformStreak: number;
}
/** `received`: handed over, not opened yet; `ready`: usable; `failed`: see the error. */
export type AdsManagerState = 'received' | 'ready' | 'failed';
/** Why a manager credential is not usable (`platform.ads_managers.last_error`). */
export type AdsManagerError =
  | 'inbox_mismatch'
  | 'inbox_unreadable'
  | 'sign_in_again'
  | 'bad_shape'
  | 'secrets_unavailable';
/** What `ads_manager_get` answers: no plain credential, and not the id of a running lease. */
export interface AdsManager {
  platform: AdsPlatformKey;
  externalId: string;
  billingId: string | null;
  /** The credential, sealed by the client side. */
  box: JsonObject | null;
  /** A credential staff handed over, encrypted for the client side. */
  inbox: string | null;
  /** The end of the access token in the box. */
  expiresAt: Date | null;
  leaseUntil: Date | null;
  state: AdsManagerState;
  lastError: AdsManagerError | null;
  setAt: Date | null;
  verifiedAt: Date | null;
  checkRequestedAt: Date | null;
}
/** The input of `ads_manager_store`; `box`, `expiresAt` and `lastError` replace what is stored. */
export interface AdsManagerStore {
  platform: AdsPlatformKey;
  /** The id the lease was taken under. */
  leaseId: string;
  /** At most 65,536 bytes as JSON text; null removes the stored box. */
  box: JsonObject | null;
  expiresAt: Date | null;
  state: AdsManagerState;
  lastError: AdsManagerError | null;
  /** True only when the platform just issued a token for the credential. */
  verified: boolean;
}

/**
 * An open test of the platform, as `experiments_open` answers it. Callers share the row, so it is
 * read-only and its times are ISO text (UTC). `versions`, `stages` and `goals` have the shapes of
 * `TestVersion`, `Stage` and `Goal` in packages/experiments/src/types.ts.
 */
export interface ExperimentRow {
  readonly id: string;
  readonly kind: string;
  readonly subject: string;
  readonly state: 'running' | 'waits' | 'watching';
  readonly delivery: 'drawn' | 'outside';
  readonly watchedBy: 'engine' | 'kind';
  readonly versions: readonly {
    readonly key: ExperimentVersionKey;
    readonly ref: string;
    readonly content: Json;
    readonly droppedAt: string | null;
    readonly dropCode: string | null;
  }[];
  readonly stages: readonly {
    readonly no: number;
    readonly from: string;
    readonly shares: Readonly<Partial<Record<ExperimentVersionKey, number>>>;
  }[];
  readonly goals: readonly JsonObject[];
  readonly winner: ExperimentVersionKey | null;
  readonly intakeUntil: string;
  readonly watchedUntil: string | null;
  readonly limitsRev: number | null;
  readonly waived: readonly string[];
  readonly rev: number;
  /** The code of the limit for which the watched winner goes back; null: nothing asks for it. */
  readonly returnWanted: string | null;
}
/** `a` is the version in use when the test began. */
export type ExperimentVersionKey = 'a' | 'b' | 'c' | 'd';
/** What a unit of a platform test got, as `experiment_unit_note` stored it. */
export interface ExperimentUnitRow {
  version: ExperimentVersionKey;
  stage: number;
  /** The version's part of 10,000 in that stage. */
  share: number;
  /** Its result enters the figures; false for a visitor who became a person. */
  counted: boolean;
  /** ISO text (UTC). */
  seenAt: string;
  /** This call stored the row. */
  added: boolean;
}

/** An offer to the shelf of learned import profiles, as its own tenant sees it. */
export interface IntakeProfileOffer {
  id: string;
  state: 'offered' | 'published' | 'rejected' | 'withdrawn';
  /** The person of the tenant who offered it. */
  offeredBy: string;
  offeredAt: Date;
  reviewedAt: Date | null;
  reason: 'not_a_known_system' | 'looks_like_data' | 'duplicate' | 'wrong_mapping' | null;
  /** The name staff gave the profile it stands behind. */
  profileName: string | null;
  /** Only while the state is `offered`. */
  body: Json | null;
}

/** A published profile: nothing in it says who offered it, how many did, or when. */
export interface IntakeProfile {
  id: string;
  name: string;
  version: number;
  signatures: string[];
  body: Json;
}

/** A connection a script version may use, by key, with its host as of activation. */
export interface ScriptConnection {
  key: string;
  host: string;
}
/**
 * What `script_run_target` answers. The version members are those of the active version, null
 * when the script has none; `deployedAs` is the sandbox name while a deployment of that version is
 * live (`erp-s-<version id hex>`).
 */
export interface ScriptRunTarget {
  scriptId: string;
  key: string;
  name: string;
  versionId: string | null;
  number: number | null;
  deployedAs: string | null;
  roleId: string | null;
  roleKey: string | null;
  roleHash: string | null;
  connections: ScriptConnection[] | null;
  limits: JsonObject | null;
  /** The script was stopped (`killed_at` set). */
  killed: boolean;
  /** The tenant's scripts are switched off (`script_tenant_policy.blocked`). */
  blocked: boolean;
}
/** A script of a tenant, as `scripts_of_tenant` lists it; version members of the active version. */
export interface TenantScript {
  key: string;
  name: string;
  purpose: string;
  roleKey: string | null;
  /** The hosts of the active version's connections; empty without an active version. */
  hosts: string[];
  number: number | null;
  approval: 'second_staff' | 'step_up' | null;
  activatedAt: Date | null;
  killed: boolean;
  blocked: boolean;
}
/** What `oauth_state_peek` and `oauth_state_take` answer: the verifier stays sealed. */
export interface OAuthState {
  tenantId: string;
  connectionId: string;
  codeVerifierBox: JsonObject;
}

/** The states of a type move (docs/design/part-33.md 2.7). */
export const RECORD_TYPE_MOVE_STATES = [
  'requested',
  'flagged',
  'planned',
  'created',
  'copying',
  'ready',
  'switching',
  'moved',
  'failed',
  'cancelled',
  'reverting',
  'reverted',
] as const;
export type RecordTypeMoveState = (typeof RECORD_TYPE_MOVE_STATES)[number];

/** Why a move stopped or waits: a code and ids only, never text of the tenant. */
export interface RecordTypeMoveError {
  code: string;
  recordId?: string;
  fieldId?: string;
}

/**
 * One type as a tenant's job reports it. The report is the whole mirror of the type: an absent
 * optional member is stored as null (`ddlPending` false, `copied` and `total` 0).
 */
export interface RecordTypeMoveReport {
  typeId: string;
  state: RecordTypeMoveState;
  /** The type's short key, for staff; never a label. */
  typeKey?: string | null;
  ddlPending?: boolean;
  liveCount?: number | null;
  countedAt?: Date | null;
  copied?: number;
  total?: number;
  lastError?: RecordTypeMoveError | null;
  windowMs?: number | null;
  movedAt?: Date | null;
  cleanedAt?: Date | null;
}

/** The staff requests on one type of the tenant (`platform.record_type_moves`). */
export interface RecordTypeMoveRequests {
  typeId: string;
  requestedAt: Date | null;
  confirmedAt: Date | null;
  cancelRequestedAt: Date | null;
  retryRequestedAt: Date | null;
}

/** What `record_type_moves_for` answers. */
export interface RecordTypeMovesFor {
  settings: {
    autoSwitch: boolean;
    /** The quiet hours, in UTC (0 to 23). */
    quietFrom: number;
    quietTo: number;
    maxTablesPerDatabase: number;
  };
  /** Rows of the tenants on the same database in a state that can hold a generated table. */
  tablesInDatabase: number;
  items: RecordTypeMoveRequests[];
}

/** One setting of a preset (`platform.module_setting_presets`), as `module_setting_presets_of` answers it. */
export interface ModuleSettingPresetRow {
  module: string;
  key: string;
  value: Json;
}

/** What `knowledge_playbook_published` answers: the published version and its document. */
export interface KnowledgePlaybookPublished {
  version: number;
  document: Json;
}

/** A version of an automation without its content; `limitsRev` is 0 when none was stored. */
export interface AutomationVersionHead {
  number: number;
  origin: 'code' | 'improver' | 'staff';
  sha256: string;
  format: number;
  state: string;
  limitsRev: number;
}
/** What `automation_state` answers. */
export interface AutomationStateRow {
  rev: number;
  inUse: AutomationVersionHead;
  /** The version that comes back into use when `inUse` is returned; null: none. */
  previous: AutomationVersionHead | null;
  /** Some switch (all, the automation, the tenant, both) keeps the version in use. */
  freeze: boolean;
  /** Some switch, or the tick's own one for this tenant, asks for the text of the code. */
  base: boolean;
  /** The hash of every version that was returned, refused or set aside, whoever wrote it. */
  returnedBases: string[];
  /** The clock of the database, ISO UTC with milliseconds. */
  now: string;
}
/** `n` units that have a value, their sum, sum of squares, and how many are not zero. */
export interface AutomationFigureTotal {
  n: number;
  sum: number;
  squares: number;
  nonZero: number;
}
/** What `automation_totals_put` stores: counts and figures only, never a text of the tenant. */
export interface AutomationTotals {
  units: number;
  counted: number;
  runs: number;
  /** Different units, not runs: with at least one failure, one touch, one act over a `most` limit. */
  failures: number;
  touches: number;
  mosts: number;
  /** Units per reason of a quiet ending; at most two reasons. */
  quiet: Record<string, number>;
  /** When the next figure of a unit of this row is finished; null: none is open. */
  dueAt: string | null;
  /** Units that can be graded in pairs, at most 5. */
  pairs: number;
  /** At most four figures, by name: over the counted units and over all. */
  figures: Record<string, { counted: AutomationFigureTotal; all: AutomationFigureTotal }>;
}

/** What `schedule_route_find` answers: the tenant and connection of a route key, nothing else. */
export interface ScheduleRouteTarget {
  tenantId: string;
  connectionId: string;
}

/** A stored policy (`platform.experiment_kinds`), as `experiment_policy` answers it. */
export interface ExperimentPolicyRow {
  /** The kind, or `family:<family>`: a family's row holds a mode only. */
  kind: string;
  /** Null: none stored, the family or the default decides. */
  mode: 'staff_first' | 'ai_applies' | null;
  /** Code of a limit to its value. */
  limits: JsonObject;
  limitsRev: number;
  /** Whether staff confirmed the limits. */
  confirmed: boolean;
  /** 0: nobody saved anything yet. */
  rev: number;
}
/** The refusals of one limit for one version of a test, as `experiment_touch_counts` answers them. */
export interface ExperimentTouchCount {
  version: string;
  code: string;
  refused: number;
}

/** What a reported touch did, as `experiment_touch` answers it. */
export type ExperimentTouchEffect = 'counted' | 'dropped' | 'return_wanted';

export type PaymentAccountProvider = 'stripe';
/** What the tenant's payment account may do; `closed` is disconnected. */
export type PaymentAccountState = 'open' | 'ready' | 'limited' | 'closed';
/** What `payment_account_find` answers: whose account it is, and its state. */
export interface PaymentAccountOwner {
  tenantId: string;
  state: PaymentAccountState;
  /** When the state was last stored; of a `closed` account: when it was closed. */
  updatedAt: Date;
}
/** The payment account of a tenant (`platform.payment_accounts`), as `payment_account_put` answers it. */
export interface PaymentAccountRow {
  provider: PaymentAccountProvider;
  accountId: string;
  state: PaymentAccountState;
  /** When the stored state was asked for, by the platform database's clock. */
  checkedAt: Date;
  updatedAt: Date;
}
/** What `payment_account_get` answers. */
export interface PaymentAccount extends PaymentAccountRow {
  /** How many accounts the tenant ever had, this one included. */
  accounts: number;
  /** The platform database's time of this look, in whole milliseconds. */
  askedAt: Date;
}

/** What a registry database holds: tenants of many (`shared`), one, or a restored copy. */
export type DatabaseKind = 'shared' | 'dedicated' | 'restore';
/** Where a registry database runs; `local` is the stand-in. */
export type DatabaseHost = 'neon' | 'postgres' | 'local';
/** The life of a registry database (`draining`: serves its tenants, takes no new one). */
export type DatabaseState = 'preparing' | 'active' | 'draining' | 'disabled' | 'retired';
/** A row of `platform.databases` as `databases_list` answers it: nothing of its credentials. */
export interface DatabaseEntry {
  id: string;
  kind: DatabaseKind;
  host: DatabaseHost;
  region: string;
  state: DatabaseState;
  acceptsNew: boolean;
  touchedAt: Date | null;
}

/** What `inbox_route_find` answers: the tenant and channel of an account id, nothing else. */
export interface InboxRouteTarget {
  tenantId: string;
  channelId: string;
}
/** A route of one tenant (`platform.inbox_routes`), as `inbox_routes_of` answers it. */
export interface InboxRoute {
  kind: string;
  externalId: string;
  channelId: string;
  createdAt: Date;
}

/** A sending domain of a tenant (`platform.email_domains`). */
export interface EmailDomain {
  domain: string;
  tenantId: string;
  status: 'pending' | 'verified' | 'failed';
  /** The email provider that registered it (`resend`, say). */
  provider: string;
  /** The provider's id of the domain. */
  providerId: string | null;
  /** The DNS records the provider asks for, as it gave them. */
  records: Json[];
  dmarc: 'missing' | 'none' | 'quarantine' | 'reject' | 'invalid' | null;
  createdAt: Date;
  verifiedAt: Date | null;
  checkedAt: Date | null;
  nextCheckAt: Date;
  failedSince: Date | null;
}
/** What `email_domain_set` may change; an absent member stays as it is. */
export type EmailDomainPatch = Partial<
  Pick<
    EmailDomain,
    | 'status'
    | 'providerId'
    | 'records'
    | 'dmarc'
    | 'verifiedAt'
    | 'checkedAt'
    | 'nextCheckAt'
    | 'failedSince'
  >
>;
/** A row of `platform.email_sends`, as `email_send_find` answers it. */
export interface EmailSend {
  tenantId: string;
  messageId: string;
}
export type EmailPauseReason = 'bounce_rate' | 'complaint_rate' | 'staff';
/** The row of `email_tenant_info`. */
export interface EmailTenantInfo {
  name: string;
  subdomain: string;
  pausedAt: Date | null;
  pausedReason: EmailPauseReason | null;
  /** When staff last resumed the tenant's external mail; null when never. */
  resumedAt: Date | null;
}

/** What a row of `revenue_put` stands for; the last four take money back or return it. */
export type RevenueSource = 'invoice' | 'refund' | 'refund_failed' | 'dispute' | 'dispute_won';

/** One paid invoice line, or the part of a refund or dispute that falls on it (`revenue_put`). */
export interface RevenueRowInput {
  source: RevenueSource;
  /** The id of the Stripe invoice (then the same as `invoice`), refund or dispute. */
  sourceId: string;
  /** The id of the invoice line. */
  line: string;
  /** The Stripe invoice the row belongs to. */
  invoice: string;
  /** The Stripe subscription of that invoice. */
  subscription: string;
  /** Signed, in minor units, without tax; a whole number other than 0. */
  amountMinor: number;
  /** Three capital letters. */
  currency: string;
  /** ISO times with their zone, as `periodFrom` and `periodTo`. */
  paidAt: string;
  periodFrom: string;
  periodTo: string;
}

/** One stored row of `platform.revenue_entries` (`revenue_of`); times are ISO in UTC. */
export interface RevenueEntry {
  source: RevenueSource;
  /** Null once the company is deleted. */
  tenantId: string | null;
  userId: string | null;
  /** When the company's oldest signup was made. */
  signedUpAt: string | null;
  amountMinor: number;
  currency: string;
  paidAt: string;
  periodFrom: string;
  periodTo: string;
}

/** A workspace a person made (`revenue_workspaces_of`); the time is ISO in UTC. */
export interface RevenueWorkspace {
  userId: string;
  signedUpAt: string;
}

/** One reference rate to store: 1 base currency = `rate` `currency` on `day`. */
export interface FxRateItem {
  /** `YYYY-MM-DD`. */
  day: string;
  /** ISO 4217 code, three capital letters. */
  currency: string;
  /** A decimal string (`1.0876`); never a JavaScript number. */
  rate: string;
}

/** One stored reference rate. */
export interface FxRateRow {
  /** `YYYY-MM-DD`. */
  day: string;
  base: string;
  currency: string;
  /** A decimal string without trailing zeros (`1.0876`, `150`). */
  rate: string;
}

/** A custom domain of a tenant (`platform.tenant_domains`, kind `custom`). */
export interface CustomDomain {
  hostname: string;
  status: 'pending' | 'active';
  verifiedAt: Date | null;
}

/** A custom domain as the rules of `domainAction` read it (`platform_api.domain_due`). */
export interface DueDomain {
  hostname: string;
  status: 'pending' | 'active';
  requestedAt: Date;
  checkedAt: Date | null;
  failingSince: Date | null;
}

/** A custom domain with its clocks (`platform_api.domain_list`). */
export interface ListedDomain extends DueDomain {
  verifiedAt: Date | null;
}

/** A name of a tenant's website (`platform.site_domains`, migration 4500). */
export interface SiteDomain extends ListedDomain {
  siteId: string;
  /** `subdomain`: the site's free address; `custom`: a domain of the tenant's own. */
  kind: 'subdomain' | 'custom';
}

/** What an active website name leads to (`platform_api.site_host`). */
export interface SiteHostRow {
  tenantId: string;
  siteId: string;
  /** `closed` for a closed tenant, whose names are still answered. */
  tenantStatus: 'active' | 'closed';
  /** The kind of the name asked. */
  kind: SiteDomain['kind'];
  /** The site's active `custom` name verified first, else the name asked. */
  mainHostname: string;
  /** The site's active `subdomain` name, or null. */
  freeHostname: string | null;
}

/** What staff are shown of a website in their list. */
export interface SiteStateCopy {
  status: 'new' | 'live' | 'paused' | 'stopped';
  /** Why staff stopped it; set exactly when `status` is `stopped`. */
  stoppedCode: string | null;
  /** A version of the site waits for staff. */
  flagged: boolean;
  /** The time of the yes that is live. */
  liveAt: Date | null;
}

/** One reading of a site in its tenant's database (`platform_api.site_state_put`). */
export interface SiteStateReading extends SiteStateCopy {
  /**
   * `statement_timestamp()` of the tenant's database, asked by a statement of its own before the
   * rows were read, as text with microseconds: a `Date` would cut them off, and two readings of one
   * millisecond could no longer be told apart.
   */
  readAt: string;
}

/** A row of `platform.site_states` (migration 4566): a copy for the list, never asked by a page. */
export interface SiteStateRow extends SiteStateCopy {
  siteId: string;
  /** When the copy last became another one. */
  changedAt: Date;
  /** The reading it comes from, cut to milliseconds. */
  readAt: Date;
  /** The day (`YYYY-MM-DD`) of the last nightly look; null: none yet. */
  lookedOn: string | null;
  /** The last version that look saw; null: it is done with the site. */
  lookAfter: string | null;
  /** How many looks of that day failed. */
  lookFailed: number;
}

/** What is counted of a website by the hour; the values of `platform.site_measures.kind`. */
export type SiteMeasureKind = 'requests' | 'errors' | 'slow' | 'refused' | 'failed_entries';

/** One count of `platform_api.site_measures_add` (migration 4568). */
export interface SiteMeasure {
  tenantId: string;
  siteId: string;
  /** The start of a UTC hour as `Date.toISOString` writes it. */
  hour: string;
  kind: SiteMeasureKind;
  /** 1 to 999,999,999. */
  count: number;
}

/** Why a visitor reports a website; the values of `platform.site_reports.reason`. */
export type SiteReportReason =
  | 'false_identity'
  | 'asks_for_secrets'
  | 'fraud'
  | 'illegal'
  | 'harmful'
  | 'copied'
  | 'other';

/** What a visitor reports of a website (`platform_api.site_report_put`, migration 4565). */
export interface SiteReportInput {
  id: string;
  /** `command` of the door's ticket. */
  commandId: string;
  versionId: string;
  /** Made from a private link to the version. */
  private: boolean;
  /** The key of the page, never an address. */
  page: string;
  reason: SiteReportReason;
  /** 1 to 2,000 characters. */
  text: string;
  email: string | null;
  suspect: boolean;
  /** The address of the sender reported this site for the first time that day. */
  newSender: boolean;
}

export type PlatformErrorCode =
  | 'INVALID_SUBDOMAIN'
  | 'RESERVED_SUBDOMAIN'
  | 'SUBDOMAIN_TAKEN'
  | 'UNKNOWN_PLAN'
  | 'INVALID_SEATS'
  | 'SIGNUP_NOT_FOUND'
  | 'SIGNUP_NOT_PAID'
  | 'INVALID_HOSTNAME'
  | 'TENANT_NOT_FOUND'
  | 'INVALID_BRANDING'
  | 'INVALID_BATCH'
  | 'UNKNOWN_EVENT'
  | 'INVALID_LIMIT'
  | 'INVALID_LEASE'
  | 'RESERVED_HOSTNAME'
  | 'HOSTNAME_TAKEN'
  | 'NOT_THE_OWNER'
  | 'MORE_THAN_ONE_OWNER'
  | 'SITE_NOT_FOUND'
  | 'TOO_MANY_DOMAINS'
  | 'INVALID_DOMAIN'
  | 'DOMAIN_TAKEN'
  | 'DOMAIN_NOT_FOUND'
  | 'UNKNOWN_PROVIDER'
  | 'ROUTE_TAKEN'
  | 'ACCOUNT_TAKEN'
  | 'SIGNUP_NOT_STARTED'
  | 'SIGNUP_PROVISIONED'
  | 'REGION_CLOSED'
  | 'OFFER_NOT_VALID'
  | 'OFFER_HOLDS_LIMIT'
  /** `tenant_take_offer` and why it wrote nothing. */
  | 'HAS_SUBSCRIPTION'
  | 'NOT_OPEN'
  | 'NO_OFFER'
  | 'OFFER_CHANGED'
  | 'OFFER_NEEDS_CARD'
  | 'ALREADY_USED'
  | 'NOT_ENDED'
  | 'HAS_DEBT'
  | 'DELETION_STARTED'
  | 'SIGNIN_POLICY_INVALID'
  | 'OAUTH_STATE_LIMIT'
  | 'INVALID_METER'
  | 'NO_DATABASE'
  | 'DATABASE_IN_USE'
  | 'DATABASE_NOT_ACTIVE'
  | 'USER_REQUIRED'
  | 'INVALID_DRAW'
  | 'INVALID_UNIT'
  | 'TEST_TAKEN'
  | 'INVALID_TOUCH'
  | 'INVALID_HOUR'
  | 'INVALID_COUNT'
  | 'INVALID_RANGE'
  | 'ADS_PACE_INPUT'
  | 'ADS_MANAGER_INPUT'
  | 'TOO_MANY_OFFERS'
  | 'INVALID_OFFER'
  /** The workspace's row or the shelf of import profiles is held: nothing changed, try again. */
  | 'SHELF_BUSY'
  | 'INVALID_CONFIG_REPORT'
  | 'INVALID_TOTALS'
  | 'PRICE_NOT_FOUND'
  | 'INVALID_PRICE_REASON';

// ---------- write path (tenancy.md §5) ----------

export interface Actor {
  userId: string | null;
  staffId: string | null;
  requestId: string;
}
export interface OutboxEvent {
  topic: string;
  payload: Json;
  /** When the event is due; now when absent. Also the `run_at` of its pointer (§5.2). */
  availableAt?: Date;
  /**
   * A row of the change feed for a subject (tenancy §5.1): `subject` matches
   * `^[a-z][a-z0-9_.]{0,39}$`; with `userId` (a UUID) the row is for that user only, else for
   * every member. Written by `commitChange` only; anything else makes the change fail with
   * `InvalidChangeError`.
   */
  feed?: { subject: string; userId?: string };
}
/** A pointer in `jobs.due` for an existing outbox row of the transaction's tenant (§5.1). */
export interface DuePointer {
  outboxId: string;
  topic: string;
  /** Now when absent. */
  runAt?: Date;
}
export interface Change<T> {
  actor: Actor;
  /** For example 'record.update', 'config.publish'. */
  action: string;
  object: { kind: string; id: string };
  /** Throws ForbiddenError. */
  authorize(tx: TenantWriteTx): Promise<void>;
  /** Throws ValidationError. */
  validate(tx: TenantWriteTx): Promise<void>;
  apply(tx: TenantWriteTx): Promise<T>;
  /** Stored in `audit_log.detail`. */
  audit(result: T): Json;
  /** At least one. */
  events(result: T): OutboxEvent[];
}
export type PreCommitCheck = (change: Change<unknown>, tx: TenantWriteTx) => Promise<void>;

/** A row of `tenant.audit_log`, in column order. */
export interface AuditRow {
  tenant_id: string;
  id: string;
  at: Date;
  actor_user_id: string | null;
  actor_staff_id: string | null;
  action: string;
  object_kind: string;
  object_id: string;
  detail: Json;
  request_id: string;
}
/** A row of `tenant.outbox`, in column order. */
export interface OutboxRow {
  tenant_id: string;
  id: string;
  topic: string;
  payload: Json;
  created_at: Date;
  available_at: Date;
  attempts: number;
  processed_at: Date | null;
}

export interface OutboxDelivery {
  /** The outbox row id: the handler's idempotency key. */
  id: string;
  tenantId: string;
  topic: string;
  payload: Json;
  attempts: number;
}
export type OutboxHandler = (event: OutboxDelivery) => Promise<void>;
export interface ProcessOutboxOptions {
  /** Keyed by topic; a key ending in `.*` takes every topic with that prefix. */
  handlers: Record<string, OutboxHandler>;
  /** Rows claimed per tenant and call; default 50. */
  batchSize?: number;
  /** Only this tenant; otherwise every active tenant from `sweep_tenants`. */
  tenantId?: string;
}
export interface ProcessOutboxResult {
  processed: number;
  failed: number;
}

// ---------- online steps (tenancy.md §8) ----------

export interface OnlineStepContext {
  /** What the step saved last, or null on its first run. */
  state: Json | null;
  saveState(state: Json): Promise<void>;
  /** The platform functions as the migrator role (for example the template versions of a tenant's configuration). */
  platform: PlatformApi;
  /**
   * The database settings of the run's target. A step file is loaded through `tsImport`, which
   * gives it its own copy of `packages/db`; a step that writes through `commitChange` opens its
   * tenant handle in that copy with `tenantDbFor(tenantId, 'migrator', ctx.env)`.
   */
  env: Record<string, string | undefined>;
  /**
   * Runs `fn` once per active tenant, in id order, resuming after the last finished one; with
   * `{ all: true }` once per tenant of `platform.tenants` whatever its status.
   */
  forEachTenant(
    fn: (db: TenantDb, tenantId: string) => Promise<void>,
    options?: ForEachTenantOptions,
  ): Promise<void>;
}
export interface ForEachTenantOptions {
  /** Every tenant of `platform.tenants`, closed ones too, instead of the active ones (T02BS07). */
  all?: boolean;
}
export interface OnlineStep {
  id: string;
  run(ctx: OnlineStepContext): Promise<void>;
}

// ---------- errors ----------

export class ForbiddenError extends Error {
  readonly code = 'FORBIDDEN';
  constructor(message = 'forbidden') {
    super(message);
    this.name = 'ForbiddenError';
  }
}
export interface ValidationIssue {
  path: string;
  code: string;
  message?: string;
  /** The rule of a record type that refused the save (`rule_failed`, `rule_error`; design
   * part-07 2.24): the client shows the configuration's message of that rule. */
  ruleId?: string;
  /** `field_opened` (the `message` of `exceeds_own_rights`): the field that the role opens. */
  fieldId?: string;
  /** `inbox_leads_strangers`, `inbox_leads_changed`: who is on the two leads now, as a hash. */
  peopleKey?: string;
}
export class ValidationError extends Error {
  readonly code = 'VALIDATION';
  readonly issues: ValidationIssue[];
  constructor(issues: ValidationIssue[] = [], message = 'validation failed') {
    super(message);
    this.name = 'ValidationError';
    this.issues = issues;
  }
}
/** A `Change` that breaks its own contract, for example one that returns no event. */
export class InvalidChangeError extends Error {
  readonly code = 'INVALID_CHANGE';
  constructor(message = 'invalid change') {
    super(message);
    this.name = 'InvalidChangeError';
  }
}
/**
 * A tenant transaction ran past its limit (§4.1; 5 s in an API process, 30 s in a worker): its
 * running statement was cancelled, its later statements are refused and it was rolled back.
 */
export class TransactionTimeoutError extends Error {
  readonly code = 'TRANSACTION_TIMEOUT';
  constructor(readonly limitMs: number) {
    super(`the tenant transaction ran past its limit of ${limitMs} ms and was rolled back`);
    this.name = 'TransactionTimeoutError';
  }
}
export class TenantNotFoundError extends Error {
  readonly code = 'TENANT_NOT_FOUND';
  constructor(readonly tenantId: string) {
    super(`tenant ${tenantId} not found`);
    this.name = 'TenantNotFoundError';
  }
}
/** What `billing_event_begin` answers. */
export type BillingEventClaim = 'run' | 'busy' | 'done';

export class PlatformApiError extends Error {
  constructor(readonly code: PlatformErrorCode) {
    super(code);
    this.name = 'PlatformApiError';
  }
}
/**
 * The platform database did not answer within the limit the caller gave: the query was cancelled
 * and its connection goes back to the pool. Whether the query took effect is unknown.
 */
export class PlatformTimeout extends Error {
  readonly code = 'PLATFORM_TIMEOUT';
  /**
   * `released`: fulfilled (never rejected) once the cancelled call holds no connection any more,
   * for a caller that bounds how many connections it takes.
   */
  constructor(
    readonly limitMs: number,
    readonly released: Promise<void> = Promise.resolve(),
  ) {
    super(`the database did not answer within ${limitMs} ms`);
    this.name = 'PlatformTimeout';
  }
}
/**
 * Why `assertSafeDbRole` refuses a role (tenancy.md §4.3). `wrong-role`, asked of a connection only:
 * one of kind `ops` that is not `erp_ops`, or one of another kind that is. `tenant-privilege`, asked of
 * kind `admin` only: the database is in state B and `erp_admin` still holds a right there. `replica-mode`:
 * the role's sessions start without the guard triggers, or (`ops`) the role may switch them off.
 * `createrole`, `createdb`, `replication`, `member-of-role`, `has-member`, `owns-table`, `owns-object`,
 * `table-privilege`, `system-function`, `parameter-privilege`, `has-setting` and `may-create` are
 * asked of `erp_ops` only.
 */
export type UnsafeDbRoleReason =
  | 'superuser'
  | 'bypassrls'
  | 'wrong-role'
  | 'createrole'
  | 'createdb'
  | 'replication'
  | 'member-of-role'
  | 'has-member'
  | 'owns-tenant-table'
  | 'tenant-privilege'
  | 'owns-table'
  | 'owns-object'
  | 'platform-privilege'
  | 'replica-mode'
  | 'table-privilege'
  | 'system-function'
  | 'parameter-privilege'
  | 'has-setting'
  | 'may-create';
export class UnsafeDbRoleError extends Error {
  readonly code = 'UNSAFE_DB_ROLE';
  constructor(readonly reason: UnsafeDbRoleReason) {
    super(`unsafe database role: ${reason}`);
    this.name = 'UnsafeDbRoleError';
  }
}
/**
 * A sealed credential does not open (docs/design/part-30.md 2.2): one message for every cause
 * (wrong additional data, a changed byte, an unknown or removed key, a malformed text), and never
 * any part of the text, the sealed value or a key.
 */
export class SealError extends Error {
  readonly code = 'SEAL_FAILED';
  constructor() {
    super('the sealed value cannot be opened');
    this.name = 'SealError';
  }
}

/**
 * A tenant database id that neither the environment of the role names nor the registry holds a
 * credential of the role for (docs/design/part-30.md 2.2). The message names the id only: never a
 * URL, a password or a sealed value.
 */
export class UnknownDatabaseError extends Error {
  readonly code = 'UNKNOWN_DATABASE';
  constructor(readonly databaseId: string) {
    super(`no tenant database "${databaseId}" is configured`);
    this.name = 'UnknownDatabaseError';
  }
}

/**
 * The client role asked for a tenant database that another region's deployment serves
 * (docs/design/part-31.md 2.18): refused before a URL is looked up or a connection is opened. The
 * message names the id and its region only.
 */
export class WrongRegionError extends Error {
  readonly code = 'WRONG_REGION';
  constructor(
    readonly databaseId: string,
    /** The region of the database (`platform.databases.region`). */
    readonly databaseRegion: string,
  ) {
    super(
      `database "${databaseId}" of region "${databaseRegion}" is not served by this deployment`,
    );
    this.name = 'WrongRegionError';
  }
}

/**
 * `pnpm db:migrate` found a database that is not the one the run names (docs/design/part-30.md
 * 2.5): two database ids name one URL, or the own id a database holds (`hosting.settings`) is not
 * the id the run gives it. The message names host and database name only: never the user, the
 * password or the whole URL.
 */
export class DatabaseIdentityError extends Error {
  readonly code = 'DATABASE_IDENTITY';
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseIdentityError';
  }
}

/**
 * The database a tenant transaction was routed to refuses the tenant: it left for `movedTo`
 * (`hosting.tenants` state `moved`; docs/design/part-30.md 2.4). Raised before the caller's
 * function ran; `getTenantDb` looks the tenant up once more and runs the transaction there when
 * the platform's route changed. Names ids only.
 */
export class TenantMovedError extends Error {
  readonly code = 'TENANT_MOVED';
  constructor(
    readonly tenantId: string,
    /** The database that refused the tenant. */
    readonly databaseId: string,
    /** The id of the database the tenant moved to. */
    readonly movedTo: string,
  ) {
    super(`tenant ${tenantId} moved from database "${databaseId}" to "${movedTo}"`);
    this.name = 'TenantMovedError';
  }
}
/** A write of a tenant whose database is read-only for a move (state `read_only`); never retried. */
export class TenantMovingError extends Error {
  readonly code = 'TENANT_MOVING';
  constructor(
    readonly tenantId: string,
    readonly databaseId: string,
  ) {
    super(`tenant ${tenantId} is being moved: database "${databaseId}" refuses its writes`);
    this.name = 'TenantMovingError';
  }
}
/**
 * The database does not serve the tenant (state `incoming` or `restored`); raised before the
 * caller's function ran and retried once, like `TenantMovedError`.
 */
export class TenantNotHostedError extends Error {
  readonly code = 'TENANT_NOT_HOSTED';
  constructor(
    readonly tenantId: string,
    readonly databaseId: string,
  ) {
    super(`database "${databaseId}" does not serve tenant ${tenantId}`);
    this.name = 'TenantNotHostedError';
  }
}
/**
 * The database a transaction was routed to by id `routedId` holds another own id, `ownId`
 * (`hosting.settings`): a wrong URL in the registry or the environment. Raised before any row of
 * the tenant is read; never retried. Names the two ids only.
 */
export class DatabaseMismatchError extends Error {
  readonly code = 'DATABASE_MISMATCH';
  constructor(
    readonly routedId: string,
    readonly ownId: string,
  ) {
    super(`the database routed as "${routedId}" is database "${ownId}"`);
    this.name = 'DatabaseMismatchError';
  }
}

// ---------- test helpers of @erp/db/testing (tenancy.md §9) ----------

/** `platform`, the default tenant database (`tenant`), or a further one (`tenant:<id>`). */
export type DbTarget = 'platform' | 'tenant' | `tenant:${string}`;
export interface TenantDatabase {
  /** `platform.databases.id`, `main` for the default. */
  id: string;
  target: DbTarget;
  /** What `current_database()` answers there. */
  name: string;
}
export interface TestTenantOptions {
  /** A `TenantDatabase.id`; default `main`. */
  database?: string;
  subdomain?: string;
  planKey?: string;
  status?: TenantStatus;
}
export interface TestTenant {
  tenantId: string;
  subdomain: string;
  /** `<subdomain>.<TENANT_DOMAIN or APP_DOMAIN>`, registered as an active `tenant_domains` row. */
  host: string;
  databaseId: string;
  target: DbTarget;
}
