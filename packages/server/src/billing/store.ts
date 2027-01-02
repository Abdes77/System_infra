// The billing rows of schema `auth`: the Stripe plugin's `subscription` table and the
// `stripe_customer_id` of an organization (docs/contracts/tenancy.md §1.3). Reached only through
// the keyed functions of migration 0107 (finding F-01, docs/design/part-01.md section 3.1), never
// table SQL; a subscription belongs to the organization whose id is the tenant id.
import { type AuthDb, authDb, type SqlRunner } from '@erp/db';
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
  /** The subscription ends with its present period. */
  cancelAtPeriodEnd: boolean;
  /** The day it is cancelled to, the end of its period or another one; null when there is none. */
  cancelAt: Date | null;
  canceledAt: Date | null;
  endedAt: Date | null;
  billingInterval: string | null;
}

export interface SubscriptionRef {
  id: string;
  tenantId: string;
  /** The status its row has, which may lag behind Stripe's. */
  status: string;
}

const db = (given?: AuthDb): AuthDb => given ?? authDb();

/** A row of `auth_*` as returned (`to_jsonb`): snake-case columns. */
type JsonRow = Record<string, unknown>;

/** A time as the text a `jsonb` row carries. */
const iso = (v: Date | null): string | null => (v instanceof Date ? v.toISOString() : v);

const jsonOf = (v: unknown): JsonRow => (typeof v === 'string' ? JSON.parse(v) : v) as JsonRow;

/** The whole row of a Stripe subscription id, or null. */
async function storedRow(stripeSubscriptionId: string, given?: AuthDb): Promise<JsonRow | null> {
  recordAuthCall('subscription', 'findSubscription', 'stripe_subscription_id');
  const [found] = await db(given).query(
    'select r from platform_api.auth_subscription_by_stripe_id($1::text) as r',
    [stripeSubscriptionId],
  );
  return found ? jsonOf(found.r) : null;
}

/** The subscription row of a Stripe subscription id, with its tenant. */
export async function findSubscription(
  stripeSubscriptionId: string,
  given?: AuthDb,
): Promise<SubscriptionRef | null> {
  const row = await storedRow(stripeSubscriptionId, given);
  if (!row) return null;
  return { id: String(row.id), tenantId: String(row.reference_id), status: String(row.status) };
}

/** What the row of a Stripe subscription says, with its tenant; null without a row. */
export async function storedSubscription(
  stripeSubscriptionId: string,
  given?: AuthDb,
): Promise<(SubscriptionFields & { tenantId: string }) | null> {
  const row = await storedRow(stripeSubscriptionId, given);
  if (!row) return null;
  const date = (column: string) => (row[column] ? new Date(String(row[column])) : null);
  const text = (column: string) => (row[column] ?? null) as string | null;
  return {
    tenantId: String(row.reference_id),
    stripeSubscriptionId,
    stripeCustomerId: text('stripe_customer_id'),
    status: String(row.status),
    seats: Number(row.seats),
    periodStart: date('period_start'),
    periodEnd: date('period_end'),
    trialStart: date('trial_start'),
    trialEnd: date('trial_end'),
    cancelAtPeriodEnd: row.cancel_at_period_end === true,
    cancelAt: date('cancel_at'),
    canceledAt: date('canceled_at'),
    endedAt: date('ended_at'),
    billingInterval: text('billing_interval'),
  };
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

/**
 * The row of a Stripe subscription for the tenant (`jsonb`, snake case), as `auth_subscription_save`
 * and `billing_subscription_save` take it: plan `planKey` when it is inserted, never changed after.
 */
export function subscriptionRow(tenantId: string, planKey: string, fields: SubscriptionFields) {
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
    cancel_at: iso(fields.cancelAt),
    canceled_at: iso(fields.canceledAt),
    ended_at: iso(fields.endedAt),
    billing_interval: fields.billingInterval,
  };
}

/**
 * The stored row of a subscription as `billing_subscription_save` takes it, ended at `endedAt`: for one
 * Stripe has no more, about which it answers nothing else. Null when there is no row.
 */
export async function endedRow(
  stripeSubscriptionId: string,
  endedAt: Date,
  given?: AuthDb,
): Promise<ReturnType<typeof subscriptionRow> | null> {
  const row = await storedRow(stripeSubscriptionId, given);
  if (!row) return null;
  const keep = <T>(column: string) => (row[column] ?? null) as T;
  return {
    id: keep('id'),
    plan: keep('plan'),
    reference_id: keep('reference_id'),
    stripe_subscription_id: stripeSubscriptionId,
    stripe_customer_id: keep('stripe_customer_id'),
    status: 'canceled',
    seats: keep('seats'),
    period_start: keep('period_start'),
    period_end: keep('period_end'),
    trial_start: keep('trial_start'),
    trial_end: keep('trial_end'),
    cancel_at_period_end: row.cancel_at_period_end === true,
    cancel_at: keep('cancel_at'),
    canceled_at: keep<string | null>('canceled_at') ?? iso(endedAt),
    ended_at: keep<string | null>('ended_at') ?? iso(endedAt),
    billing_interval: keep('billing_interval'),
  };
}

/**
 * Writes a Stripe subscription onto the tenant's row: inserted the first time (plan `planKey`),
 * updated after (status, seats, period, trial and end; never the plan, which follows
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
 * The seat quantity of the tenant's current subscription (active, trialing or past due; the
 * newest period first), or null when it has none.
 */
export async function subscriptionSeats(
  tenantId: string,
  given?: SqlRunner,
): Promise<number | null> {
  recordAuthCall('subscription', 'subscriptionSeats', 'reference_id');
  const [row] = await (given ?? authDb()).query(
    'select platform_api.auth_subscription_seats($1::uuid) as seats',
    [tenantId],
  );
  return row && row.seats !== null && row.seats !== undefined ? Number(row.seats) : null;
}

/**
 * `subscriptionSeats`, and whether the workspace is cancelled as far as its rows say: one that runs is
 * cancelled to a day, or none runs and one ended. For the request path, which asks the database for the seats
 * anyway: this is the same one question. What the workspace is then, `workspaceEndOf` (./end.ts) says.
 */
export async function seatsAndEnd(
  tenantId: string,
  given?: AuthDb,
): Promise<{ seats: number | null; cancelled: boolean }> {
  recordAuthCall('subscription', 'subscriptionSeats', 'reference_id');
  const [row] = await db(given).query(
    `select platform_api.auth_subscription_seats($1::uuid) as seats,
            case when coalesce(bool_or(s.runs), false)
                 then bool_or(s.runs and (s.r ->> 'cancel_at_period_end' = 'true'
                                          or s.r ->> 'cancel_at' is not null))
                 else coalesce(bool_or(s.r ->> 'status' = 'canceled'), false) end as cancelled
       from (select r.r, r.r ->> 'status' = any (string_to_array($2, ',')) as runs
               from platform_api.billing_subscription_ids($1::uuid, 100) i(id)
              cross join lateral platform_api.auth_subscription_by_stripe_id(i.id) r(r)) s`,
    [tenantId, SEATED_STATUSES.join(',')],
  );
  const seats = row?.seats;
  return {
    seats: seats === null || seats === undefined ? null : Number(seats),
    cancelled: row?.cancelled === true,
  };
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
