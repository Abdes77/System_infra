// The billing rows of schema `auth`: the Stripe plugin's `subscription` table and the
// `stripe_customer_id` of an organization (docs/contracts/tenancy.md §1.3, client verbs SELECT,
// INSERT, UPDATE). SQL with parameters through `authDb()`; a subscription belongs to the
// organization whose id is the tenant id.
import { type AuthDb, authDb } from '@erp/db';
import { newId } from '@erp/db/id';

/** Statuses whose quantity is the tenant's seat count. */
export const SEATED_STATUSES = ['active', 'trialing', 'past_due'] as const;

export interface SubscriptionFields {
  stripeSubscriptionId: string;
  stripeCustomerId: string | null;
  status: string;
  seats: number;
  periodStart: Date | null;
  periodEnd: Date | null;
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

/** The subscription row of a Stripe subscription id, with its tenant. */
export async function findSubscription(
  stripeSubscriptionId: string,
  given?: AuthDb,
): Promise<SubscriptionRef | null> {
  const [row] = await db(given).query(
    `select id::text as id, reference_id::text as tenant_id from auth.subscription
      where stripe_subscription_id = $1`,
    [stripeSubscriptionId],
  );
  return row ? { id: row.id as string, tenantId: row.tenant_id as string } : null;
}

/** The tenant whose organization holds a Stripe customer id. */
export async function tenantOfCustomer(customerId: string, given?: AuthDb): Promise<string | null> {
  const rows = await db(given).query(
    'select id::text as id from auth.organization where stripe_customer_id = $1 limit 2',
    [customerId],
  );
  // Two organizations sharing a customer name no single owner.
  return rows.length === 1 ? (rows[0]?.id as string) : null;
}

/** Whether the tenant's organization exists (provisioning creates it). */
export async function organizationExists(tenantId: string, given?: AuthDb): Promise<boolean> {
  const rows = await db(given).query('select 1 from auth.organization where id = $1::uuid', [
    tenantId,
  ]);
  return rows.length > 0;
}

/**
 * Writes a Stripe subscription onto the tenant's row: inserted the first time (plan `planKey`),
 * updated after. A row that already belongs to another tenant is left alone. Also gives the
 * organization its Stripe customer id when it has none. Returns false when nothing was written.
 */
export async function saveSubscription(
  tenantId: string,
  planKey: string,
  fields: SubscriptionFields,
  given?: AuthDb,
): Promise<boolean> {
  return db(given).transaction(async (tx) => {
    const values = [
      fields.stripeCustomerId,
      fields.status,
      fields.seats,
      fields.periodStart,
      fields.periodEnd,
      fields.cancelAtPeriodEnd,
      fields.canceledAt,
      fields.endedAt,
      fields.billingInterval,
    ];
    const rows = await tx.query(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_subscription_id, stripe_customer_id, status, seats,
          period_start, period_end, cancel_at_period_end, canceled_at, ended_at, billing_interval)
       values ($1::uuid, $2, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       on conflict (stripe_subscription_id) do update set
         stripe_customer_id = coalesce(excluded.stripe_customer_id, auth.subscription.stripe_customer_id),
         status = excluded.status,
         seats = excluded.seats,
         period_start = excluded.period_start,
         period_end = excluded.period_end,
         cancel_at_period_end = excluded.cancel_at_period_end,
         canceled_at = excluded.canceled_at,
         ended_at = excluded.ended_at,
         billing_interval = excluded.billing_interval
       where auth.subscription.reference_id = excluded.reference_id
       returning id`,
      [newId(), planKey, tenantId, fields.stripeSubscriptionId, ...values],
    );
    if (rows.length === 0) return false;
    if (fields.stripeCustomerId) {
      await tx.query(
        `update auth.organization set stripe_customer_id = $2
          where id = $1::uuid and stripe_customer_id is null`,
        [tenantId, fields.stripeCustomerId],
      );
    }
    return true;
  });
}

/**
 * The seat quantity of the tenant's current subscription (active, trialing or past due; the
 * newest period first), or null when it has none.
 */
export async function subscriptionSeats(tenantId: string, given?: AuthDb): Promise<number | null> {
  const [row] = await db(given).query(
    `select seats from auth.subscription
      where reference_id = $1::uuid and status = any($2::text[]) and seats is not null
      order by period_start desc nulls last limit 1`,
    [tenantId, [...SEATED_STATUSES]],
  );
  return row ? Number(row.seats) : null;
}

/** The Stripe customer of the tenant: its organization's, else its newest subscription's. */
export async function customerOfTenant(tenantId: string, given?: AuthDb): Promise<string | null> {
  const [row] = await db(given).query(
    `select coalesce(
       (select o.stripe_customer_id from auth.organization o where o.id = $1::uuid),
       (select s.stripe_customer_id from auth.subscription s
         where s.reference_id = $1::uuid and s.stripe_customer_id is not null
         order by s.period_start desc nulls last limit 1)) as customer`,
    [tenantId],
  );
  return (row?.customer as string | null | undefined) ?? null;
}
