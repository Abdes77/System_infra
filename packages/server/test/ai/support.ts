// Helpers shared by the AI suites (the chat procedure, the evaluation world, the route and the
// procedure matrix of track T13C): one way to switch AI features on or off for a tenant. No
// vitest import, so the evaluation's command-line runner (tsx) can load it too.
import { withConn } from '@erp/db/testing';
import { overrideFeatures } from '../permissions/support.ts';

/**
 * Turns `features` on (true) or off (false) for a tenant through `platform.tenant_overrides`, and
 * merges `limits` into its override limits. Call it before the tenant's first request: the tenant
 * state is cached by the app. `ai.route_eu` is set off unless the caller asks for it: plan rows of
 * a local database outlive a run, so a tenant is on the default route unless a test says so.
 */
export async function grant(
  tenantId: string,
  features: Record<string, boolean>,
  limits: Record<string, number> = {},
): Promise<void> {
  await overrideFeatures(tenantId, { 'ai.route_eu': false, ...features });
  if (Object.keys(limits).length === 0) return;
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenantId, JSON.stringify(limits)],
    ),
  );
}
