// The one order in which staff transactions lock what belongs to a tenant in the platform schema:
//
//   1. the tenant's row in `platform.tenants` (`lockTenant`),
//   2. then everything that names the tenant: `tenant_billing`, `tenant_overrides`,
//      `tenant_retention`, `tenant_operations`, its domains, routes and sign-in rows.
//
// A transaction that writes a row of the second kind calls `lockTenant` first, so two of them for
// one tenant go one after the other and never wait for each other in a ring. That holds for a
// plain insert too: its foreign key asks for the tenant's row after the new row is there. The
// functions of `platform_api` that claim something for a tenant keep the same order;
// `billing_advance` takes both rows with `skip locked` and waits for neither.
import type { SqlRunner } from '@erp/db';

/**
 * Locks the tenant's row until the transaction ends; its status, or null when there is no such
 * tenant (any more). `update` also holds off rows that would come to name the tenant.
 */
export async function lockTenant(
  tx: SqlRunner,
  tenantId: string,
  strength: 'update' | 'no key update' = 'update',
): Promise<{ status: string } | null> {
  const [tenant] = await tx.query<{ status: string }>(
    `select status from platform.tenants where id = $1::uuid for ${strength}`,
    [tenantId],
  );
  return tenant ?? null;
}
