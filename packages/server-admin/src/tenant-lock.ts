// The one order in which staff transactions lock what belongs to a tenant in the platform schema:
//
//   1. the tenant's row in `platform.tenants` (`lockTenant`),
//   2. then everything that names the tenant: `tenant_billing`, `tenant_overrides`,
//      `tenant_retention`, `tenant_operations`, `tenant_moves`, its domains, routes and sign-in rows;
//      a change of a move takes the rows of `platform.databases` it needs before `tenant_moves`, as the
//      switch of a move does,
//   3. then the lock of the shelf of import profiles (`platform.intake_profiles_lock`), and under it
//      offers and profiles. The deletion of a tenant and `platform_api.intake_profile_withdraw` take
//      it after the row; the staff changes of the shelf take it alone and lock no tenant,
//   4. last the lock of the AI meter, one for all tenants, which nobody takes by hand: the triggers of
//      migration 0670 take it when a plan, limit, trial or subscription of a tenant billed beyond its
//      AI allowance changes. So a transaction writes such a value after every other row it waits for.
//      The deletion of such a tenant is the exception: it removes the subscription, billing row and
//      overrides, and so holds the meter, before it asks for the shelf. That makes no ring: whoever
//      holds the shelf never asks for the meter, and the deletion waits for the shelf only
//      `SHELF_WAIT_MS`.
//
// A new staff transaction that writes a row of the second kind calls `lockTenant` first, so two of
// them for one tenant go one after the other and never wait for each other in a ring. That holds
// for a plain insert too: its foreign key asks for the tenant's row after the new row is there.
//
// Not everything goes through this function. `lifecycle/auto.ts`, `lifecycle/retained.ts`,
// `procedures/experiments.ts`, `record-type-moves/store.ts` (`for share`, in the statement of the
// request) and, in `@erp/db`, `scheduleTenantMove` and the switch of a move lock the same row first
// with SQL of their own. Of `platform_api`, the
// functions that claim something for a tenant take the tenant first and `billing_advance` skips
// locked rows; `domain_request`, `handoff_create`, `signin_handoff_create`, `usage_add` and
// `email_tenant_pause` take no lock on it: one of them during a deletion can fail, or make the
// deletion fail, which is then run again (autobuild/FINDINGS.md, K4-F5). `ads_pace_take` takes none either and needs none: its rows have no
// foreign key, and it holds no row of the tenant while it waits for one.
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
