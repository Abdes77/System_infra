// Helpers of the trial and stage tests: tenants with a card-less trial, subscription rows, and the
// removal of the plans, offers and policies a test made.
import { withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { expect } from 'vitest';

export { staffAuditRows } from '../overrides/support.ts';
export { issuesOf, sql, testKey, unique } from '../plans/support.ts';

export const DAY = 86_400_000;

/** A tenant on the plan `standard` with one member; no billing row is touched yet. */
export async function newTenant(prefix = 'tr'): Promise<string> {
  const id = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
  const tenant = await seedTenant({
    subdomain: `${prefix}${id}`,
    plan: 'standard',
    users: [`${prefix}${id}@example.test`],
  });
  return tenant.tenantId;
}

/** Sets (or clears, with null) the card-less trial end of a tenant, `days` from now. */
export async function setTrialEnd(tenantId: string, days: number | null): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, trial_ends_at)
       values ($1::uuid, case when $2::float8 is null then null
                              else now() + make_interval(secs => $2::float8 * 86400) end)
       on conflict (tenant_id) do update set trial_ends_at = excluded.trial_ends_at`,
      [tenantId, days],
    ),
  );
}

/** Puts a tenant that has a billing row on a trial offer (`removeOffers` takes it off again). */
export async function setTrialOffer(tenantId: string, offerId: string): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      'update platform.tenant_billing set trial_offer_id = $2::uuid where tenant_id = $1::uuid',
      [tenantId, offerId],
    ),
  );
}

/** Puts a row in `auth.subscription` for the tenant (its organization has the tenant's id). */
export async function addSubscription(tenantId: string, status: string): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into auth.subscription (id, plan, reference_id, status)
       values ($1::uuid, 'standard', $2::uuid, $3)`,
      [crypto.randomUUID(), tenantId, status],
    ),
  );
}

/** The stored trial end and override columns of a tenant. */
export async function trialRow(tenantId: string) {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{
      trial_ends_at: Date | null;
      override_reason: string | null;
      override_by: string | null;
      override_at: Date | null;
    }>(
      `select b.trial_ends_at, o.override_reason, o.override_by::text as override_by, o.override_at
         from platform.tenant_billing b
         left join platform.tenant_overrides o on o.tenant_id = b.tenant_id
        where b.tenant_id = $1::uuid`,
      [tenantId],
    ),
  );
  expect(row).toBeDefined();
  return row as NonNullable<typeof row>;
}

/** Removes trial offers a test made, with all their versions (before the plans they name). */
export async function removeOffers(ids: string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    const rows = await c.query<{ id: string }>(
      `select id::text as id from platform.trial_offers
        where family in (select family from platform.trial_offers where id = any($1::uuid[]))`,
      [ids],
    );
    const all = rows.map((row) => row.id);
    await c.query(
      'update platform.tenant_billing set trial_offer_id = null where trial_offer_id = any($1::uuid[])',
      [all],
    );
    await c.query('delete from platform.trial_offers where id = any($1::uuid[])', [all]);
  });
}
