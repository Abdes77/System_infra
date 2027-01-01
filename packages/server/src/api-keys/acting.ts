// What acts as a role of the configuration beside the workflows: the API keys and the outgoing
// webhooks of a tenant, each with the rights of its `role_id` (`access.ts`, `../role-access.ts`).
// Read-only. Read for the notice of a template upgrade (TUI04S01f, docs/contracts/configuration.md
// §10.7), whose answer goes to staff, so of a key neither its hash nor its last characters are
// selected here, and of a webhook neither its address nor its secrets.
import type { SqlRunner } from '@erp/db';
import { USABLE } from './store.ts';

/** An API key or an outgoing webhook that acts as `roleId` now. */
export interface ActingAsRole {
  kind: 'api_key' | 'webhook';
  id: string;
  /** The name a member gave it. */
  name: string;
  roleId: string;
}

/**
 * The live API keys and webhooks of the tenant of `tx` that act as one of `roleIds`: keys first,
 * each kind oldest first. A key is live while it opens `/api/v1` (active, not past its end); a
 * webhook unless it is disabled: a paused one still collects its events, and sends them once it is
 * resumed.
 */
export async function actingAsRoles(
  tx: SqlRunner & { readonly tenantId: string },
  roleIds: readonly string[],
): Promise<ActingAsRole[]> {
  const rows = await tx.query<{
    kind: ActingAsRole['kind'];
    id: string;
    name: string;
    role_id: string;
  }>(
    `select kind, id::text as id, name, role_id::text as role_id
       from (select 'api_key' as kind, id, name, role_id, created_at
               from tenant.api_keys
              where tenant_id = $1::uuid and role_id = any($2::uuid[]) and ${USABLE}
             union all
             select 'webhook', id, name, role_id, created_at
               from tenant.webhook_endpoints
              where tenant_id = $1::uuid and role_id = any($2::uuid[]) and status <> 'disabled'
            ) acting
      order by kind, created_at, id`,
    [tx.tenantId, [...roleIds]],
  );
  return rows.map(({ kind, id, name, role_id }) => ({ kind, id, name, roleId: role_id }));
}
