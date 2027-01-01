// Which website a hostname means (track TWS1, docs/design/part-45.md 5; autobuild/SPEC.md Q45.106,
// Q45.114). A website has a free name `<name>.<SITES_DOMAIN>` and names of the tenant's own; both
// are active rows of `platform.site_domains`, read through `site_host` and kept 30 s per process; that
// a name is none is kept 5 s.
// The tenant comes from the hostname and from nothing else: a preview name (`__tenant`, `x-tenant`)
// never counts here. Whether the site may be shown is decided in serve.ts. Nothing here imports the
// sign-in library, billing or the member procedures.
import { platformApi, type SiteHostRow } from '@erp/db';
import { appDomain, domainOf, isHostname, refusalApplies, tenantDomain } from '../domain.ts';
import { onceAtATime, ttlCache } from '../middleware/cache.ts';
import { portalDomain } from '../portal/domain.ts';

/** How long a found name is kept in one process. */
export const SITE_HOST_TTL_MS = 30_000;

/** How long one process keeps that a name is no website's. An "off" never waits for it. */
export const NO_SITE_TTL_MS = 5_000;
/** And of how many names; the one kept longest goes first. */
export const NO_SITE_MAX = 1_000;

/** A website, and the name it was asked by (lower case, no port, no trailing dot). */
export interface SiteRef {
  tenantId: string;
  siteId: string;
  host: string;
}

/** What an active website name leads to. */
export interface SiteHost {
  site: SiteRef;
  /** The kind of the name asked: the site's free address, or a domain of the tenant's own. */
  kind: 'subdomain' | 'custom';
  /** The site's own domain verified first, else the name asked. */
  mainHost: string;
  /** The site's free address, or null. */
  freeHost: string | null;
  /** As old as the kept row: the gate asks the runtime whether a tenant is closed. */
  tenantStatus: string;
}

/** Whether `name` is `domain` or lies under it; an empty `domain` holds nothing. */
const atOrUnder = (name: string, domain: string): boolean =>
  domain !== '' && (name === domain || name.endsWith(`.${domain}`));

/** The domain the free addresses live under: `SITES_DOMAIN`, lower case, no port; '' when unset. */
export function sitesDomain(): string {
  return domainOf(process.env.SITES_DOMAIN);
}

/**
 * Why `SITES_DOMAIN` is unfit, or null. In every environment it must be set and be a hostname.
 * Where the production refusal of the domain settings applies (`refusalApplies`) it must also be
 * a domain apart: not equal to, under or above the domain of the app, the workspaces or the portals
 * (each as in force, defaults included). A local stack has `sites.localhost` under `localhost`.
 */
export function sitesDomainProblem(): string | null {
  const sites = sitesDomain();
  if (sites === '') return 'SITES_DOMAIN is not set';
  if (!isHostname(sites)) return 'SITES_DOMAIN is not a hostname';
  if (!refusalApplies()) return null;
  for (const [name, domain] of [
    ['APP_DOMAIN', appDomain()],
    ['TENANT_DOMAIN', tenantDomain()],
    ['PORTAL_DOMAIN', portalDomain()],
  ] as const) {
    if (sites === domain) return `SITES_DOMAIN equals ${name}`;
    if (atOrUnder(sites, domain)) return `SITES_DOMAIN lies under ${name}`;
    if (atOrUnder(domain, sites)) return `${name} lies under SITES_DOMAIN`;
  }
  return null;
}

/** Reads the site of an active name (normalised), or null. */
export type SiteHostRead = (hostname: string) => Promise<SiteHostRow | null>;

/** The website names of one cache. */
export interface SiteHostResolver {
  get(hostname: string): Promise<SiteHost | null>;
  /** The website of a name that is kept now, without asking; null: none is, or nobody knows. */
  kept?(hostname: string): SiteHost | null;
}

/** How many drops this process has made; a resolver that sees a new one starts afresh. */
let drops = 0;

/**
 * Forgets the website name `hostname` (any case, a port, a trailing dot) in every resolver of this
 * process, and that it was none; call it after a name is removed or became active. All kept names go,
 * not only this one: the site's other names hold the removed one as their `mainHost`. Other processes
 * keep both for at most `SITE_HOST_TTL_MS`, and that a name was none for `NO_SITE_TTL_MS`.
 */
export function dropSiteHost(hostname: string): void {
  if (isHostname(domainOf(hostname))) drops += 1;
}

/**
 * A resolver of website names with its own cache of 30 s on `now`. That a pending, unknown or removed
 * name is none is kept for 5 s and for `NO_SITE_MAX` names, so random ones fill no memory. What is no
 * hostname costs no database call. Names under the app's own domains are asked too (a local
 * stack has the sites under `localhost`); no workspace or portal name is a row of `site_domains`.
 * Who asks for a name while it is read waits for that answer, unless a drop came in between.
 * `read` defaults to `platformApi().site_host`.
 */
export function siteHostResolver(
  opts: { now?: () => number; read?: SiteHostRead } = {},
): SiteHostResolver {
  const now = opts.now ?? Date.now;
  const read: SiteHostRead = opts.read ?? ((hostname) => platformApi().site_host(hostname));
  const noSites = () => ttlCache<true>(NO_SITE_TTL_MS, now, NO_SITE_MAX);
  let cache = ttlCache<SiteHost>(SITE_HOST_TTL_MS, now);
  let none = noSites();
  // Joined for no longer than either answer is kept.
  const names = () => onceAtATime<SiteHost | null>(NO_SITE_TTL_MS, now);
  let once = names();
  let seen = drops;
  return {
    async get(hostname) {
      const name = domainOf(hostname);
      if (!isHostname(name)) return null;
      if (drops !== seen) {
        cache = ttlCache<SiteHost>(SITE_HOST_TTL_MS, now);
        none = noSites();
        once = names();
        seen = drops;
      }
      const cached = cache.get(name);
      if (cached) return cached;
      if (none.get(name)) return null;
      return once(name, async () => {
        const before = drops;
        const asked = now();
        const row = await read(name);
        if (row === null) {
          // As below: from the question, and not when a drop overtook the read.
          if (drops === before) none.set(name, true, NO_SITE_TTL_MS - (now() - asked));
          return null;
        }
        const host: SiteHost = {
          site: { tenantId: row.tenantId, siteId: row.siteId, host: name },
          kind: row.kind,
          mainHost: row.mainHostname,
          freeHost: row.freeHostname,
          tenantStatus: row.tenantStatus,
        };
        // Not when a drop overtook the read: the row may be the one the removal deleted. The time runs
        // from the question, not from the answer: with the network's 60 s nothing is left over.
        if (drops === before) cache.set(name, host, SITE_HOST_TTL_MS - (now() - asked));
        return host;
      });
    },
    kept: (hostname) => (drops === seen ? (cache.get(domainOf(hostname)) ?? null) : null),
  };
}

/** The resolver of this process, shared by every gate that is given none. */
let processResolver: SiteHostResolver | undefined;
export const processSiteHosts = (): SiteHostResolver => {
  processResolver ??= siteHostResolver();
  return processResolver;
};

/** The website of a name this process asked for in the last 30 s, without asking; else null. */
export const keptSiteHost = (hostname: string): SiteHost | null =>
  processSiteHosts().kept?.(hostname) ?? null;

/**
 * The website of an active name, or null (kept 30 s, null 5 s). A closed tenant's
 * name is found, with `tenantStatus` `closed`. A database that does not answer throws.
 */
export function resolveSiteHost(hostname: string): Promise<SiteHost | null> {
  return processSiteHosts().get(hostname);
}

/**
 * Whether an address is one of our websites: at or under `SITES_DOMAIN` (whether a site has the name
 * or not), else an active name of any tenant. It throws when the database does not answer: the
 * caller then must not take the address for a stranger's.
 */
export async function isOwnSite(hostname: string): Promise<boolean> {
  if (atOrUnder(domainOf(hostname), sitesDomain())) return true;
  return (await resolveSiteHost(hostname)) !== null;
}
