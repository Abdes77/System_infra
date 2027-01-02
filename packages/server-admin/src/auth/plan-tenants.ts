// How many tenants are on each price of a plan (TOF2S04; docs/design/part-42.md 3.1), for the staff who
// decide about it. It lives here because it reads `auth.subscription`.
import type { SqlRunner } from '@erp/db';

/** The statuses of a subscription that runs, as `billing_current_subscriptions` has them (migration 5987). */
const CURRENT = `('active', 'trialing', 'past_due')`;

export interface PlanTenants {
  /** By the id of a line of the plan; a line that is not in it has none. */
  on: ReadonlyMap<string, number>;
  /** With a current subscription, and no line of the plan noted as its price. */
  unnoted: number;
}

/**
 * Counts the tenants that are on the plan now and are not closed. With a current subscription: by the
 * price noted for it (`tenant_billing.price_id`); a note that names a line of another plan is of before the
 * tenant came here, so it counts as none. Without one: by the line `tenant_held_price` answers, whose rules
 * (migrations 4245 and 6190) say it all; only who can hold none is not asked about.
 */
export async function tenantsOfPlan(conn: SqlRunner, planKey: string): Promise<PlanTenants> {
  const rows = await conn.query<{ price_id: string | null; tenants: number }>(
    `with here as (
       select t.id, exists (select 1 from auth.subscription s
                             where s.reference_id = t.id and s.status in ${CURRENT}) as pays
         from platform.tenants t
        where t.plan_key = $1::text and t.status = 'active'
     ), paying as (
       select l.id as price_id
         from here h
         left join platform.tenant_billing b on b.tenant_id = h.id
         left join platform.plan_prices l on l.id = b.price_id and l.plan_key = $1::text
        where h.pays
     ), held as (
       select g.id as price_id
         from here h
        cross join (values (true), (false)) m (livemode)
        cross join lateral platform_api.tenant_held_price(h.id, m.livemode) g
        where not h.pays
          and (exists (select 1 from platform.signups u
                        where u.tenant_id = h.id and u.price_id is not null)
               or exists (select 1 from platform.tenant_billing b
                            join platform.trial_offers o on o.id = b.trial_offer_id
                           where b.tenant_id = h.id and b.offer_taken_at is not null
                             and o.price_id is not null)
               or exists (select 1 from platform.tenant_prices p
                           where p.tenant_id = h.id and p.applied_at is null and p.ended_at is null))
     )
     select c.price_id::text as price_id, count(*)::int as tenants
       from (select price_id from paying union all select price_id from held) c
      group by c.price_id`,
    [planKey],
  );
  const on = new Map<string, number>();
  let unnoted = 0;
  for (const { price_id, tenants } of rows) {
    if (price_id === null) unnoted = tenants;
    else on.set(price_id, tenants);
  }
  return { on, unnoted };
}
