// The portal's addresses (docs/design/part-20.md sections 2.3, 4.2 and 4.9). Every default portal
// host is `<label>.<PORTAL_DOMAIN>`, exactly one label, and maps to the workspace host
// `<label>.<tenant domain>` (`host.ts`). The address is derived, never stored. `PORTAL_DOMAIN` is
// read like the other domain settings (`domainOf` of `../domain.ts`): trimmed, lower case, no port,
// no trailing dot; unset or blank it is `portal.<tenant domain>` (`portal` is a reserved name, so
// no workspace takes that host). In production a set value must keep portal hosts apart from the
// platform's own addresses (`portalDomainProblem`). Nothing here imports the sign-in library,
// billing or the member procedures.
import { domainOf, HOSTNAME, refusalApplies, tenantDomain } from '../domain.ts';

/** The reason the portal API gives on `/api/health` and every route while `portalDomainProblem()` is not null. */
export const PORTAL_DOMAIN_INVALID = 'portal-domain-invalid';

/** One label of a hostname: letters, digits and hyphens (a punycode `xn--` label is one too). */
const LABEL = /^[a-z0-9-]{1,63}$/;

/** Whether `inner` is a name under `outer` (`a.b.c` is under `b.c`). */
const isUnder = (inner: string, outer: string): boolean => inner.endsWith(`.${outer}`);

/**
 * The domain the portal hosts live under: `PORTAL_DOMAIN` as domains are compared (trimmed, lower
 * case, no port, no trailing dot); unset or blank, `portal.<tenant domain>`; an empty string when
 * that is unset too.
 */
export function portalDomain(): string {
  const set = domainOf(process.env.PORTAL_DOMAIN);
  if (set !== '') return set;
  const tenant = tenantDomain();
  return tenant === '' ? '' : `portal.${tenant}`;
}

/**
 * Why `PORTAL_DOMAIN` is unfit for production, or null. Only where the production refusal of the
 * domain settings applies (`refusalApplies`), and only for a set value (the default lies under the
 * tenant domain, which `domainSettingsProblem` already checks): it must be a hostname, must not
 * equal `APP_DOMAIN` or the tenant domain, must not lie at or under `APP_DOMAIN` unless it lies
 * under the tenant domain, and neither `APP_DOMAIN` nor the tenant domain may lie under it (that
 * would make the platform's own domain a portal host). So a portal host is never one of the
 * platform's own addresses and never a workspace.
 */
export function portalDomainProblem(): string | null {
  if (!refusalApplies()) return null;
  const portal = domainOf(process.env.PORTAL_DOMAIN);
  if (portal === '') return null;
  if (!HOSTNAME.test(portal)) return 'PORTAL_DOMAIN is not a hostname';
  const app = domainOf(process.env.APP_DOMAIN);
  const tenant = tenantDomain();
  if (app !== '' && portal === app) return 'PORTAL_DOMAIN equals APP_DOMAIN';
  if (tenant !== '' && portal === tenant) return 'PORTAL_DOMAIN equals TENANT_DOMAIN';
  if (app !== '' && isUnder(portal, app) && !(tenant !== '' && isUnder(portal, tenant))) {
    return 'PORTAL_DOMAIN lies under APP_DOMAIN and not under TENANT_DOMAIN';
  }
  if ((app !== '' && isUnder(app, portal)) || (tenant !== '' && isUnder(tenant, portal))) {
    return 'APP_DOMAIN or TENANT_DOMAIN lies under PORTAL_DOMAIN';
  }
  return null;
}

/**
 * The portal label of a hostname, or null: lower case, a port and one trailing dot ignored, then
 * exactly one non-empty label of letters, digits and hyphens directly before `.<portalDomain()>`.
 * The portal domain itself, two labels, an empty label, two trailing dots, another domain, any
 * other character and an empty `portalDomain()` give null. A Unicode host reaches here as
 * punycode (WHATWG `URL`), an ordinary label.
 */
export function portalLabelOf(hostname: string): string | null {
  const domain = portalDomain();
  if (domain === '') return null;
  const name = hostname.trim().toLowerCase().replace(/:\d*$/, '').replace(/\.$/, '');
  if (!isUnder(name, domain)) return null;
  const label = name.slice(0, -(domain.length + 1));
  return LABEL.test(label) ? label : null;
}

/**
 * The default portal host of the workspace named `subdomain`: `<subdomain>.<portalDomain()>`.
 * Throws `TypeError` when `subdomain` is not one label, and `Error` when there is no portal domain.
 */
export function portalHostFor(subdomain: string): string {
  const label = subdomain.trim().toLowerCase();
  if (!LABEL.test(label)) throw new TypeError('portalHostFor: the subdomain must be one label');
  const domain = portalDomain();
  if (domain === '') throw new Error('portalHostFor: no portal domain is configured');
  return `${label}.${domain}`;
}

/** `:<port>` when `PORTAL_DOMAIN` carries a port (a local stack), else empty. */
function portalDomainPort(): string {
  const port = (process.env.PORTAL_DOMAIN ?? '').trim().match(/:(\d+)$/)?.[1];
  return port ? `:${port}` : '';
}

/**
 * The absolute address of `path` (it starts with a single `/`) on the portal of `subdomain`:
 * `http` when the portal domain is `localhost` or under it, else `https`; the port of
 * `PORTAL_DOMAIN` when it carries one.
 */
export function portalUrlFor(subdomain: string, path: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new TypeError('portalUrlFor: the path must start with a single "/"');
  }
  const host = portalHostFor(subdomain);
  const domain = portalDomain();
  const scheme = domain === 'localhost' || isUnder(domain, 'localhost') ? 'http' : 'https';
  return `${scheme}://${host}${portalDomainPort()}${path}`;
}
