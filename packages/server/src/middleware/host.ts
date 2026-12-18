// Item 3 of the request path: the hostname decides the tenant before anything else happens.
import type { MiddlewareHandler } from 'hono';
import {
  platformAppHost,
  tenantDomain,
  type WorkspaceResolver,
  workspaceResolver,
} from '../domain.ts';
import type { AppEnv, HostInfo, TenantInfo } from './context.ts';
import { fail } from './errors.ts';

/** The hostname of a request: lower case, no port. */
export function hostnameOf(request: Request): string {
  return new URL(request.url).hostname.toLowerCase();
}

/**
 * Whether the preview tenant is allowed (tenancy.md §4.2): `APP_ENV` is set and not production,
 * and the deployment is not a Vercel production one (F-15).
 */
function previewAllowed(): boolean {
  if ((process.env.VERCEL_ENV ?? '').trim().toLowerCase() === 'production') return false;
  const env = (process.env.APP_ENV ?? '').trim().toLowerCase();
  return env !== '' && env !== 'production';
}

/** The preview tenant of a request: query `__tenant` or header `x-tenant`. */
function previewTenantOf(request: Request): string | undefined {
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

/**
 * The host stage; `resolver` keeps found tenants for a few seconds (`workspaceResolver`), one per
 * app.
 */
export function hostStage(
  resolver: WorkspaceResolver = workspaceResolver(),
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const hostname = hostnameOf(c.req.raw);
    const previewTenant = previewAllowed() ? previewTenantOf(c.req.raw) : undefined;
    const ref = await resolver.resolve(hostname, previewTenant ? { previewTenant } : undefined);
    // A preview tenant that is honoured replaced the hostname (tenancy.md §4.2).
    const honoured = previewTenant !== undefined;
    let host: HostInfo;
    if (ref) {
      // A closed tenant is not found, on every route.
      if (ref.status !== 'active') return fail(c, 'NOT_FOUND');
      const tenant: TenantInfo = {
        id: ref.tenantId,
        name: ref.name,
        subdomain: honoured ? (previewTenant as string).toLowerCase() : subdomainOf(hostname),
        host: hostname,
        databaseId: ref.databaseId,
        region: ref.region,
        branding: ref.branding,
      };
      host = { hostname, scope: 'tenant', tenant };
    } else {
      // `app.<APP_DOMAIN>` (in test hosting `APP_DOMAIN` itself, `platformAppHost`) has no tenant
      // (workspaces live under TENANT_DOMAIN). A preview tenant that was honoured replaced the
      // hostname, so it never falls back to the app host.
      const appHost = platformAppHost();
      if (!honoured && appHost !== '' && hostname === appHost) {
        host = { hostname, scope: 'app', tenant: null };
      } else {
        return fail(c, 'NOT_FOUND');
      }
    }
    c.set('host', host);
    return next();
  };
}
