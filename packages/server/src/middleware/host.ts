// Item 3 of the request path: the hostname decides the tenant before anything else happens.
import { normaliseHost, type TenantRef } from '@erp/db';
import type { Context, MiddlewareHandler } from 'hono';
import {
  platformAppHost,
  resolveWorkspace,
  tenantDomain,
  type WorkspaceResolver,
  workspaceResolver,
} from '../domain.ts';
import { refusedHere } from '../regions/guard.ts';
import type { AppEnv, HostInfo, TenantInfo } from './context.ts';
import { fail } from './errors.ts';
import type { WorkspaceAlias } from './workspace.ts';

/** The hostname of a request: lower case, no port. */
export function hostnameOf(request: Request): string {
  return new URL(request.url).hostname.toLowerCase();
}

/**
 * Whether the preview tenant is allowed (tenancy.md §4.2): `APP_ENV` is set and not production,
 * and the deployment is not a Vercel production one (F-15).
 */
export function previewAllowed(): boolean {
  if ((process.env.VERCEL_ENV ?? '').trim().toLowerCase() === 'production') return false;
  const env = (process.env.APP_ENV ?? '').trim().toLowerCase();
  return env !== '' && env !== 'production';
}

/** The preview tenant of a request: query `__tenant` or header `x-tenant`. */
export function previewTenantOf(request: Request): string | undefined {
  const fromQuery = new URL(request.url).searchParams.get('__tenant');
  const value = (fromQuery || request.headers.get('x-tenant') || '').trim();
  return value === '' ? undefined : value;
}

/** The workspace name of a hostname: the label before `.<TENANT_DOMAIN>`, else the first label. */
function subdomainOf(hostname: string): string {
  const name = hostname.replace(/\.$/, '');
  const domain = tenantDomain();
  const suffix = domain ? `.${domain}` : '';
  if (suffix && name.endsWith(suffix)) return name.slice(0, -suffix.length);
  return name.split('.')[0] ?? name;
}

/** The tenant info of a resolved tenant on the hostname `host`. */
const tenantInfo = (ref: TenantRef, subdomain: string, host: string): TenantInfo => ({
  id: ref.tenantId,
  name: ref.name,
  subdomain,
  host,
  databaseId: ref.databaseId,
  region: ref.region,
  branding: ref.branding,
});

/**
 * The workspace host (`createApp`'s option `workspace`, design part 19, 2.36): `alias.host` stands
 * for `alias.tenantHost`. No preview tenant is read; a hostname that is itself some tenant's
 * address, a closed or an unknown tenant, one of another region (`refusedHere`), and every other
 * hostname answer 404. The tenant's `host` is the workspace host: sessions and links of the
 * request belong to it.
 */
async function workspaceHost(c: Context<AppEnv>, alias: WorkspaceAlias): Promise<HostInfo | null> {
  const hostname = normaliseHost(hostnameOf(c.req.raw));
  if (hostname !== alias.host) return null;
  if ((await resolveWorkspace(alias.host)) !== null) return null;
  const ref = await resolveWorkspace(alias.tenantHost);
  if (ref?.status !== 'active' || refusedHere(ref)) return null;
  const tenant = tenantInfo(ref, subdomainOf(alias.tenantHost), hostname);
  return { hostname, scope: 'tenant', tenant, workspace: true };
}

/**
 * Item 3; `workspace`: the alias of `createApp`'s option, which replaces the hostname rules.
 * `resolver` keeps found tenants of the hostname rules for a few seconds (`workspaceResolver`),
 * one per app; the workspace's address reads its tenant on every request (`workspaceHost`).
 */
export function hostStage(
  workspace: WorkspaceAlias | null = null,
  resolver: WorkspaceResolver = workspaceResolver(),
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (workspace) {
      const found = await workspaceHost(c, workspace);
      if (!found) return fail(c, 'NOT_FOUND');
      c.set('host', found);
      return next();
    }
    const hostname = hostnameOf(c.req.raw);
    const previewTenant = previewAllowed() ? previewTenantOf(c.req.raw) : undefined;
    const ref = await resolver.resolve(hostname, previewTenant ? { previewTenant } : undefined);
    // A preview tenant that is honoured replaced the hostname (tenancy.md §4.2).
    const honoured = previewTenant !== undefined;
    let host: HostInfo;
    if (ref) {
      // A closed tenant is not found, on every route.
      if (ref.status !== 'active') return fail(c, 'NOT_FOUND');
      // Nor is a tenant another region's deployment serves, before anything of it is read.
      if (refusedHere(ref)) return fail(c, 'NOT_FOUND');
      // The sign-in library reads the tenant of the hostname itself, whatever the preview name: an
      // address of another region's tenant (closed ones too) serves no preview tenant either.
      if (honoured) {
        const own = await resolver.resolve(hostname);
        if (own && refusedHere(own)) return fail(c, 'NOT_FOUND');
      }
      const subdomain = honoured ? (previewTenant as string).toLowerCase() : subdomainOf(hostname);
      host = {
        hostname,
        scope: 'tenant',
        tenant: tenantInfo(ref, subdomain, hostname),
        workspace: false,
      };
    } else {
      // `app.<APP_DOMAIN>` (in test hosting `APP_DOMAIN` itself, `platformAppHost`) has no tenant
      // (workspaces live under TENANT_DOMAIN). A preview tenant that was honoured replaced the
      // hostname, so it never falls back to the app host.
      const appHost = platformAppHost();
      if (!honoured && appHost !== '' && hostname === appHost) {
        host = { hostname, scope: 'app', tenant: null, workspace: false };
      } else {
        return fail(c, 'NOT_FOUND');
      }
    }
    c.set('host', host);
    return next();
  };
}
