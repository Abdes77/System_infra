// The portal's host stage (docs/design/part-20.md sections 2.3, 2.23 and 4.2): a portal host
// `<label>.<portal domain>` finds its tenant exactly as the workspace host `<label>.<tenant
// domain>` does, through `resolveWorkspace` (the frozen `resolveTenant` plus the rule that a
// platform host of test hosting is never a workspace). Any other hostname is a custom portal name
// (T20E): an `active` row of `platform.portal_domains`, read through `portal_domain_resolve` and
// cached 30 s per process. A name at or under the platform's domains, a platform host and a
// workspace's own custom domain never find a tenant here, so a workspace host never reaches a
// tenant on the portal API. Nothing here imports the sign-in library, billing or the member
// procedures.
import { platformApi, type TenantRef } from '@erp/db';
import type { MiddlewareHandler } from 'hono';
import {
  appDomain,
  domainOf,
  isHostname,
  isPlatformHost,
  resolveWorkspace,
  tenantDomain,
} from '../domain.ts';
import { type TtlCache, ttlCache } from '../middleware/cache.ts';
import type { AppEnv, TenantInfo } from '../middleware/context.ts';
import { fail } from '../middleware/errors.ts';
import { hostnameOf, previewAllowed, previewTenantOf } from '../middleware/host.ts';
import { RUNTIME_TTL_MS } from '../middleware/runtime.ts';
import { refusedHere } from '../regions/guard.ts';
import { portalDomain, portalLabelOf } from './domain.ts';

/** Reads the tenant of an active portal name (normalised), or null. */
export type PortalDomainRead = (hostname: string) => Promise<TenantRef | null>;

/** The custom portal names of one cache: the tenant of a normalised name, or null. */
export interface PortalDomainResolver {
  get(hostname: string): Promise<TenantRef | null>;
}

/** Whether `name` is `domain` or lies under it; an empty `domain` holds nothing. */
const atOrUnder = (name: string, domain: string): boolean =>
  domain !== '' && (name === domain || name.endsWith(`.${domain}`));

/**
 * The name a custom portal name is looked up as, or null when it can never be one (no database
 * call): normalised as the label path does (trimmed, lower case, a port and one trailing dot
 * dropped); null when that is not a hostname (`isHostname`), lies at or under `portalDomain()`,
 * `tenantDomain()` or `appDomain()`, or is a platform host (`isPlatformHost`).
 */
export function customPortalNameOf(hostname: string): string | null {
  const name = domainOf(hostname);
  if (!isHostname(name)) return null;
  for (const domain of [portalDomain(), tenantDomain(), appDomain()]) {
    if (atOrUnder(name, domain)) return null;
  }
  if (isPlatformHost(name)) return null;
  return name;
}

/**
 * The caches of every resolver of this process, held weakly so a resolver that is gone takes its
 * cache with it.
 */
const caches = new Set<WeakRef<TtlCache<TenantRef>>>();

/**
 * How many drops this process has made. A read that a drop overtook keeps its answer out of the
 * cache: the row it read may be the one the removal deleted.
 */
let drops = 0;

/**
 * Forgets the custom portal name `hostname` (any case, a port, a trailing dot) in every resolver
 * of this process; the next request asks the database again. Call it after a name is removed.
 * Other processes keep the name for at most `RUNTIME_TTL_MS`.
 */
export function dropPortalDomain(hostname: string): void {
  drops += 1;
  const name = domainOf(hostname);
  for (const ref of caches) {
    const cache = ref.deref();
    if (cache === undefined) caches.delete(ref);
    else cache.delete(name);
  }
}

/**
 * A resolver of custom portal names with its own cache of `RUNTIME_TTL_MS` (30 s) on `now`,
 * registered for `dropPortalDomain`. Only found rows (an active name of an active or closed
 * tenant) are kept: a pending, unknown or removed name is asked again next time, so random names
 * fill no memory. `read` defaults to `platformApi().portal_domain_resolve`; a test passes its own
 * `read` and `now` instead of changing this module.
 */
export function portalDomainResolver(
  opts: { now?: () => number; read?: PortalDomainRead } = {},
): PortalDomainResolver {
  const cache = ttlCache<TenantRef>(RUNTIME_TTL_MS, opts.now);
  caches.add(new WeakRef(cache));
  const read: PortalDomainRead =
    opts.read ?? ((hostname) => platformApi().portal_domain_resolve(hostname));
  return {
    async get(hostname) {
      const name = domainOf(hostname);
      const cached = cache.get(name);
      if (cached) return cached;
      const seen = drops;
      const ref = await read(name);
      if (ref !== null && drops === seen) cache.set(name, ref);
      return ref;
    },
  };
}

/** The resolver of this process (one cache shared by every portal app of the process). */
let processResolver: PortalDomainResolver | undefined;
const processDomains = (): PortalDomainResolver => {
  processResolver ??= portalDomainResolver();
  return processResolver;
};

/**
 * The tenant of a portal host, or null. A portal label (`<label>.<portalDomain()>`): the answer for
 * `<label>.<tenant domain>`; `opts.previewTenant` replaces that host as `resolveTenant` rules (the
 * caller passes it only where it is allowed). Any other hostname: the custom path
 * (`customPortalNameOf`, then `opts.domains`, by default this process's cached resolver); the
 * preview name never applies there.
 */
export async function resolvePortalHost(
  hostname: string,
  opts: { previewTenant?: string; domains?: PortalDomainResolver } = {},
): Promise<TenantRef | null> {
  const label = portalLabelOf(hostname);
  if (label === null) {
    const name = customPortalNameOf(hostname);
    if (name === null) return null;
    return (opts.domains ?? processDomains()).get(name);
  }
  const domain = tenantDomain();
  if (domain === '') return null;
  return resolveWorkspace(
    `${label}.${domain}`,
    opts.previewTenant ? { previewTenant: opts.previewTenant } : {},
  );
}

/** The first label of a custom portal name: its `subdomain`, as the member API's `subdomainOf`. */
const firstLabelOf = (hostname: string): string => {
  const name = domainOf(hostname);
  return name.split('.')[0] ?? name;
};

/**
 * Item 3 of the portal's request path: the hostname decides the tenant. On a portal label the
 * preview name (`__tenant`, `x-tenant`) counts only under `previewAllowed()`, as on the member API;
 * on a custom portal name never. An unknown host, a tenant that is not `active` or one that another
 * region's deployment serves (`refusedHere`): `404 NOT_FOUND`.
 * `deps.domains` replaces this process's resolver of custom names (tests).
 */
export function portalHostStage(
  deps: { domains?: PortalDomainResolver } = {},
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const hostname = hostnameOf(c.req.raw);
    const label = portalLabelOf(hostname);
    const previewTenant =
      label !== null && previewAllowed() ? previewTenantOf(c.req.raw) : undefined;
    const ref = await resolvePortalHost(hostname, {
      ...(previewTenant ? { previewTenant } : {}),
      ...(deps.domains ? { domains: deps.domains } : {}),
    });
    if (ref?.status !== 'active' || refusedHere(ref)) return fail(c, 'NOT_FOUND');
    const subdomain =
      label === null
        ? firstLabelOf(hostname)
        : previewTenant !== undefined
          ? previewTenant.toLowerCase()
          : label;
    const tenant: TenantInfo = {
      id: ref.tenantId,
      name: ref.name,
      subdomain,
      host: hostname,
      databaseId: ref.databaseId,
      region: ref.region,
      branding: ref.branding,
    };
    c.set('host', { hostname, scope: 'tenant', tenant, workspace: false });
    return next();
  };
}
