// Hostname to tenant (docs/contracts/tenancy.md §4.2): the one function that does it.
// Two domains (docs/design/part-01.md section 2.8, item 1.11): the platform's addresses are under
// `APP_DOMAIN`, the workspaces are `<name>.<TENANT_DOMAIN>`. `TENANT_DOMAIN` unset or blank equals
// `APP_DOMAIN`, in every environment; resolution never refuses a setting (the APIs do, in
// production, through `domainSettingsProblem` of `@erp/server`).
import type { ResolveTenantOptions, TenantRef } from './contract.ts';
import { platformApi } from './platform-api.ts';
import { isReservedSubdomain } from './reserved-subdomains.ts';

type Env = Record<string, string | undefined>;

/** A hostname or a domain setting as it is compared: trimmed, lower case, no port, no trailing dot. */
export const normaliseHost = (hostname: string): string =>
  hostname.trim().toLowerCase().replace(/:\d*$/, '').replace(/\.$/, '');

/**
 * The two domains of a run: `app` from `APP_DOMAIN`, `tenant` from `TENANT_DOMAIN`, else
 * `APP_DOMAIN`. Each normalised; an empty string when unset.
 */
export function configuredDomains(env: Env = process.env): { app: string; tenant: string } {
  const app = normaliseHost(env.APP_DOMAIN ?? '');
  const tenant = normaliseHost(env.TENANT_DOMAIN ?? '');
  return { app, tenant: tenant === '' ? app : tenant };
}

/**
 * Preview names are honoured only when APP_ENV is set and is not `production`. Case and
 * surrounding spaces do not count, so a value such as `Production` stays production.
 */
function previewAllowed(): boolean {
  const env = (process.env.APP_ENV ?? '').trim().toLowerCase();
  return env !== '' && env !== 'production';
}

/** Whether `host` is `domain` itself or a name under it. */
const atOrUnder = (host: string, domain: string): boolean =>
  domain !== '' && (host === domain || host.endsWith(`.${domain}`));

/**
 * Whether a normalised hostname may be looked up at all:
 * - under `TENANT_DOMAIN`: exactly one label, and not a reserved name or a look-alike (§3);
 * - the tenant domain itself, or (when the two domains differ) anything at or under
 *   `APP_DOMAIN` that is not under `TENANT_DOMAIN`: never;
 * - anything else is a custom domain and is looked up as it is.
 */
function mayResolve(host: string, domains: { app: string; tenant: string }): boolean {
  const { app, tenant } = domains;
  if (tenant !== '' && host.endsWith(`.${tenant}`)) {
    const label = host.slice(0, -(tenant.length + 1));
    return label !== '' && !label.includes('.') && !isReservedSubdomain(label);
  }
  if (atOrUnder(host, tenant)) return false;
  if (app !== tenant && atOrUnder(host, app)) return false;
  return true;
}

/**
 * The hostname `resolveTenant` looks up for `hostname` and `opts`: normalised, after the
 * substitution of an honoured preview name; null when it may not be looked up at all (no tenant).
 * A cache of hostname to tenant keys on this value and on nothing else of the request.
 */
export function resolvableHost(hostname: string, opts: ResolveTenantOptions = {}): string | null {
  const domains = configuredDomains();
  let host = normaliseHost(hostname);
  if (opts.previewTenant && previewAllowed()) {
    if (!domains.tenant) throw new Error('resolveTenant: TENANT_DOMAIN and APP_DOMAIN are not set');
    host = `${opts.previewTenant.trim().toLowerCase()}.${domains.tenant}`;
  }
  if (!host || !mayResolve(host, domains)) return null;
  return host;
}

/** Hostname to tenant through `platform_api.resolve_host`; null when there is none. */
export async function resolveTenant(
  hostname: string,
  opts: ResolveTenantOptions = {},
): Promise<TenantRef | null> {
  const host = resolvableHost(hostname, opts);
  if (host === null) return null;
  return platformApi().resolve_host(host);
}
