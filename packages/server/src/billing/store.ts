// The billing rows of schema `auth`: the Stripe plugin's `subscription` table and the
// `stripe_customer_id` of an organization (docs/contracts/tenancy.md §1.3). Reached only through
// the keyed functions of migration 0107 (finding F-01, docs/design/part-01.md section 3.1), never
// table SQL; a subscription belongs to the organization whose id is the tenant id.
import { type AuthDb, authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { recordAuthCall } from '../auth/keys.ts';

/** Statuses whose quantity is the tenant's seat count. */
export const SEATED_STATUSES = ['active', 'trialing', 'past_due'] as const;

export interface SubscriptionFields {
  stripeSubscriptionId: string;
  stripeCustomerId: string | null;
  status: string;
  seats: number;
  periodStart: Date | null;
  periodEnd: Date | null;
  /** Stripe's trial of the subscription; null when it has none. */
  trialStart: Date | null;
  trialEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
  endedAt: Date | null;
  billingInterval: string | null;
}

export interface SubscriptionRef {
  id: string;
  tenantId: string;
}

const db = (given?: AuthDb): AuthDb => given ?? authDb();

/** A row of `auth_*` as returned (`to_jsonb`): snake-case columns. */
type JsonRow = Record<string, unknown>;

/** A time as the text a `jsonb` row carries. */
const iso = (v: Date | null): string | null => (v instanceof Date ? v.toISOString() : v);

const jsonOf = (v: unknown): JsonRow => (typeof v === 'string' ? JSON.parse(v) : v) as JsonRow;

/** The subscription row of a Stripe subscription id, with its tenant. */
export async function findSubscription(
  stripeSubscriptionId: string,
  given?: AuthDb,
): Promise<SubscriptionRef | null> {
  recordAuthCall('subscription', 'findSubscription', 'stripe_subscription_id');
  const [found] = await db(given).query(
    'select r from platform_api.auth_subscription_by_stripe_id($1::text) as r',
    [stripeSubscriptionId],
  );
  if (!found) return null;
  const row = jsonOf(found.r);
  return { id: String(row.id), tenantId: String(row.reference_id) };
}

/** The tenant whose organization holds a Stripe customer id. */
export async function tenantOfCustomer(customerId: string, given?: AuthDb): Promise<string | null> {
  recordAuthCall('organization', 'tenantOfCustomer', 'stripe_customer_id');
  const rows = await db(given).query(
    'select r from platform_api.auth_organization_by_customer($1::text) as r',
    [customerId],
  );
  // Two organizations sharing a customer name no single owner.
  return rows.length === 1 ? String(jsonOf(rows[0]?.r).id) : null;
}

/** Whether the tenant's organization exists (provisioning creates it). */
export async function organizationExists(tenantId: string, given?: AuthDb): Promise<boolean> {
  recordAuthCall('organization', 'organizationExists', 'id');
  const rows = await db(given).query(
    'select r from platform_api.auth_organization_get(array[$1::uuid]) as r',
    [tenantId],
  );
  return rows.length > 0;
}

/** The `auth_subscription_save` row of a Stripe subscription for the tenant (`jsonb`, snake case). */
function subscriptionRow(tenantId: string, planKey: string, fields: SubscriptionFields) {
  return {
    id: newId(),
    plan: planKey,
    reference_id: tenantId,
    stripe_subscription_id: fields.stripeSubscriptionId,
    stripe_customer_id: fields.stripeCustomerId,
    status: fields.status,
    seats: fields.seats,
    period_start: iso(fields.periodStart),
    period_end: iso(fields.periodEnd),
    trial_start: iso(fields.trialStart),
    trial_end: iso(fields.trialEnd),
    cancel_at_period_end: fields.cancelAtPeriodEnd,
    canceled_at: iso(fields.canceledAt),
    ended_at: iso(fields.endedAt),
    billing_interval: fields.billingInterval,
  };
}

/**
 * Writes a Stripe subscription onto the tenant's row: inserted the first time (plan `planKey`),
 * updated after (status, seats, period and trial; never the plan, which follows
 * `platform.tenants.plan_key`). A row that already belongs to another tenant is left alone. Also gives the
 * organization its Stripe customer id when it has none. Returns false when nothing was written.
 * One call of `auth_subscription_save`, which does both in one statement's transaction.
 */
export async function saveSubscription(
  tenantId: string,
  planKey: string,
  fields: SubscriptionFields,
  given?: AuthDb,
): Promise<boolean> {
  recordAuthCall('subscription', 'saveSubscription', 'stripe_subscription_id');
  // Sent as the object: the driver serializes a `jsonb` parameter itself.
  const rows = await db(given).query(
    'select r from platform_api.auth_subscription_save($1::jsonb) as r',
    [subscriptionRow(tenantId, planKey, fields)],
  );
  return rows.length > 0;
}

/**
 * As `saveSubscription`, for the attach of a paid Checkout session of an existing tenant: the
 * check "the tenant has no other current subscription" and the save are one step under a lock on
 * the tenant (`platform_api.billing_subscription_attach`, migration 0645), so of two sessions of
 * one tenant completing at once only one is kept. Saved when the row of this subscription exists
 * already or the tenant has no current subscription; returns false when nothing was written.
 */
export async function attachSubscription(
  tenantId: string,
  planKey: string,
  fields: SubscriptionFields,
  given?: AuthDb,
): Promise<boolean> {
  recordAuthCall('subscription', 'attachSubscription', 'stripe_subscription_id');
  const rows = await db(given).query(
    'select r from platform_api.billing_subscription_attach($1::jsonb) as r',
    [subscriptionRow(tenantId, planKey, fields)],
  );
  return rows.length > 0;
}

/**
 * The seat quantity of the tenant's current subscription (active, trialing or past due; the
 * newest period first), or null when it has none.
 */
export async function subscriptionSeats(tenantId: string, given?: AuthDb): Promise<number | null> {
  recordAuthCall('subscription', 'subscriptionSeats', 'reference_id');
  const [row] = await db(given).query(
    'select platform_api.auth_subscription_seats($1::uuid) as seats',
    [tenantId],
  );
  return row && row.seats !== null && row.seats !== undefined ? Number(row.seats) : null;
}

/**
 * The Stripe ids of the tenant's subscriptions, those with a row, whatever Stripe customer they
 * hang on: at most `limit` (migration 0648).
 */
export async function subscriptionIds(
  tenantId: string,
  limit: number,
  given?: AuthDb,
): Promise<string[]> {
  recordAuthCall('subscription', 'subscriptionIds', 'reference_id');
  const rows = await db(given).query(
    'select platform_api.billing_subscription_ids($1::uuid, $2::integer) as id',
    [tenantId, limit],
  );
  return rows.map((row) => String(row.id));
}

/** The Stripe customer of the tenant: its organization's, else its newest subscription's. */
export async function customerOfTenant(tenantId: string, given?: AuthDb): Promise<string | null> {
  recordAuthCall('subscription', 'customerOfTenant', 'reference_id');
  const [row] = await db(given).query(
    'select platform_api.auth_customer_of_tenant($1::uuid) as customer',
    [tenantId],
  );
  return (row?.customer as string | null | undefined) ?? null;
}
