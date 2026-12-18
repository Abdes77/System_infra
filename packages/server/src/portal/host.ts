// The portal's host stage (docs/design/part-20.md sections 2.3 and 4.2): a portal host
// `<label>.<portal domain>` finds its tenant exactly as the workspace host `<label>.<tenant
// domain>` does, through `resolveWorkspace` (the frozen `resolveTenant` plus the rule that a
// platform host of test hosting is never a workspace). Anything that is not a portal host finds
// nothing here (custom portal domains are T20E), so a workspace host never reaches a tenant on
// the portal API. Nothing here imports the sign-in library, billing or the member procedures.
import type { TenantRef } from '@erp/db';
import type { MiddlewareHandler } from 'hono';
import { resolveWorkspace, tenantDomain } from '../domain.ts';
import type { AppEnv, TenantInfo } from '../middleware/context.ts';
import { fail } from '../middleware/errors.ts';
import { hostnameOf, previewAllowed, previewTenantOf } from '../middleware/host.ts';
import { portalLabelOf } from './domain.ts';

/**
 * The tenant of a portal host, or null. No portal label (another domain, the portal domain
 * itself, two labels): null. Else the answer for `<label>.<tenant domain>`; `opts.previewTenant`
 * replaces that host as `resolveTenant` rules (the caller passes it only where it is allowed).
 */
export async function resolvePortalHost(
  hostname: string,
  opts: { previewTenant?: string } = {},
): Promise<TenantRef | null> {
  const label = portalLabelOf(hostname);
  if (label === null) return null;
  const domain = tenantDomain();
  if (domain === '') return null;
  return resolveWorkspace(`${label}.${domain}`, opts.previewTenant ? opts : {});
}

/**
 * Item 3 of the portal's request path: the hostname decides the tenant. The preview name
 * (`__tenant`, `x-tenant`) counts only under `previewAllowed()`, as on the member API. An unknown
 * host or a tenant that is not `active`: `404 NOT_FOUND`.
 */
export function portalHostStage(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const hostname = hostnameOf(c.req.raw);
    const previewTenant = previewAllowed() ? previewTenantOf(c.req.raw) : undefined;
    const ref = await resolvePortalHost(hostname, previewTenant ? { previewTenant } : undefined);
    if (ref?.status !== 'active') return fail(c, 'NOT_FOUND');
    const label = portalLabelOf(hostname) as string;
    const tenant: TenantInfo = {
      id: ref.tenantId,
      name: ref.name,
      subdomain: previewTenant !== undefined ? previewTenant.toLowerCase() : label,
      host: hostname,
      databaseId: ref.databaseId,
      region: ref.region,
      branding: ref.branding,
    };
    c.set('host', { hostname, scope: 'tenant', tenant, workspace: false });
    return next();
  };
}
