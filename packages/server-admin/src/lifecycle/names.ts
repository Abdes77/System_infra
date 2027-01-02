// The names of its own a workspace connected (its domains, its portal's and its websites'), which its deletion waits
// for (chain E, DOM-D1). This process has no access to the hosting, and without one the adapter's
// stand-in would answer "removed" for a name that still stands there. So the deletion holds in its phase
// `names`, and the client's job `domain-release` (packages/server/src/domain-release.ts) takes each name
// off the hosting and then removes its row. No row left: the deletion goes on.
import { authDb } from '@erp/db';
import { refusalApplies } from '@erp/server';

/** How long a deletion holds before it looks again whether its names are gone. */
export const DELETE_NAMES_HOLD_MS = 60_000;

/** The names of the tenant's own that still have a row, in order. */
export async function ownNames(tenantId: string): Promise<string[]> {
  const rows = await authDb('admin').query<{ hostname: string }>(
    `select hostname from platform.tenant_domains where tenant_id = $1::uuid and kind = 'custom'
     union all
     select hostname from platform.portal_domains where tenant_id = $1::uuid
     union all
     select hostname from platform.site_domains where tenant_id = $1::uuid and kind = 'custom'
     order by 1`,
    [tenantId],
  );
  return rows.map((r) => r.hostname);
}

/**
 * Whether a deletion holds for names at all: in production only. A local run or a test has no hosting and
 * mostly no client job beside it, so its names were never anywhere, and waiting would never end.
 */
export const releasesNames = (): boolean => refusalApplies();
