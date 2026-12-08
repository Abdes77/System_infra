// Hostname to tenant (docs/contracts/tenancy.md §4.2): the one function that does it.
import type { ResolveTenantOptions, TenantRef } from './contract.ts';
import { platformApi } from './platform-api.ts';
import { isReservedSubdomain } from './reserved-subdomains.ts';

const normalise = (hostname: string): string =>
  hostname.trim().toLowerCase().replace(/:\d*$/, '').replace(/\.$/, '');

/**
 * Preview names are honoured only when APP_ENV is set and is not `production`. Case and
 * surrounding spaces do not count, so a value such as `Production` stays production.
 */
function previewAllowed(): boolean {
  const env = (process.env.APP_ENV ?? '').trim().toLowerCase();
  return env !== '' && env !== 'production';
}

/** The label directly under the domain is a reserved name or a look-alike (tenancy.md §3). */
function isReserved(host: string, domain: string | undefined): boolean {
  if (!domain || !host.endsWith(`.${domain}`)) return false;
  const labels = host.slice(0, -(domain.length + 1)).split('.');
  return isReservedSubdomain(labels[labels.length - 1] ?? '');
}

/** Hostname to tenant through `platform_api.resolve_host`; null when there is none. */
export async function resolveTenant(
  hostname: string,
  opts: ResolveTenantOptions = {},
): Promise<TenantRef | null> {
  const domain = process.env.APP_DOMAIN ? normalise(process.env.APP_DOMAIN) : undefined;
  let host = normalise(hostname);
  if (opts.previewTenant && previewAllowed()) {
    if (!domain) throw new Error('resolveTenant: APP_DOMAIN is not set');
    host = `${opts.previewTenant.trim().toLowerCase()}.${domain}`;
  }
  if (!host || isReserved(host, domain)) return null;
  return platformApi().resolve_host(host);
}
