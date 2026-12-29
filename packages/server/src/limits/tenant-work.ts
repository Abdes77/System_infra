// What the cap on database work (`@erp/db`, design part 6, 2.9) counted in observe, written as
// `over.db.concurrent` when a request of a tenant ends. Shared by the member API
// (`middleware/rpc.ts`) and the portal API (`portal/app.ts`); it loads nothing of the sign-in
// library, `auth/`, `billing/` or `procedures/`.
import { takeTenantWorkOver } from '@erp/db';
import { usageOf } from '../usage.ts';
import { over } from './mode.ts';

/**
 * After a request of a tenant: what the tenant's cap on database work counted in observe since the
 * last time is added as `over.db.concurrent`, to the request's usage when it has one.
 */
export function overOfTenantWork(request: Request, tenantId: string | undefined): void {
  if (!tenantId) return;
  const count = takeTenantWorkOver(tenantId);
  if (count === 0) return;
  const usage = usageOf(request);
  if (usage) void over({ usage, tenantId }, 'db.concurrent', count);
  else void over({ tenantId }, 'db.concurrent', count);
}
