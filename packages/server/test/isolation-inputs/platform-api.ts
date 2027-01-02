// Isolation inputs of the functions of schema `platform_api` that `erp_client` may execute
// (tenancy.md §3). Each argument that carries an id is swapped for ids of tenant B, among them
// its member, invitation and subscription ids, which name no tenant, signup or host anywhere.
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import type { IdKind, PlatformArg, PlatformInputs } from './types.ts';

/** Ids of tenant B that are not ids of the argument's kind: they must reach nothing. */
const FOREIGN: IdKind[] = ['memberRowId', 'invitationId', 'subscriptionId'];

const HOUR = 3_600_000;
const later = (ms: number): string => new Date(Date.now() + ms).toISOString();
/** The start of the current UTC hour. */
const wholeHour = (): string => new Date(Math.floor(Date.now() / HOUR) * HOUR).toISOString();
const k1Email = (): string => `k1.${newId().slice(-12)}@example.test`;
/** The first day of the running UTC month, as the meter's rows are keyed. */
const thisMonth = (): string => `${new Date().toISOString().slice(0, 7)}-01`;
/** The SHA-256 (hex) of a text, as OAuth states are stored. */
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * The functions that take no id at all and answer data of no tenant: an entry for one of them
 * swaps nothing, so the generic check of `platform-api.test.ts` skips exactly these names and
 * that file gives each its own case. Name -> why it reaches no tenant.
 */
export const ACROSS_TENANTS: Record<string, string> = {
  plans_public: 'the active public plans with their features and limits: plan data, no tenant',
  billing_advance:
    'the stored billing state of every tenant brought in line with the computed one (migration 0644): takes no id, answers tenant ids and two state names',
  billing_notices_claim:
    'the due billing notices of every tenant claimed once (migration 0644): takes no id, answers tenant id, notice key and kind',
  billing_notices_claim_region:
    'the due billing notices of every tenant a region serves claimed once (migration 3110): takes a region and no tenant id, answers tenant id, notice key and kind',
  billing_ends_to_check:
    'the subscriptions of every tenant a region serves whose end or renewal is late (migration 5991): takes a region and no tenant id, answers tenant id, Stripe id, planned day and one flag',
  billing_end_wishes_take:
    'the ends wished for older subscriptions of every tenant a region serves that are due (migration 5994): takes a region and no tenant id, answers tenant id, Stripe id, last paid day, what is to be done and a time',
  tenant_prices_due:
    'the prices staff gave companies a region serves that something is to be done about (migration 4246): takes a region and no tenant id, answers tenant id, the id of the row, what is to be done and a Stripe id',
  hostnames_leaving:
    'the names of its own of every workspace a region serves whose deletion waits for them (migrations 2091 and 4503), for the scheduled job alone: takes a region and no tenant id, answers tenant id, name and state',
  hostnames_connected:
    'the connected names of its own of every workspace a region serves, closed ones included (migration 6001), for the scheduled job alone: takes a region, a place to go on from and no tenant id, answers tenant id and name',
  intake_profiles_by_signature:
    'the published import profiles that share a signature (migration 4030): takes no id, answers what staff published, which names no tenant and says not how many offered it',
  meter_due:
    'the AI use beyond the allowance that is due, per tenant and month (migration 0670): its id only says where a page starts, answers amounts, plan key, customer and subscription id, writes nothing',
  plan_prices_in_use:
    'the prices of a plan that are in use (migration 4220): takes a plan key and a mode, answers price lines, which name no company and no person',
  plan_price_get:
    'one price line (migration 4220): takes the id of a line, which names no company and no person',
  plan_price_by_stripe: 'the same line by the id of its Stripe price (migration 4220)',
  offer_price:
    'the price line a version of an offer names (migration 4240): takes the id of a version, which names no company, and answers a line as plan_price_get does',
  billing_price_differs:
    'the alert that a price at Stripe is not what its line says (migration 4220): takes the id of a line and one of three reasons, writes the plan key and the reason, answers nothing',
};

/** The tenant and the row of a price staff gave it, the subscription it is meant for, and what is paid on it. */
const GRANT: PlatformArg[] = [
  { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
  { type: 'uuid', value: () => newId() },
];
const GRANT_SUBSCRIPTION: PlatformArg = {
  type: 'text',
  value: (t) => t.subscriptionId,
  id: 'subscriptionId',
  swap: ['subscriptionId'],
};
const GRANT_PAID: PlatformArg[] = [
  { type: 'bigint', value: () => 900 },
  { type: 'text', value: () => 'EUR' },
  { type: 'text', value: () => 'month' },
  { type: 'text', value: () => 'exclusive' },
];

/** A running test of the platform, data of no tenant, which `world.ts` plants for the calls below. */
export const PLATFORM_TEST = newId();

export const functions: PlatformInputs = {
  resolve_host: {
    args: [{ type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] }],
    // A hostname is public: it resolves to its tenant for anyone (the sign-in page needs it).
    trusted: ['host'],
  },
  tenant_runtime: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // The read-only stage (migration 0103): B's own id answers B's stage and its two dates, which is
  // all the function reveals (docs/design/part-01.md section 5); B's ids of another kind name no
  // tenant and are refused with TENANT_NOT_FOUND. It changes nothing.
  billing_stage: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // The billing state (migration 0641): B's own id answers B's state, stage, dates, policy and
  // trial rules, nothing more (docs/design/part-06.md 3.3), as `billing_stage` does; B's ids of
  // another kind name no tenant and are refused with TENANT_NOT_FOUND. It changes nothing.
  billing_state: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  template_version: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.sharedTypeId,
        id: 'sharedTypeId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'int', value: () => 1 },
    ],
  },
  latest_template: {
    args: [
      { type: 'text', value: (t) => t.subdomain, id: 'subdomain', swap: ['subdomain', ...FOREIGN] },
    ],
  },
  signup_create: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN },
      { type: 'text', value: () => `k1.${newId().slice(-12)}@example.test` },
      { type: 'uuid', value: (t) => t.ownerId },
      { type: 'text', value: () => 'K1 isolation' },
      { type: 'text', value: () => `k1p${newId().slice(-12)}` },
      { type: 'text', value: () => 'isolation' },
      { type: 'int', value: () => 1 },
    ],
  },
  signup_get: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
    ],
    // The client app checks the signup's user itself (`signup.status`); the function trusts it.
    trusted: ['signupId'],
  },
  signup_mark_paid: {
    args: [{ type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN }],
  },
  // The trial offer of a signup (migration 0642): plan, code and address name no tenant; the
  // address swapped for B's owner's (or B's ids of another kind) answers at most an offer's id,
  // days and card rule, no tenant, signup or user of B. It changes nothing.
  trial_offer_resolve: {
    args: [
      { type: 'text', value: () => 'isolation' },
      { type: 'text', value: () => null },
      {
        type: 'text',
        value: (t) => t.ownerEmail,
        id: 'ownerEmail',
        swap: ['ownerEmail', ...FOREIGN],
      },
    ],
  },
  // The plan an offer opens (migration 5986): plan, code and address name no tenant; B's owner's
  // address answers at most the key and the seat bounds of a plan staff offered to that address.
  plan_by_offer: {
    args: [
      { type: 'text', value: () => 'isolation' },
      { type: 'text', value: () => null },
      {
        type: 'text',
        value: (t) => t.ownerEmail,
        id: 'ownerEmail',
        swap: ['ownerEmail', ...FOREIGN],
      },
    ],
  },
  // What a visitor may see of an offer (migrations 4200 and 4201): by an offer's id, which names no
  // tenant; B's ids of any kind name no offer, so the answer is null.
  offer_get: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
    ],
  },
  // The locks before a provisioning (migration 4201): of B's signup or of none, held until the call
  // ends. It answers nothing and changes nothing. The hostname names no tenant.
  offer_family_lock: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
      { type: 'text', value: () => `k1l${newId().slice(-12)}.erp.test` },
    ],
  },
  // The record types of the offer in force (migration 4201): B's own id answers keys of record types
  // and no id, as `billing_state` answers the rules of B's trial; B's ids of another kind name no
  // tenant and are refused with TENANT_NOT_FOUND. It changes nothing.
  tenant_offer_kinds: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // Going on with the next offer (migration 4201): the tenant id is the one the server passes, as for
  // `tenant_set_plan`. B pays, so B's own id is refused (HAS_SUBSCRIPTION), B's ids of another kind
  // name no tenant (TENANT_NOT_FOUND); nothing changes. The id of a version names no tenant.
  tenant_take_offer: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: () => newId() },
    ],
  },
  // The offer a company could go on with, how it came to its present one and what that is called (migration 4203): the tenant
  // id is the one the server passes. B pays and never went on with an offer, so B's own id answers null,
  // and B's ids of another kind name no tenant. Both only read.
  tenant_next_offer: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // The same of a cancellation made now (migration 6191): the tenant id is the one the server passes; it only reads.
  tenant_offer_after_end: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // Asked by the webhook with the tenant of our row (migration 6190). It only reads, and answers false: nobody here is
  // on an offer after a plan.
  subscription_left_behind: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'sub_left_behind' },
    ],
  },
  tenant_offer_change: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  tenant_present_offer: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // The plan of a signup that stored such an offer (migration 5986): B's signup answers at most its
  // plan's key and seat bounds; the client app passes the signup of its own signed-in user.
  signup_plan_by_offer: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
    ],
  },
  // The offer stored on a started signup (migration 0642): B's own signup, or B's ids of another
  // kind, with an id that is no offer is refused (`OFFER_NOT_VALID`, `SIGNUP_NOT_FOUND`) and
  // changes nothing; the client app passes the signup it just created for its own user.
  signup_set_offer: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
      { type: 'uuid', value: () => newId() },
    ],
  },
  // The places of an offer (migration 4242): B's signup, or B's ids of another kind, with an id that is no
  // offer names no signup, and B's signup holds no place to give back (false); nothing changes. The client
  // app passes signups of its own signed-in user.
  signup_offer_mine: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
      { type: 'uuid', value: () => newId() },
    ],
  },
  // What one person and one address may hold (TOF3S03b, 4243): as `signup_set_offer`; whether a place was lost
  // is a yes or no of one signup, no for one that never held any.
  signup_take_place: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
      { type: 'uuid', value: () => newId() },
      { type: 'text', value: () => `k1ip${newId().slice(-12)}` },
    ],
  },
  signup_place_lost: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
    ],
  },
  // No page is made any more for a signup that holds a place; B's signup holds none (false).
  signup_offer_close: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
    ],
  },
  signup_offer_undo: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
    ],
  },
  signup_offer_release: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
    ],
  },
  // The region of a signup (migration 3110): B's own signup is provisioned and refused
  // (`SIGNUP_PROVISIONED`), B's ids of another kind name no signup (`SIGNUP_NOT_FOUND`); nothing
  // changes. The region id names no tenant.
  signup_set_region: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
      { type: 'text', value: () => 'eu' },
    ],
  },
  // The trial without card (migration 0643): B's signup id marks nothing (B's signup is
  // provisioned, so the answer is false and nothing changes); B's ids of another kind name no
  // signup. The network address hash names no tenant.
  signup_mark_trial: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
      { type: 'text', value: () => `k1ip${newId().slice(-12)}` },
    ],
  },
  provision_tenant: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN },
      { type: 'uuid', value: () => newId() },
      { type: 'uuid', value: (t) => t.ownerId },
      { type: 'text', value: () => `k1p${newId().slice(-12)}.erp.test` },
    ],
  },
  billing_set_past_due: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'timestamptz', value: () => null },
    ],
  },
  // The plan of a tenant follows its subscription (migration 0641): the tenant id is the one the
  // server passes (the webhook's or the billing user's own), as for `billing_set_past_due`; B's
  // ids of another kind name no tenant (TENANT_NOT_FOUND) and change nothing.
  tenant_set_plan: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'isolation' },
    ],
  },
  // Takes no id (ACROSS_TENANTS): its own case in platform-api.test.ts.
  plans_public: { args: [] },
  // The end of a workspace (migration 5990): B's own id answers B's days, as `billing_state` does; B's
  // ids of another kind name no tenant and are refused with TENANT_NOT_FOUND. It changes nothing.
  workspace_end: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // Keeps a workspace open longer, by the tenant id the server passes (trusted as that of
  // `billing_clock_save` is); an id of B that names no tenant answers null and writes nothing.
  billing_end_hold: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'timestamptz', value: () => '2026-01-01T00:00:00Z' },
    ],
  },
  // B's own id answers the key, the seat bounds and the feature keys of B's plan (migration 5988): the
  // key and more of it `tenant_runtime` answers too. B's ids of another kind name no tenant: no row.
  tenant_own_plan: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // Price lines (migration 4220) are data of no tenant (ACROSS_TENANTS): the four have their own cases
  // in platform-api.test.ts.
  plan_prices_in_use: {
    args: [
      { type: 'text', value: () => 'isolation' },
      { type: 'boolean', value: () => false },
    ],
  },
  plan_price_get: { args: [{ type: 'uuid', value: () => newId() }] },
  plan_price_by_stripe: { args: [{ type: 'text', value: () => 'price_k1_none' }] },
  offer_price: { args: [{ type: 'uuid', value: () => newId() }] },
  billing_price_differs: {
    args: [
      { type: 'uuid', value: () => newId() },
      { type: 'text', value: () => 'differs' },
    ],
  },
  // The price of a signup (migration 4220): with an id that is no line the answer is false and nothing
  // changes, whatever the signup; the client app passes the signup it just created for its own user.
  // With a line of B's plan: its own case in platform-api.test.ts.
  signup_set_price: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
      { type: 'uuid', value: () => newId() },
    ],
  },
  // The price of an offer on a signup (migration 4240): with an id that is no version the answer is false
  // and nothing changes, whatever the signup; the client app passes the signup it just created.
  signup_set_offer_price: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
      { type: 'uuid', value: () => newId() },
      { type: 'uuid', value: () => newId() },
    ],
  },
  // B's own id answers at most a price line, which names no company (migration 4220), also of a price staff
  // gave B, and never that they did (4245); B's ids of another kind name no tenant: no row.
  tenant_held_price: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'boolean', value: () => false },
    ],
  },
  // The copy for staff's lists (migration 4220), and what it means for a price staff gave that company
  // (4245, its own case in platform-api.test.ts): the tenant id is the one the webhook passes, as for
  // `billing_set_past_due`; B's ids of another kind name no tenant (TENANT_NOT_FOUND).
  tenant_price_note: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'uuid', value: () => null },
    ],
  },
  // The price the company was told of and does not pay yet on its subscription (migration 4249): B's own id
  // answers at most an amount, its tax and a day, never why or by whom; B's ids of another kind name no tenant:
  // no row.
  tenant_price_next: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'boolean', value: () => false },
    ],
  },
  // A price staff gave one company (migration 4246): each takes the tenant beside the id of the row, and a row of
  // another tenant is none; that, with a row of B's own, is a case in platform-api.test.ts. The first takes a
  // region and no tenant id (ACROSS_TENANTS): its own case there.
  tenant_prices_due: {
    args: [
      { type: 'text', value: () => 'eu' },
      { type: 'int', value: () => 0 },
    ],
  },
  tenant_price_get: { args: GRANT },
  tenant_price_telling: { args: [...GRANT, GRANT_SUBSCRIPTION, ...GRANT_PAID] },
  tenant_price_told: { args: [...GRANT, GRANT_SUBSCRIPTION] },
  tenant_price_back_told: { args: GRANT },
  tenant_price_may_change: {
    args: [
      ...GRANT,
      GRANT_SUBSCRIPTION,
      ...GRANT_PAID,
      { type: 'timestamptz', value: () => later(HOUR) },
    ],
  },
  tenant_price_applied: { args: [...GRANT, GRANT_SUBSCRIPTION] },
  tenant_price_missed: { args: [...GRANT, { type: 'text', value: () => 'nobody' }] },
  // By user id (migration 5989): a workspace of B, open or closed, is no row of A's owner; B's ids of
  // another kind name no user.
  closed_tenants_of: {
    args: [{ type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN }],
  },
  // Take no id (ACROSS_TENANTS, migration 0644): each has its own case in platform-api.test.ts,
  // run in a transaction that is rolled back (they act on every tenant of the shared database).
  billing_advance: { args: [{ type: 'int', value: () => 0 }] },
  billing_notices_claim: { args: [{ type: 'int', value: () => 0 }] },
  billing_notices_claim_region: {
    args: [
      { type: 'text', value: () => 'eu' },
      { type: 'int', value: () => 0 },
    ],
  },
  // A notice marked sent (migration 0644): the tenant id is the one the mail job passes with the
  // key it claimed, as for `billing_set_past_due`; B's ids of another kind name no notice and
  // change nothing.
  billing_notice_sent: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'k1:notice' },
    ],
  },
  // The notices of an end (migration 5991), with the tenant id and key of a claimed notice, as
  // `billing_notice_sent`: B's ids of another kind name no notice and no tenant; null, nothing written.
  billing_notice_day: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'ending:2026-01-01:held' },
    ],
  },
  billing_end_told: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'timestamptz', value: () => '2026-01-01T00:00:00Z' },
    ],
  },
  // Takes a region and no tenant id (ACROSS_TENANTS): its own case in platform-api.test.ts.
  billing_ends_to_check: {
    args: [
      { type: 'text', value: () => 'eu' },
      { type: 'int', value: () => 0 },
    ],
  },
  // Keyed by a Stripe subscription id: an id of B names no question to Stripe, and nothing is written.
  billing_end_answered: {
    args: [{ type: 'text', value: (t) => t.subscriptionId, id: 'subscriptionId', swap: FOREIGN }],
  },
  // The wished end of an older subscription (migration 5994). Noted only for the tenant's own subscription, so
  // neither B's tenant id with A's subscription nor A's with B's writes anything. The next two are keyed by the
  // Stripe id the caller got with the wish: B's subscription has no wish, and none is made. The last takes the
  // tenant id of the signed-in billing user, as `billing_end_hold`; nothing of B stands no more.
  billing_end_wish: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.tenantId,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId'],
      },
      { type: 'timestamptz', value: () => '2026-01-01T00:00:00Z' },
    ],
  },
  // Migration 5995, in the same way: the first two by the Stripe id of a wish, which B's subscription has not;
  // the third only for the tenant's own subscription, so a mixed pair writes nothing.
  billing_end_next: {
    args: [
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId', ...FOREIGN],
      },
    ],
  },
  billing_end_asking: {
    args: [
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId', ...FOREIGN],
      },
      { type: 'timestamptz', value: () => '2026-01-01T00:00:00Z' },
    ],
  },
  billing_end_at_once: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.tenantId,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId'],
      },
    ],
  },
  billing_end_pressed: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.tenantId,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  billing_end_wish_failed: {
    args: [
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId', ...FOREIGN],
      },
      { type: 'text', value: () => 'refused' },
      { type: 'text', value: () => null },
    ],
  },
  billing_end_wish_settled: {
    args: [
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId', ...FOREIGN],
      },
      { type: 'boolean', value: () => true },
    ],
  },
  billing_end_wishes_dropped: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // Takes a region and no tenant id (ACROSS_TENANTS): its own case in platform-api.test.ts.
  billing_end_wishes_take: {
    args: [
      { type: 'text', value: () => 'eu' },
      { type: 'int', value: () => 0 },
    ],
  },
  // The meter (migration 0670). `meter_open` takes no argument: the generic case and a rolled-back
  // one of its own in platform-api.test.ts. `meter_due` takes no tenant to act on
  // (ACROSS_TENANTS): its own case there. `meter_subscribed` trusts the tenant id, as
  // `auth_subscription_seats`, and answers yes or no. The other three take the tenant id the meter job read
  // from `meter_due`, as `billing_notice_sent`; B's ids of another kind name no row, and none is
  // created.
  meter_open: { args: [] },
  meter_due: {
    args: [
      { type: 'int', value: () => 0 },
      { type: 'uuid', value: () => null },
    ],
  },
  meter_subscribed: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  meter_item_noted: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'ai_tokens' },
      { type: 'date', value: thisMonth },
      { type: 'text', value: () => 'sub_k1:isolation' },
    ],
  },
  meter_claim: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'ai_tokens' },
      { type: 'date', value: thisMonth },
      { type: 'bigint', value: () => 1 },
      { type: 'text', value: () => 'cus_k1' },
    ],
  },
  meter_reported: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'ai_tokens' },
      { type: 'date', value: thisMonth },
      { type: 'bigint', value: () => 1 },
    ],
  },
  handoff_create: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
    ],
  },
  handoff_redeem: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // The staff member of a support hand-off (migration 0106): an id of another kind, A's or B's,
  // names no hand-off and answers nothing; it changes nothing.
  handoff_staff: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // Whether the staff member of a support hand-off may still sign in (migration 1204, T12GS01):
  // an id of another kind, A's or B's, names no hand-off and answers false; it changes nothing.
  handoff_staff_allowed: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  usage_add: {
    args: [
      {
        type: 'jsonb',
        value: (t) => [{ tenantId: t.tenantId, day: '2026-01-01', metric: 'k1.calls', value: 1 }],
        id: 'tenantId',
        swap: FOREIGN,
      },
    ],
  },
  // The tenant's measured usage (migration 0620): like usage_add it takes a tenant id and trusts
  // the caller; an id of another kind or of tenant B names no row of A.
  usage_now: {
    args: [{ type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN }],
  },
  // The hourly use of the API keys (T09AS01, migration 0901): like usage_add and usage_now each
  // function takes a tenant id and trusts the caller (tenancy.md §3); an id of another kind names
  // no tenant: the add is refused by the foreign key, the read answers no row and the prune deletes
  // none. The key id is free inside the tenant: with B's id as A's key id the add writes A's row only.
  api_key_usage_add: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'uuid', value: (t) => t.recordId, id: 'recordId', swap: ['recordId'] },
      { type: 'timestamptz', value: () => wholeHour() },
      { type: 'int', value: () => 1 },
      { type: 'int', value: () => 0 },
      { type: 'text', value: () => '192.0.2.1' },
    ],
  },
  api_key_usage_of: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'timestamptz', value: () => later(-24 * HOUR) },
      { type: 'timestamptz', value: () => later(HOUR) },
    ],
  },
  api_key_usage_prune: {
    args: [{ type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN }],
  },
  funnel_track: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN },
      { type: 'uuid', value: () => null },
      { type: 'text', value: () => 'signup_started' },
    ],
  },
  sweep_tenants: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'int', value: () => 5 },
    ],
    // It lists active tenant ids after the given one, for scheduled jobs, whatever that id is.
    trusted: FOREIGN,
  },
  sweep_region_tenants: {
    args: [
      { type: 'text', value: () => 'eu' },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'int', value: () => 5 },
    ],
    // As `sweep_tenants`: active tenant ids after the given one, whatever that id is.
    trusted: FOREIGN,
  },
  // The tenants of one database (migration 3022): as `sweep_tenants`, for one tenant database.
  database_tenants: {
    args: [
      { type: 'text', value: () => 'main' },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'int', value: () => 5 },
    ],
    trusted: FOREIGN,
  },
  // Whether a tenant still takes rows, one yes or no (migration 4534): B's id answers for B, an id of
  // B that names no tenant answers false.
  tenant_settles: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // The closed tenants of one database (migration 4534): as `database_tenants`.
  settling_tenants: {
    args: [
      { type: 'text', value: () => 'main' },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'int', value: () => 5 },
    ],
    trusted: FOREIGN,
  },
  job_cursor_get: {
    args: [
      {
        type: 'text',
        value: (t) => `k1:${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  job_cursor_set: {
    args: [
      { type: 'text', value: (t) => `k1:${t.tenantId}`, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'k1' },
    ],
  },
  billing_event_once: {
    args: [{ type: 'text', value: (t) => t.subscriptionId, id: 'subscriptionId', swap: FOREIGN }],
    // Event ids are Stripe's and global: the first call with any id answers true.
    trusted: FOREIGN,
  },
  // The same ids, taken for a run, finished and released (migration 0647): global too. The
  // token is the run's own, of no tenant.
  billing_event_begin: {
    args: [
      { type: 'text', value: (t) => t.subscriptionId, id: 'subscriptionId', swap: FOREIGN },
      { type: 'uuid', value: () => '00000000-0000-4000-8000-0000000b1e01' },
    ],
    trusted: FOREIGN,
  },
  billing_event_finish: {
    args: [
      { type: 'text', value: (t) => t.subscriptionId, id: 'subscriptionId', swap: FOREIGN },
      { type: 'uuid', value: () => '00000000-0000-4000-8000-0000000b1e01' },
    ],
    trusted: FOREIGN,
  },
  billing_event_release: {
    args: [
      { type: 'text', value: (t) => t.subscriptionId, id: 'subscriptionId', swap: FOREIGN },
      { type: 'uuid', value: () => '00000000-0000-4000-8000-0000000b1e01' },
    ],
    trusted: FOREIGN,
  },
  // The stored Checkout session (migration 5980): B's own id answers B's session id, hash and
  // version (no address, nothing that opens the session without the platform's Stripe key); B's
  // ids of another kind name no tenant and answer an empty row. It changes nothing.
  billing_checkout_session: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // The tenant id is the one the server passes, as for `billing_set_past_due`: an id of B that
  // names no tenant is refused by the foreign key and changes nothing.
  billing_checkout_store: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'int', value: () => 0 },
      { type: 'text', value: () => null },
      { type: 'text', value: () => null },
    ],
  },
  // An id of B that names no tenant has no current subscription: no trace is written.
  billing_duplicate_open: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'sub_k1_duplicate' },
      { type: 'text', value: () => null },
    ],
  },
  // Keyed by a Stripe subscription id: an id of B names no trace.
  billing_duplicate_settle: {
    args: [
      { type: 'text', value: (t) => t.subscriptionId, id: 'subscriptionId', swap: FOREIGN },
      { type: 'text', value: () => 'cancelled' },
    ],
  },
  // An id of B that names no tenant writes nothing (migration 5980).
  billing_unattached_open: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'sub_k1_unattached' },
      { type: 'text', value: () => null },
      { type: 'text', value: () => 'other_customer' },
    ],
  },
  // The stored Checkout session of a signup (migration 5981), as `billing_checkout_session`: the
  // client app checks the signup's user itself (`signup.status`), as for `signup_get`.
  signup_checkout_session: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
    ],
    trusted: ['signupId'],
  },
  // An id of B that names no signup is refused by the foreign key and changes nothing.
  signup_checkout_store: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN },
      { type: 'int', value: () => 0 },
      { type: 'text', value: () => null },
      { type: 'text', value: () => null },
    ],
  },
  // What is known of an event and its Stripe subscription (migration 5981): two hashes and yes or
  // no. The world's subscriptions have no Stripe id, so no id of B is one. It changes nothing.
  billing_event_state: {
    args: [
      { type: 'text', value: () => 'evt_k1_state' },
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId', ...FOREIGN],
      },
      { type: 'timestamptz', value: () => '2026-01-01T00:00:00Z' },
    ],
  },
  // Keyed by Stripe's ids, which are global: a row of `billing_events`, nothing of B.
  billing_event_done: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-done-${t.subscriptionId}`,
        id: 'subscriptionId',
        swap: FOREIGN,
      },
      { type: 'uuid', value: () => '00000000-0000-4000-8000-0000000b1e01' },
      { type: 'text', value: () => null },
      { type: 'timestamptz', value: () => null },
      { type: 'text', value: () => null },
    ],
  },
  // The order of the events of a subscription (migration 5983). The world's subscriptions have no
  // Stripe id, so of an id of B nothing is known: the first answers no and writes nothing; the second
  // is given a token of no state that was read, so it writes nothing either.
  billing_event_older: {
    args: [
      { type: 'text', value: () => 'evt_k1_older' },
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId', ...FOREIGN],
      },
      { type: 'timestamptz', value: () => '2026-01-01T00:00:00Z' },
    ],
  },
  billing_event_applied: {
    args: [
      { type: 'text', value: () => 'evt_k1_applied' },
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId', ...FOREIGN],
      },
      { type: 'timestamptz', value: () => '2026-01-01T00:00:00Z' },
      { type: 'text', value: () => 'no-token' },
      { type: 'text', value: () => null },
    ],
  },
  // A note about an event by Stripe's ids: a row of `billing_event_failures`, nothing of B.
  billing_event_failed: {
    args: [
      { type: 'text', value: () => 'evt_k1_failed' },
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId', ...FOREIGN],
      },
    ],
  },
  // The clock of an unpaid invoice (migration 5981): B's own id answers one time; an id of B that
  // names no tenant answers nothing and is refused (`TENANT_NOT_FOUND`).
  billing_clock_at: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  billing_clock_save: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'timestamptz', value: () => null },
      { type: 'timestamptz', value: () => null },
      { type: 'timestamptz', value: () => '2026-01-01T00:00:00Z' },
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId'],
      },
    ],
  },
  // The last day an invoice paid (migration 5993): written only where the subscription is the tenant's, so
  // neither B's tenant id with A's subscription nor A's with B's writes anything. (Without a tenant id only for
  // a subscription no tenant has: packages/db/test/platform/ended-paid-invoice.test.ts.)
  billing_invoice_paid: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.tenantId,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId'],
      },
      { type: 'timestamptz', value: () => '2026-01-01T00:00:00Z' },
    ],
  },
  // The alert about a paid signup without a workspace (migration 5981): an id of B that names no
  // signup writes nothing.
  billing_unprovisioned: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN },
      { type: 'text', value: () => null },
      { type: 'text', value: () => null },
      { type: 'text', value: () => null },
    ],
  },
  // The alert about a payment that is not what a signup bought (migration 5987): it is keyed by the
  // Stripe session and stores the signup id as it was given, of whatever kind; it changes no signup.
  billing_unmatched_open: {
    args: [
      { type: 'text', value: () => 'cs_k1_unmatched' },
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN },
      { type: 'text', value: () => null },
      { type: 'text', value: () => null },
      { type: 'text', value: () => 'other_reference' },
    ],
  },
  // B's own id answers the Stripe ids of B's current subscriptions and their customers, as
  // `auth_customer_of_tenant` does (migration 5987): nothing without the platform's Stripe key. B's ids
  // of another kind name no tenant and answer no row.
  billing_current_subscriptions: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // What a company paid (migration 4312): the Stripe subscription id is the one the webhook passes,
  // trusted as the tenant id of `billing_set_past_due` is: with B's own Stripe id a row of B would
  // be written (client-functions.test.ts, "CF-7 recommended"). It takes no tenant, user or signup
  // id. B's ids of another kind name no subscription and no stored invoice: both rows are counted
  // as unknown and nothing is written.
  revenue_put: {
    args: [
      {
        type: 'jsonb',
        value: (t) =>
          (['invoice', 'refund'] as const).map((source) => ({
            source,
            source_id: source === 'invoice' ? t.subscriptionId : `k1-re-${newId()}`,
            line: 'k1-line',
            invoice: t.subscriptionId,
            subscription: t.subscriptionId,
            amount_minor: source === 'invoice' ? 100 : -100,
            currency: 'EUR',
            paid_at: '2026-01-02T00:00:00.000Z',
            period_from: '2026-01-02T00:00:00.000Z',
            period_to: '2026-02-02T00:00:00.000Z',
          })),
        id: 'subscriptionId',
        swap: FOREIGN,
      },
    ],
  },
  // Both take A's own host: it is reserved or taken, so a swapped tenant id (B's) still changes
  // nothing of B; `domain_activate` answers the custom domains of the tenant named, none for B.
  domain_request: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] },
    ],
  },
  domain_activate: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] },
    ],
  },
  // Custom-domain safety (migration 0104, docs/design/part-01.md 2.7 and section 5, row 1.10).
  // Each reaches only the custom rows of the tenant it is given: A's id with B's hostname, or B's
  // id with A's own host (a subdomain row, never custom), finds no row; the check and the
  // deactivation then raise DOMAIN_NOT_FOUND and change nothing, so no session of B ends and no
  // name B holds or is verifying is freed. B's ids of another kind name no tenant.
  domain_check_record: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] },
      { type: 'boolean', value: () => false },
    ],
  },
  domain_deactivate: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] },
    ],
  },
  domain_due: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  domain_list: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // Portal names (T20ES01, migration 2002, docs/design/part-20.md 3.3). A hostname is public, as
  // for `resolve_host`: B's host is no portal name and answers nothing. The others take A's own
  // host, a workspace name: `portal_domain_request` refuses it as taken whoever asks, and the
  // rest reach only the portal rows of the tenant named, so B's id with A's host or A's id with
  // B's host finds no row (DOMAIN_NOT_FOUND) and changes nothing of B. B's ids of another kind
  // name no tenant (TENANT_NOT_FOUND) and are no valid hostname (INVALID_HOSTNAME).
  portal_domain_resolve: {
    args: [{ type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] }],
    trusted: ['host'],
  },
  portal_domain_request: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] },
    ],
  },
  portal_domain_activate: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] },
    ],
  },
  portal_domain_check_record: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] },
      { type: 'boolean', value: () => false },
    ],
  },
  portal_domain_deactivate: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] },
    ],
  },
  portal_domain_due: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // Who held a name last (migration 2090): the tenant id is the server's, the hash is one no
  // workspace of the world has. As `usage_add`, the note trusts the caller with the tenant id, and
  // an id of another kind names no tenant: nothing is written. The question answers yes or no and never whose the name was.
  hostname_hold: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => sha256(newId()) },
      { type: 'timestamptz', value: () => later(0) },
    ],
  },
  // The calls to the hosting about a name that are under way (migration 6007): as `hostname_hold`, the
  // note trusts the caller with the tenant id. B's name with A's id is refused and nothing is noted.
  hosting_call_begin: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      {
        type: 'text',
        value: (t) => t.siteHost,
        id: 'siteHost',
        swap: ['siteHost', 'host', ...FOREIGN],
      },
      { type: 'uuid', value: () => newId() },
      { type: 'int', value: () => 1 },
    ],
  },
  hosting_call_end: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: () => newId() },
    ],
  },
  hostnames_leaving: {
    args: [
      { type: 'text', value: () => 'eu' },
      { type: 'int', value: () => 5 },
    ],
  },
  hostnames_connected: {
    args: [
      { type: 'text', value: () => 'eu' },
      { type: 'uuid', value: () => null },
      { type: 'int', value: () => 5 },
    ],
  },
  hostname_held_by_other: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => sha256(newId()) },
    ],
    trusted: ['tenantId'],
  },
  // Website names (TWS1S01, migration 4500, docs/design/part-45.md section 4). A name of a website is
  // public, as for `resolve_host`: B's own answers B's tenant and site, B's workspace host nothing.
  // The others take A's own website name. B's name (or B's workspace host) with A's id is refused:
  // taken for a request, DOMAIN_NOT_FOUND for the rest. B's id with A's name finds no row; it lists
  // B's names, which `site_domain_list` trusts its caller with, as `domain_list` does, and
  // `site_domain_due` answers B's own name that is due. The site id belongs to the caller: any id
  // only marks A's row, and the name asked here is taken, so nothing is stored.
  site_host: {
    args: [
      {
        type: 'text',
        value: (t) => t.siteHost,
        id: 'siteHost',
        swap: ['siteHost', 'host', ...FOREIGN],
      },
    ],
    trusted: ['siteHost'],
  },
  site_domain_list: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  site_domain_request: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: (t) => t.recordId, id: 'recordId', swap: ['recordId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => t.siteHost,
        id: 'siteHost',
        swap: ['siteHost', 'host', ...FOREIGN],
      },
      { type: 'text', value: () => 'custom' },
    ],
  },
  site_domain_activate: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => t.siteHost,
        id: 'siteHost',
        swap: ['siteHost', 'host', ...FOREIGN],
      },
    ],
  },
  site_domain_check_record: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => t.siteHost,
        id: 'siteHost',
        swap: ['siteHost', 'host', ...FOREIGN],
      },
      { type: 'boolean', value: () => false },
    ],
  },
  site_domain_deactivate: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => t.siteHost,
        id: 'siteHost',
        swap: ['siteHost', 'host', ...FOREIGN],
      },
    ],
  },
  // Leases a name a deletion waits for, and ends it under that lease (migration 6003).
  hostname_release_begin: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'site' },
      {
        type: 'text',
        value: (t) => t.siteHost,
        id: 'siteHost',
        swap: ['siteHost', 'host', ...FOREIGN],
      },
      { type: 'uuid', value: () => newId() },
      { type: 'int', value: () => 60 },
    ],
  },
  hostname_release_end: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'site' },
      {
        type: 'text',
        value: (t) => t.siteHost,
        id: 'siteHost',
        swap: ['siteHost', 'host', ...FOREIGN],
      },
      { type: 'uuid', value: () => newId() },
    ],
  },
  site_domain_due: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // What staff see of a website in their list (TWS12S01, migration 4566). The put trusts the tenant id
  // the server passes (as `usage_add`), so only ids of B that name no tenant replace A's: refused. B's
  // site id under A's tenant id writes a row of A's own, for the tenant is part of the key. The look
  // finds no row for A's site under B's tenant id, nor B's row for B's site under A's.
  site_state_put: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'uuid', value: (t) => t.siteId, id: 'siteId', swap: ['siteId', ...FOREIGN] },
      { type: 'text', value: () => 'paused' },
      { type: 'text', value: () => null },
      { type: 'boolean', value: () => true },
      { type: 'timestamptz', value: () => null },
      { type: 'timestamptz', value: () => later(HOUR) },
    ],
  },
  site_states_of: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  site_look_note: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: (t) => t.siteId, id: 'siteId', swap: ['siteId', ...FOREIGN] },
      { type: 'date', value: () => later(24 * HOUR).slice(0, 10) },
      { type: 'uuid', value: () => null },
      { type: 'int', value: () => 1 },
    ],
  },
  // The numbers of a website by the hour (TWS12S07b, migration 4568): a tenant and a site that are not
  // one another's add nothing, whichever of the two is B's.
  site_measures_add: {
    args: [
      {
        type: 'jsonb',
        value: (t) => [
          {
            tenantId: t.tenantId,
            siteId: t.siteId,
            hour: `${later(0).slice(0, 13)}:00:00.000Z`,
            kind: 'requests',
            count: 3,
          },
        ],
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // What a visitor reports of a website (TWS12S07a, migration 4565): a tenant and a site that are not
  // one another's are refused, whichever of the two is B's; the command and the version are labels.
  site_report_put: {
    args: [
      { type: 'uuid', value: () => newId() },
      { type: 'uuid', value: () => newId() },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: (t) => t.siteId, id: 'siteId', swap: ['siteId', ...FOREIGN] },
      { type: 'uuid', value: () => newId() },
      { type: 'boolean', value: () => false },
      { type: 'text', value: () => 'home' },
      { type: 'text', value: () => 'fraud' },
      { type: 'text', value: () => 'A made-up report' },
      { type: 'text', value: () => null },
      { type: 'boolean', value: () => false },
      { type: 'boolean', value: () => true },
    ],
  },
  // The switch of every website (migration 4501): takes no argument and names no tenant.
  site_switch: { args: [] },
  // The keyed functions of the sign-in tables (migration 0100, docs/design/part-01.md 2.1). A read
  // serves the key it is given, by contract ("what remains possible": a user by an email or id
  // the caller knows, a session by its token, a code row by its id or identifier), so B's own key
  // is trusted; B's member, invitation and subscription ids in its place answer nothing. A write
  // only gets ids that must reach nothing: a row inserted under such an id, or an update or
  // delete keyed by one, changes nothing of B.
  auth_user_get: {
    args: [
      { type: 'uuid[]', value: (t) => [t.ownerId], id: 'ownerId', swap: ['ownerId', ...FOREIGN] },
    ],
    trusted: ['ownerId'],
  },
  auth_user_by_email: {
    args: [
      {
        type: 'text',
        value: (t) => t.ownerEmail,
        id: 'ownerEmail',
        swap: ['ownerEmail', ...FOREIGN],
      },
    ],
    trusted: ['ownerEmail'],
  },
  auth_user_insert: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({ id: t.ownerId, name: 'K1 user', email: k1Email() }),
        id: 'ownerId',
        swap: FOREIGN,
      },
    ],
  },
  auth_user_update: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN },
      { type: 'jsonb', value: () => ({ name: 'K1 renamed', updated_at: later(0) }) },
    ],
  },
  auth_session_by_token: {
    args: [
      {
        type: 'text',
        value: (t) => t.sessionToken,
        id: 'sessionToken',
        swap: ['sessionToken', ...FOREIGN],
      },
    ],
    trusted: ['sessionToken'],
  },
  auth_session_insert: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({
          id: newId(),
          token: `k1-${newId()}`,
          user_id: t.ownerId,
          tenant_id: t.tenantId,
          expires_at: later(HOUR),
          updated_at: later(0),
        }),
        id: 'tenantId',
        swap: FOREIGN,
      },
    ],
  },
  auth_session_update: {
    args: [
      { type: 'text', value: (t) => t.sessionToken, id: 'sessionToken', swap: FOREIGN },
      { type: 'jsonb', value: () => ({ expires_at: later(48 * HOUR), updated_at: later(0) }) },
    ],
  },
  auth_session_delete: {
    args: [{ type: 'text', value: (t) => t.sessionToken, id: 'sessionToken', swap: FOREIGN }],
  },
  // The sessions of a user (migration 0108): listed without their token, so B's user id is
  // trusted like a user lookup; deleted only by user and session id, so a call keyed by B's user
  // with ids it does not hold, or by another kind of B's ids, changes nothing of B.
  auth_session_by_user: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] },
      { type: 'int', value: () => 200 },
      { type: 'int', value: () => 0 },
    ],
    trusted: ['ownerId'],
  },
  auth_session_delete_by_user: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] },
      { type: 'uuid[]', value: () => [newId()] },
    ],
  },
  auth_account_by_user: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] },
      { type: 'int', value: () => 200 },
      { type: 'int', value: () => 0 },
    ],
    trusted: ['ownerId'],
  },
  auth_verification_by_identifier: {
    args: [
      {
        type: 'text',
        value: (t) => t.verificationIdentifier,
        id: 'verificationIdentifier',
        swap: ['verificationIdentifier', ...FOREIGN],
      },
      { type: 'int', value: () => 200 },
      { type: 'int', value: () => 0 },
    ],
    trusted: ['verificationIdentifier'],
  },
  auth_verification_get: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.verificationId,
        id: 'verificationId',
        swap: ['verificationId', ...FOREIGN],
      },
    ],
    trusted: ['verificationId'],
  },
  auth_verification_insert: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({
          id: t.verificationId,
          identifier: 'k1-code:insert',
          value: 'k1',
          expires_at: later(HOUR),
        }),
        id: 'verificationId',
        swap: FOREIGN,
      },
    ],
  },
  auth_verification_update: {
    args: [
      { type: 'uuid', value: (t) => t.verificationId, id: 'verificationId', swap: FOREIGN },
      { type: 'jsonb', value: () => ({ value: 'k1', expires_at: later(0) }) },
    ],
  },
  auth_verification_delete: {
    args: [
      { type: 'uuid[]', value: (t) => [t.verificationId], id: 'verificationId', swap: FOREIGN },
    ],
  },
  auth_verification_delete_expired: {
    args: [
      {
        type: 'text',
        value: (t) => t.verificationIdentifier,
        id: 'verificationIdentifier',
        swap: FOREIGN,
      },
    ],
  },
  auth_counter_hit: {
    args: [
      { type: 'text', value: (t) => `k1:${t.tenantId}`, id: 'tenantId', swap: FOREIGN },
      { type: 'int', value: () => 60 },
    ],
  },
  // The keyed functions of the tenant sign-in tables (migration 0107, docs/design/part-01.md 2.1).
  // A read serves the key it is given, by contract: an organization by its id or slug (the slug
  // is the tenant id), a member or invitation by its id, a user's memberships by the user id,
  // and the members, invitations, seats and customer of a tenant by the tenant id (the functions
  // trust the caller with tenant ids, tenancy.md §3). So B's own key is trusted; B's ids of
  // another kind in its place answer nothing. A write only gets ids that must reach nothing: a
  // row inserted under such an id joins no organization of B, and an update or delete keyed by
  // one changes nothing of B. B's own member and invitation ids are swapped into reads only.
  auth_organization_get: {
    args: [
      {
        type: 'uuid[]',
        value: (t) => [t.tenantId],
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
    trusted: ['tenantId'],
  },
  auth_organization_by_slug: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // No organization of the world has a Stripe customer id: no id of B is one.
  auth_organization_by_customer: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  auth_organization_insert: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({ id: t.tenantId, name: 'K1 org', slug: `k1o${newId().slice(-12)}` }),
        id: 'tenantId',
        swap: FOREIGN,
      },
    ],
  },
  auth_organization_update: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'jsonb', value: () => ({ name: 'K1 renamed', logo: 'k1.png' }) },
    ],
  },
  auth_member_get: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.memberRowId,
        id: 'memberRowId',
        swap: ['memberRowId', 'tenantId', 'invitationId', 'subscriptionId', 'memberId'],
      },
    ],
    trusted: ['memberRowId'],
  },
  auth_member_list: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      // A's organization with a user of B: no row of B.
      { type: 'uuid', value: (t) => t.memberId, id: 'memberId', swap: ['memberId', 'ownerId'] },
      { type: 'int', value: () => 200 },
      { type: 'int', value: () => 0 },
    ],
    trusted: ['tenantId'],
  },
  auth_member_by_user: {
    args: [
      { type: 'uuid', value: (t) => t.memberId, id: 'memberId', swap: ['memberId', ...FOREIGN] },
      { type: 'int', value: () => 200 },
      { type: 'int', value: () => 0 },
    ],
    trusted: ['memberId'],
  },
  auth_member_count: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  auth_member_insert: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({ id: newId(), organization_id: t.tenantId, user_id: t.ownerId }),
        id: 'tenantId',
        swap: FOREIGN,
      },
    ],
  },
  auth_member_update: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.memberRowId,
        id: 'memberRowId',
        swap: ['tenantId', 'invitationId', 'subscriptionId', 'memberId'],
      },
      { type: 'jsonb', value: () => ({ role: 'owner' }) },
    ],
  },
  auth_member_delete: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.memberRowId,
        id: 'memberRowId',
        swap: ['tenantId', 'invitationId', 'subscriptionId', 'memberId'],
      },
    ],
  },
  auth_invitation_get: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.invitationId,
        id: 'invitationId',
        swap: ['invitationId', 'tenantId', 'memberRowId', 'subscriptionId'],
      },
    ],
    trusted: ['invitationId'],
  },
  auth_invitation_list: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'int', value: () => 200 },
      { type: 'int', value: () => 0 },
    ],
    trusted: ['tenantId'],
  },
  auth_invitation_count_open: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  auth_invitation_count_recent: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  auth_invitation_insert: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({
          id: newId(),
          organization_id: t.tenantId,
          email: k1Email(),
          role: 'member',
          expires_at: later(HOUR),
          inviter_id: t.ownerId,
        }),
        id: 'tenantId',
        swap: FOREIGN,
      },
    ],
  },
  auth_invitation_update: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.invitationId,
        id: 'invitationId',
        swap: ['tenantId', 'memberRowId', 'subscriptionId'],
      },
      { type: 'jsonb', value: () => ({ status: 'canceled' }) },
      { type: 'text', value: () => 'pending' },
    ],
  },
  // The world's subscriptions have no Stripe subscription id: no id of B is one.
  auth_subscription_by_stripe_id: {
    args: [
      {
        type: 'text',
        value: (t) => t.subscriptionId,
        id: 'subscriptionId',
        swap: ['subscriptionId', 'tenantId', 'memberRowId', 'invitationId'],
      },
    ],
  },
  // A new Stripe subscription whose organization is one of B's ids of another kind: it joins no
  // organization of B.
  auth_subscription_save: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({
          id: newId(),
          plan: 'k1',
          reference_id: t.tenantId,
          stripe_subscription_id: `k1-sub-${newId()}`,
          status: 'active',
          seats: 1,
        }),
        id: 'tenantId',
        swap: FOREIGN,
      },
    ],
  },
  // The attach of a paid Checkout session (migration 0645): the same row as
  // `auth_subscription_save`, saved only while the tenant it names has no other current
  // subscription; an organization that is one of B's ids of another kind is no tenant of B.
  billing_subscription_attach: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({
          id: newId(),
          plan: 'k1',
          reference_id: t.tenantId,
          stripe_subscription_id: `k1-sub-${newId()}`,
          status: 'active',
          seats: 1,
        }),
        id: 'tenantId',
        swap: FOREIGN,
      },
    ],
  },
  // The save of the payment events (migration 5981): the same row, and nothing is written, since the
  // token names no state that was read.
  billing_subscription_save: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({
          id: newId(),
          plan: 'k1',
          reference_id: t.tenantId,
          stripe_subscription_id: `k1-sub-${newId()}`,
          status: 'active',
          seats: 1,
        }),
        id: 'tenantId',
        swap: FOREIGN,
      },
      { type: 'text', value: () => 'k1' },
      { type: 'text', value: () => 'no-token' },
      { type: 'timestamptz', value: () => null },
      { type: 'boolean', value: () => false },
    ],
  },
  auth_subscription_seats: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  auth_customer_of_tenant: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // The Stripe ids of a tenant's subscriptions (migration 0648), keyed as the two above.
  billing_subscription_ids: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'int', value: () => 20 },
    ],
  },
  // Tenant mail (T09CS01). The world plants for each tenant the verified sending domain
  // `k1-<subdomain>.example.test` and the noted send `k1-send-<tenant id>` (of its record).
  // The reading functions trust the tenant id, as tenant_runtime does (tenancy.md §3), and the
  // events route looks a provider id up only after the event's signature was checked.
  email_domains_of: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  email_domains_due: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  email_tenant_info: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  email_send_find: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-send-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
    trusted: ['tenantId'],
  },
  // The writing ones. B's tenant id comes with A's planted domain: B cannot add it (DOMAIN_TAKEN)
  // and set and remove find no row of B's with that name. B's domain comes with A's tenant id:
  // taken, and not A's to set or remove. An id of B that names no tenant is refused (unknown
  // tenant) or names a domain no tenant of B holds (A may add, set or remove it as its own).
  email_domain_add: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => `k1-${t.subdomain}.example.test`,
        id: 'subdomain',
        swap: ['subdomain', ...FOREIGN],
      },
      { type: 'text', value: () => 'resend' },
    ],
  },
  email_domain_set: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => `k1-${t.subdomain}.example.test`,
        id: 'subdomain',
        swap: ['subdomain', ...FOREIGN],
      },
      { type: 'jsonb', value: () => ({ status: 'failed', provider_id: 'k1', records: [] }) },
    ],
  },
  email_domain_remove: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => `k1-${t.subdomain}.example.test`,
        id: 'subdomain',
        swap: ['subdomain', ...FOREIGN],
      },
    ],
  },
  // With B's tenant id the provider id stays A's already noted one, so the note is ignored; with
  // B's provider id (`k1-send-<B's tenant id>`) under A's tenant id, that note is ignored too. The
  // prune that follows deletes only rows older than 30 days; the planted ones are new.
  email_send_note: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: (t) => t.recordId },
      {
        type: 'text',
        value: (t) => `k1-send-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // A reason the table's check refuses: with B's tenant id the call fails and B stays unpaused
  // (a valid reason would pause B, which the function trusts the caller to name).
  email_tenant_pause: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'k1_refused' },
    ],
  },
  // Inbox routes (TINBS01). The world plants for each tenant the route `test` /
  // `k1-route-<tenant id>` of a channel with the id of its record. With B's tenant id and A's
  // account the claim is ROUTE_TAKEN and the release finds no row of B's; with A's tenant id and
  // B's account the same: B's route is neither claimed nor released as A's. An id of B that names
  // no tenant is TENANT_NOT_FOUND, or names an account no tenant holds (A may claim it as its own).
  inbox_route_claim: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'test' },
      {
        type: 'text',
        value: (t) => `k1-route-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'uuid', value: (t) => t.recordId },
    ],
  },
  inbox_route_release: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'test' },
      {
        type: 'text',
        value: (t) => `k1-route-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // The channel-checked release (TINB2S15a, migration 3610): B's tenant id with A's account, A's
  // tenant id with B's account, or B's channel id in place of A's: no row of B's matches, so B's
  // route is never released by A.
  inbox_route_release_channel: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'test' },
      {
        type: 'text',
        value: (t) => `k1-route-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'uuid', value: (t) => t.recordId, id: 'recordId', swap: ['recordId', ...FOREIGN] },
    ],
  },
  // The webhook finds the route by the provider's account id alone (design D4), read from the
  // unproven body only to find the route and the secret, like `email_send_find`: B's account
  // answers B's tenant and channel, nothing else; the routes of a tenant are listed by its id, as
  // `email_domains_of` lists its domains (tenancy.md §3).
  inbox_route_find: {
    args: [
      { type: 'text', value: () => 'test' },
      {
        type: 'text',
        value: (t) => `k1-route-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
    trusted: ['tenantId'],
  },
  inbox_routes_of: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // Type moves (TS10AS02, migration 3300). The world plants for each tenant a row of its own type
  // with a staff request. The report trusts the tenant id (as `usage_add`), so only ids of B that
  // name no tenant replace A's: nothing is written. B's type id under A's tenant id writes a row
  // of A (no request column) and leaves B's row as it was. The settings and the requests are read
  // by the tenant id the server passes, as `inbox_routes_of` lists the routes (tenancy.md §3).
  record_type_move_report: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      {
        type: 'jsonb',
        value: (t) => [{ typeId: t.typeId, state: 'flagged', ddlPending: false, liveCount: 1 }],
        id: 'typeId',
        swap: ['typeId', ...FOREIGN],
      },
    ],
  },
  record_type_moves_for: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // The published configuration a tenant's job reports (T12HS01b, migration 1202): B's ids that name
  // no tenant replace A's, and nothing is written. B's own tenant id is accepted (docs/THREAT_MODEL.md
  // row CF-8): that case and its bound, the next report of the staff side, are in
  // packages/db/test/ops-role/record.test.ts.
  tenant_config_report: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'int', value: () => 1 },
      { type: 'jsonb', value: () => [] },
      { type: 'timestamptz', value: () => later(0) },
    ],
  },
  // The sign-in methods (T05S02, migration 0501; docs/THREAT_MODEL.md row CF-10). Reads keyed by a
  // user id trust it, as `auth_account_by_user` does; writes and deletes are swapped for B's ids of
  // another kind only, which name no row (a user id of B would reach B's owner, as CF-10 admits).
  auth_passkey_get: {
    args: [{ type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] }],
  },
  auth_passkey_by_user: {
    args: [{ type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] }],
    trusted: ['ownerId'],
  },
  auth_passkey_by_credential: {
    args: [{ type: 'text', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] }],
  },
  auth_passkey_insert: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({
          id: newId(),
          user_id: t.ownerId,
          name: 'K1',
          public_key: 'k1',
          credential_id: `k1-${newId()}`,
          counter: 0,
          device_type: 'singleDevice',
          backed_up: false,
        }),
        id: 'ownerId',
        swap: FOREIGN,
      },
    ],
  },
  auth_passkey_update: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN },
      { type: 'jsonb', value: () => ({ counter: 1 }) },
    ],
  },
  auth_passkey_delete: {
    args: [{ type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN }],
  },
  auth_two_factor_by_user: {
    args: [{ type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] }],
    trusted: ['ownerId'],
  },
  auth_two_factor_insert: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({ id: newId(), user_id: t.ownerId, secret: 'k1', backup_codes: 'k1' }),
        id: 'ownerId',
        swap: FOREIGN,
      },
    ],
  },
  auth_two_factor_update: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN },
      { type: 'jsonb', value: () => ({ verified: true }) },
    ],
  },
  auth_two_factor_increment: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN },
      { type: 'jsonb', value: () => ({ failed_verification_count: 1 }) },
      { type: 'jsonb', value: () => ({}) },
      { type: 'jsonb', value: () => ({}) },
    ],
  },
  auth_two_factor_delete_by_user: {
    args: [{ type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN }],
  },
  auth_account_by_account_id: {
    args: [{ type: 'text', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] }],
    trusted: ['ownerId'],
  },
  auth_account_insert: {
    args: [
      {
        type: 'jsonb',
        value: (t) => ({
          id: newId(),
          account_id: t.ownerId,
          provider_id: 'credential',
          user_id: t.ownerId,
          password: 'k1',
          updated_at: later(0),
        }),
        id: 'ownerId',
        swap: FOREIGN,
      },
    ],
  },
  auth_account_update: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN },
      { type: 'jsonb', value: () => ({ updated_at: later(0) }) },
    ],
  },
  signin_session_touch: {
    args: [{ type: 'text', value: (t) => t.sessionToken, id: 'sessionToken', swap: FOREIGN }],
  },
  signin_session_add_passkey: {
    args: [{ type: 'text', value: (t) => t.sessionToken, id: 'sessionToken', swap: FOREIGN }],
  },
  // Like `auth_session_by_user`: the device list of a user id, never a token.
  signin_sessions_of_user: {
    args: [{ type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] }],
    trusted: ['ownerId'],
  },
  // A session id that is not B's: B's user id with it ends nothing.
  signin_session_end_one: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] },
      { type: 'uuid', value: () => newId() },
    ],
  },
  signin_sessions_end_others: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN },
      { type: 'text', value: (t) => t.sessionToken },
    ],
  },
  signin_sessions_end_weak: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN },
      { type: 'text', value: (t) => t.sessionToken },
    ],
  },
  // A's user with B's tenant id: A's owner holds no session of B, so nothing of B ends.
  signin_sessions_end_in_tenant: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // A dry run: it counts, and changes nothing even with B's tenant id.
  signin_sessions_apply_policy: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text[]', value: () => '{email-code}' },
      { type: 'boolean', value: () => false },
      { type: 'int', value: () => 3600 },
      { type: 'int', value: () => null },
      { type: 'int', value: () => 86400 },
      { type: 'text', value: (t) => t.sessionToken },
      { type: 'boolean', value: () => true },
    ],
  },
  // A's tenant id with B's swapped in. It is no dry run, so the method is one no seeded session
  // holds (`sso`): nothing of B (or of A) ends.
  signin_sessions_end_method: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'sso' },
    ],
  },
  // A dry run, as `signin_sessions_apply_policy`: it counts, and changes nothing even with B's
  // tenant id.
  signin_sessions_sso_required: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text[]', value: () => '{example.test}' },
      { type: 'uuid', value: () => null },
      { type: 'text[]', value: () => '{email-code}' },
      { type: 'boolean', value: () => false },
      { type: 'int', value: () => 3600 },
      { type: 'int', value: () => null },
      { type: 'int', value: () => 86400 },
      { type: 'text', value: (t) => t.sessionToken },
      { type: 'boolean', value: () => true },
    ],
  },
  signin_handoff_create: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text[]', value: () => '{email-code}' },
      { type: 'timestamptz', value: () => later(0) },
      { type: 'boolean', value: () => false },
    ],
  },
  // Ids of another kind name no hand-off; the token is the caller's own.
  signin_handoff_from: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.sessionToken, id: 'sessionToken', swap: FOREIGN },
    ],
  },
  signin_sign_out: {
    args: [{ type: 'text', value: (t) => t.sessionToken, id: 'sessionToken', swap: FOREIGN }],
  },
  // Ids of another kind name no sign-in of the caller's.
  signin_browser_join: {
    args: [
      { type: 'text', value: (t) => t.sessionToken, id: 'sessionToken', swap: FOREIGN },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // An id of another kind, A's or B's, names no hand-off and answers nothing.
  signin_handoff_proof: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  signin_invitation_open: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.ownerEmail },
    ],
  },
  // Only over the name it is told stands there: an id of B that names nobody sets nothing.
  signin_user_name_first: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: FOREIGN },
      { type: 'text', value: () => '' },
      { type: 'text', value: () => 'K1 named' },
    ],
  },
  // The one that closes those invitations (migration 3744) trusts the server with the tenant id the
  // same way; A's owner holds no invitation in B, so nothing of B changes.
  signin_invitations_close: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.ownerEmail },
    ],
  },
  // The scripts of a tenant (T19A, migration 1901), found by the tenant id the server passes and
  // the key `k1_script` every tenant of the world has: B's id answers B's script (the functions
  // trust their caller, tenancy.md §3; design part 19 section 5 case 9, so the server must always
  // pass the host's tenant), never its code; B's ids of another kind name no tenant and answer
  // nothing. Both only read.
  script_run_target: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: () => null },
      { type: 'text', value: () => 'k1_script' },
    ],
    trusted: ['tenantId'],
  },
  scripts_of_tenant: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // OAuth states (TOAUS01). The world stores for each tenant a state under the SHA-256 of
  // `k1-state-<tenant id>`, its verifier box carrying the sentinel. `oauth_state_put` is keyed by
  // the tenant id the server passes (tenancy.md §3): with B's tenant id and A's stored hash the
  // insert meets A's stored state and is refused (23505), so B gets no row and nothing of B's is
  // removed; an id of B that names no tenant is TENANT_NOT_FOUND. A state's hash cannot carry an
  // id (64 hex digits): a real one is the SHA-256 of 32 random bytes only the flow's browser holds,
  // which no id of B derives. So `oauth_state_peek` and `oauth_state_take` get A's guess built
  // from the swapped id (`k1-state-<id>`, not a stored hash) and must neither answer nor consume
  // anything of B. The own-hash cases (once only, ten minutes, active tenant, a stored hash never
  // overwritten by another tenant) are packages/db/test/oauth-tables.test.ts.
  oauth_state_put: {
    args: [
      { type: 'text', value: (t) => sha256(`k1-state-${t.tenantId}`) },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: (t) => t.recordId },
      { type: 'jsonb', value: () => ({ v: 1, data: 'k1 verifier' }) },
    ],
  },
  oauth_state_peek: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-state-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  oauth_state_take: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-state-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // Module settings (TSETS03). A preset is platform data of no tenant, read by name: the named
  // preset `k1-<tenant id>` (a valid preset name) carries A's id, and with B's id in its place the
  // call answers only the rows of the preset so named, none of B's. The tenant's assigned preset
  // name is read by the tenant id the server passes (tenancy.md §3): B's id gives B's name, never
  // A's; an id of B that names no tenant gives null.
  module_setting_presets_of: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  module_setting_preset_name: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // The advertising fee of a plan (TADYS01) is platform data of no tenant, read by plan key: the
  // key `k1-<tenant id>` carries A's id and names no plan, so the call answers null, and with B's
  // id in its place it answers null too and nothing of B.
  ads_fee_of: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // Industry playbooks (TKNW2S02). A published playbook is platform data of no tenant, read by its
  // segment: the segment `k1-<tenant id>` (a valid one) carries A's id, and with B's id in its
  // place the call answers only the playbook of the segment so named, nothing of B's.
  knowledge_playbook_published: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // Calendly routes (TSCHS03b). The world plants for each tenant the route `test` /
  // `k1-sroute-<tenant id>` of a connection with the id of its record. With B's tenant id and A's
  // key the claim is ROUTE_TAKEN and the release finds no row of B's; with A's tenant id and B's
  // key the same: B's route is neither claimed nor released as A's. An id of B that names no
  // tenant is TENANT_NOT_FOUND, or names a key no tenant holds (A may claim it as its own).
  schedule_route_claim: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'test' },
      {
        type: 'text',
        value: (t) => `k1-sroute-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'uuid', value: (t) => t.recordId },
    ],
  },
  schedule_route_release: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'test' },
      {
        type: 'text',
        value: (t) => `k1-sroute-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // The open webhook route finds the route by its key alone (design part 37, 5), read from the
  // unproven request only to find the route and the secret, like `inbox_route_find`: B's key
  // answers B's tenant and connection, nothing else.
  schedule_route_find: {
    args: [
      { type: 'text', value: () => 'test' },
      {
        type: 'text',
        value: (t) => `k1-sroute-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
    trusted: ['tenantId'],
  },
  // The brake of the test engine (TAB3S02a). The policy of a kind is platform data of no tenant.
  // An entry with an argument must swap an id, so the kind is `k1-<tenant id>`, as the preset name
  // above; no kind can have such a name (its check allows no `-`), so each call answers the family
  // rows only, which name no tenant.
  experiment_policy: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // The refusals of a tenant's test (TAB3S02a): the world plants for each tenant one row, its test
  // the id of the tenant's record. B's tenant id with A's test and A's tenant id with B's test
  // answer no row; only the pair that belongs together answers.
  experiment_touch_counts: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: (t) => t.recordId, id: 'recordId', swap: ['recordId', 'tenantId'] },
      { type: 'date', value: () => '2000-01-01' },
    ],
  },
  // A refused act of a tenant's test (TAB3S02c, migration 4323). The staff index holds each tenant's
  // test, its id the tenant's record: B's tenant id with A's test, and A's with B's test, are
  // TEST_TAKEN, and so is A's with B's tenant id as the test; an id of B that names no tenant is
  // TENANT_NOT_FOUND, one that names no test is counted as A's own. With a tenant the call moves no
  // test, so `never` changes nothing of B's.
  experiment_touch: {
    args: [
      { type: 'text', value: () => 'isolation.kind' },
      { type: 'uuid', value: (t) => t.recordId, id: 'recordId', swap: ['recordId', ...FOREIGN] },
      { type: 'text', value: () => 'b' },
      { type: 'text', value: () => 'floor' },
      { type: 'boolean', value: () => true },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // Payment accounts (TWS9S02). The world plants for each tenant the account `paymentAccountId`,
  // `ready`. B's own id answers B's row (`payment_account_get`, tenancy.md §3), an id of B that
  // names no tenant answers nothing.
  payment_account_get: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // The signed event of the provider names the account alone, so B's account answers B's tenant id,
  // the account's state and its time, like `inbox_route_find`; an id that is no account answers
  // nothing.
  payment_account_find: {
    args: [
      {
        type: 'text',
        value: (t) => t.paymentAccountId,
        id: 'paymentAccountId',
        swap: ['paymentAccountId', 'tenantId', ...FOREIGN],
      },
    ],
    trusted: ['paymentAccountId'],
  },
  // With B's tenant id and A's account, or A's tenant id and B's account, the call is
  // ACCOUNT_TAKEN and neither row moves; an id of B that names no tenant is TENANT_NOT_FOUND, and
  // one in place of the account is refused by the table (23514).
  payment_account_put: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'stripe' },
      {
        type: 'text',
        value: (t) => t.paymentAccountId,
        id: 'paymentAccountId',
        swap: ['paymentAccountId', ...FOREIGN],
      },
    ],
  },
  // `closed` is the state that wins whatever the time, so it is the one an attack would use: with
  // one id of B and one of A the answer is false and B's row stays `ready`.
  payment_account_set: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => t.paymentAccountId,
        id: 'paymentAccountId',
        swap: ['paymentAccountId', ...FOREIGN],
      },
      { type: 'text', value: () => 'closed' },
      { type: 'timestamptz', value: () => later(0) },
    ],
  },
  // Automations (track TSI1, migration 4401). The tenant id is the one the server passes: B's own
  // answers the state of an automation with B's switches (two booleans), nothing else of B.
  automation_state: {
    args: [
      { type: 'text', value: () => 'isolation.unknown' },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // A version's content is platform data of no tenant, read by key and number: a key made of B's
  // ids names no automation.
  automation_content: {
    args: [
      {
        type: 'text',
        value: (t) => `k1.${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'int', value: () => 1 },
    ],
  },
  // The totals of a tenant's day, set by the tenant id the server passes: of an unknown version
  // nothing is written and the answer is false, with B's id too; B's ids of another kind name no
  // tenant (false as well). The writes are proven in packages/db/test/automation-tables.test.ts.
  automation_totals_put: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'isolation.unknown' },
      { type: 'int', value: () => 1 },
      { type: 'uuid', value: () => '00000000-0000-0000-0000-000000000000' },
      { type: 'int', value: () => 0 },
      { type: 'date', value: () => new Date().toISOString().slice(0, 10) },
      { type: 'bigint', value: () => 1 },
      {
        type: 'jsonb',
        value: () => ({
          units: 1,
          counted: 1,
          runs: 1,
          failures: 0,
          touches: 0,
          mosts: 0,
          quiet: {},
          dueAt: null,
          pairs: 0,
          figures: {},
        }),
      },
    ],
    trusted: ['tenantId'],
  },
  // The registry of tenant databases (track TS6A, migration 3000). `databases_list` takes no
  // argument and answers database rows only (ids, kinds, hosts, regions, states), nothing of any
  // tenant. `database_endpoint` answers the caller's own sealed credential of a database id; A's
  // tenant id rides in that argument, which names no database, so each swap answers null.
  databases_list: { args: [] },
  database_endpoint: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // The region of a database id, whatever its state (migration 3113): as above, no id of a tenant
  // names a database, so each swap answers null.
  database_region: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // The touch of a dedicated database (migration 3020) sets one time on a database row and answers
  // nothing. A's tenant id rides in that argument, which names no database: each swap changes nothing.
  database_touch: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // The sealed `dispatch` credential of one database (migration 3023), nothing of any tenant. A's
  // tenant id rides in that argument, which names no database, so each swap answers null.
  dispatch_endpoint: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // The advertising transport (TADHS06). The stops and the app's buckets belong to no tenant, so a
  // call carries A's id inside the bucket or account name and swaps it. `ads_pace_take` and
  // `ads_alarm_note` trust the server with the tenant id, like `usage_add`; the ids of B that name
  // no tenant must reach nothing. All five answer a time, a count of stops or nothing. What they
  // write for which tenant: packages/db/test/ads-pace.test.ts.
  ads_pace_take: {
    args: [
      { type: 'text', value: () => 'amazon' },
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'int', value: () => 1 },
      { type: 'int', value: () => 5 },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'int', value: () => 1 },
      { type: 'int', value: () => 1 },
    ],
  },
  ads_hold_get: {
    args: [
      { type: 'text', value: () => 'amazon' },
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}*`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  ads_hold_put: {
    args: [
      { type: 'text', value: () => 'amazon' },
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'int', value: () => 1000 },
    ],
  },
  ads_hold_clear: {
    args: [
      { type: 'text', value: () => 'amazon' },
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  ads_alarm_note: {
    args: [
      { type: 'text', value: () => 'amazon' },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'wrong_account' },
    ],
  },
  // That a vendor refused our own OAuth client (migration 3742): one row per connector type, of no
  // tenant. The id rides in the connector's name, which its check then refuses: nothing is written.
  oauth_client_refusal_note: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'text', value: () => 'oauth_invalid_client' },
    ],
  },
  // What refreshes came to per connector type (migration 3743), of no tenant: as above.
  oauth_refresh_outcome_note: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'text', value: () => 'refreshed' },
    ],
  },
  oauth_refreshed_at: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // Our manager credential at each advertising platform (TADHS07): one row per platform, of no
  // tenant, so an id rides in the platform's name, which then names no row, and in the lease id.
  // Every call answers nothing, null or false. A real platform's row is not touched here: it is
  // shared by the whole test database (packages/db/test/ads-managers-lock.ts). What the functions
  // do on a row: packages/db/test/ads-managers.test.ts.
  ads_manager_get: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  ads_manager_lease: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'int', value: () => 1 },
    ],
  },
  ads_manager_store: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'jsonb', value: () => ({}) },
      { type: 'timestamptz', value: () => null },
      { type: 'text', value: () => 'ready' },
      { type: 'text', value: () => null },
      { type: 'boolean', value: () => false },
    ],
  },
  ads_manager_release: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  ads_manager_verified: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // The door's own table (TWS18S09, migration 4578) names no tenant: its keys are hashes of
  // counters and ids of used tickets. B's id inside a counter's key, or as a ticket's id, reaches
  // only that counter or mark and answers a number, a time or a yes.
  door_count: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-door-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'int', value: () => 60 },
    ],
  },
  // Migration 4579: as `door_count`, for each of its keys.
  door_count_all: {
    args: [
      {
        type: 'jsonb',
        value: (t) => [[`k1-doors-${t.tenantId}`, 60, 5]],
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  door_use: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'timestamptz', value: () => later(HOUR) },
    ],
  },
  // Takes a number and no id: an id of B in its place is refused (22P02) and changes nothing. What
  // a call that is let in does, for all callers alike, is the door's CF-8 case of
  // isolation/client-functions.test.ts.
  door_clean: {
    args: [
      { type: 'int', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  // The reference rates take no tenant id and store public data only. A's tenant id rides in the
  // provider argument, which both refuse for anything but `ecb` (fx_rates_put: INVALID_BATCH,
  // fx_rates_on: UNKNOWN_PROVIDER), so each swap proves a call carrying B's id changes and
  // answers nothing of B. The valid calls are part 14 case 1 (isolation/part-14.test.ts).
  fx_rates_put: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'jsonb', value: () => [] },
    ],
  },
  fx_rates_on: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'date', value: () => '2026-01-02' },
    ],
  },
  // The platform's default design pack (migration 0060): no argument, so no id of B to swap; it
  // answers one pack key, the same for every caller. Its case is the no-argument case of
  // isolation/platform-api.test.ts.
  design_default: { args: [] },
  // The open region ids (migration 3110): no argument, no tenant, the same for every caller.
  regions_open: { args: [] },
  // The assistant's mode for everyone (migration 4601): no argument, so no id of B to swap; it
  // answers one of four words, the same for every caller. Its case is the no-argument case too.
  assistant_mode: { args: [] },
  // The stop of the personal layer for everyone (migration 4701): no argument, so no id of B to
  // swap; it answers four booleans, the same for every caller. Its case is the no-argument case too.
  personal_switch: { args: [] },
  // Tests with real visitors (TAB1S04, migration 4303). The open tests are platform data, the same
  // for every caller: no argument, so the no-argument case of isolation/platform-api.test.ts.
  experiments_open: { args: [] },
  // The world notes each tenant's owner as a unit of `PLATFORM_TEST` with version `a`. With B's
  // owner as the unit the call answers the version, stage, share and time stored for that unit,
  // no id and no tenant, and the drawn `b` replaces nothing; an id of B that names no unit gets a
  // new row of its own. With B's owner as the user A's stored row is answered and stays A's.
  experiment_unit_note: {
    args: [
      { type: 'uuid', value: () => PLATFORM_TEST },
      {
        type: 'text',
        value: (t) => `user:${t.ownerId}`,
        id: 'ownerId',
        swap: ['ownerId', ...FOREIGN],
      },
      { type: 'text', value: () => null },
      { type: 'text', value: () => 'b' },
      { type: 'int', value: () => 1 },
      { type: 'int', value: () => 5000 },
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId', ...FOREIGN] },
    ],
  },
  // The world plants for each tenant the index row of a test with the id of its record, `rev` 1,
  // and the call brings `rev` 2. B's tenant id with A's test, and A's with B's test, are
  // TEST_TAKEN; an id of B that names no tenant is TENANT_NOT_FOUND, one that names no test is
  // indexed as A's own.
  experiment_index_put: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: (t) => t.recordId, id: 'recordId', swap: ['recordId', ...FOREIGN] },
      { type: 'text', value: () => 'isolation.kind' },
      { type: 'text', value: () => 'ended' },
      { type: 'text', value: () => 'stopped' },
      { type: 'int', value: () => 2 },
    ],
  },
  // One yes or no by the tenant id the server passes (tenancy.md §3); the switch the world plants
  // for each tenant carries the sentinel in its reason, which the answer never holds.
  experiment_off: {
    args: [
      { type: 'text', value: () => 'isolation.kind' },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  // The release of the place catalogue in use (migration 3900): no argument, so no id of B to swap;
  // it answers one release name or null, the same for every caller, as `design_default` does.
  finder_catalogue_active: { args: [] },
  // The same with the hashes of its index files (migration 3902).
  finder_catalogue_in_use: { args: [] },
  // Which of the given place ids staff took out of the catalogue (migration 3902). A place is of no
  // tenant; an id of B, of any kind, is no place id and answers an empty list.
  finder_removed: {
    args: [
      {
        type: 'text[]',
        value: (t) => `{${t.tenantId}}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // The shelf of learned import profiles (TIMPL1S03, migration 4030, docs/design/part-40-changes.md
  // section 7). The tenant id is the one the server passes, as for `billing_notice_sent`: with B's
  // own id `_offer` and `_withdraw` act for B by contract, so only B's ids of another kind are
  // swapped in there, which name no tenant. The offer id is swapped for that of B's open offer:
  // offered again or withdrawn by A it does nothing and says nothing. `_offers_of` answers the
  // tenant named its own offers.
  intake_profile_offer: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      {
        type: 'uuid',
        value: (t) => t.intakeOfferId,
        id: 'intakeOfferId',
        swap: ['intakeOfferId'],
      },
      { type: 'uuid', value: (t) => t.ownerId, id: 'ownerId', swap: ['ownerId'] },
      { type: 'text[]', value: () => `{${sha256('k1 signature')}}` },
      { type: 'jsonb', value: () => ({ version: 1 }) },
      { type: 'text[]', value: () => '{"k1 header"}' },
    ],
  },
  intake_profile_offers_of: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  intake_profile_withdraw: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      {
        type: 'uuid',
        value: (t) => t.intakeOfferId,
        id: 'intakeOfferId',
        swap: ['intakeOfferId'],
      },
    ],
  },
  // Takes no id (ACROSS_TENANTS): its own case in platform-api.test.ts.
  intake_profiles_by_signature: {
    args: [{ type: 'text[]', value: () => `{${sha256('k1 signature')}}` }],
  },
};
