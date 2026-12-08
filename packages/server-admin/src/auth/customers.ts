// The Stripe customer of every tenant, for the service credits (T11C). Only the auth folders may
// name the `auth` tables. The rule is `customerOfTenant`'s (packages/server/src/billing/store.ts):
// the organization's customer first, else that of the newest subscription that has one. The id of
// an organization is the tenant id. Closed tenants are included (they may have paid that month);
// a deleted tenant has no organization and so no entry.
import { authDb } from '@erp/db';

/** Tenant id to Stripe customer id, for every tenant that has a customer; one query. */
export async function tenantCustomers(): Promise<Map<string, string>> {
  const rows = await authDb('admin').query<{ tenant_id: string; customer: string }>(
    `select c.tenant_id, c.customer from (
       select o.id::text as tenant_id,
              coalesce(
                o.stripe_customer_id,
                (select s.stripe_customer_id from auth.subscription s
                  where s.reference_id = o.id and s.stripe_customer_id is not null
                  order by s.period_start desc nulls last limit 1)) as customer
         from auth.organization o) c
      where c.customer is not null
      order by c.tenant_id`,
  );
  return new Map(rows.map((r) => [r.tenant_id, r.customer]));
}
