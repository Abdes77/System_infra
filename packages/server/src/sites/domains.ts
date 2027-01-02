// The names of the tenants' websites (track TWS1, docs/design/part-45.md 4; autobuild/SPEC.md
// Q45.105), the third surface of `../custom-domains.ts`. A name of the tenant's own is a `custom`
// row of `platform.site_domains` on the hosting project `site`, requested, verified and removed by
// the functions of that module with `siteDomainsOn(siteId)`. Each site also has at most one free
// name `<label>.<SITES_DOMAIN>` (`claimSiteSubdomain`), which the wildcard of that domain on the
// hosting project serves already. The platform rows are reached only through
// `platform_api.site_domain_*`, which trust the caller with the tenant and the site id.
//
// Every rule on a name that changes hands (`../domain-proof.ts`) is that module's too: a website's
// name that another workspace held before, as any kind of name, needs the proof, and a website's
// name counts as held for the other kinds. A free name is held in the same table.
//
// The job `domain-recheck` gets the websites' path from `siteDomainRules` (`../cron.ts`): the same
// clock rules as for the other names, for every tenant that has one, with or without
// `sites.domains`; only the activation of a pending name needs the feature. Audit actions
// `site.domain.expire`, `site.domain.warn`, `site.domain.deactivate`; events with `scope: 'site'`.
import { randomBytes } from 'node:crypto';
import {
  type Actor,
  isReservedSubdomain,
  type ListedDomain,
  PlatformApiError,
  platformApi,
  type SiteDomain,
} from '@erp/db';
import { checkDomain, hostingAvailable, removeDomain } from '../adapters/hosting.ts';
import type { Budget } from '../cron.ts';
import {
  audit,
  type DomainJobHosting,
  type DomainJobPath,
  type DomainRules,
  type DomainSurface,
  recheckPendingDomains,
  runDomainRules,
} from '../custom-domains.ts';
import { appDomain, tenantDomain } from '../domain.ts';
import { holdName, hostnameHash } from '../domain-proof.ts';
import { portalDomain } from '../portal/domain.ts';
import { dropSiteHost, sitesDomain, sitesDomainProblem } from './host.ts';
import { SITES_DOMAINS_FEATURE } from './serve.ts';

/** How many names of the tenant's own one site may have; `site_domain_request` enforces it. */
export const SITE_DOMAINS_PER_SITE = 3;

const LABEL = 'site domains';
const OBJECT = 'site_domain';
const PROJECT = 'site';

/**
 * The websites' surface for one site: its `custom` names only. A name of another site, of the same
 * tenant too, and the free address are not found: none of them is listed, activated or removed.
 */
export function siteDomainsOn(siteId: string): DomainSurface {
  // The database gives ids in lower case.
  const site = siteId.toLowerCase();
  const ofSite = (all: SiteDomain[]): SiteDomain[] =>
    all.filter((d) => d.siteId === site && d.kind === 'custom');
  const surface: DomainSurface = {
    label: LABEL,
    platform: () => {
      const api = platformApi();
      const list = async (tenantId: string): Promise<ListedDomain[]> =>
        ofSite(await api.site_domain_list(tenantId));
      const has = async (tenantId: string, hostname: string): Promise<boolean> =>
        (await list(tenantId)).some((d) => d.hostname === hostname);
      return {
        list,
        request: async (tenantId, hostname) => {
          const all = await api.site_domain_request(tenantId, site, hostname, 'custom');
          const created = ofSite(all).find((d) => d.hostname === hostname);
          if (!created) throw new PlatformApiError('DOMAIN_NOT_FOUND');
          return created;
        },
        activate: async (tenantId, hostname) => {
          if (!(await has(tenantId, hostname))) return list(tenantId);
          try {
            const all = await api.site_domain_activate(tenantId, hostname);
            dropSiteHost(hostname);
            return ofSite(all);
          } catch (error) {
            if (error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND') {
              return list(tenantId);
            }
            throw error;
          }
        },
        withdraw: (tenantId, hostname) => api.site_domain_deactivate(tenantId, hostname),
        deactivate: async (tenantId, hostname) => {
          if (!(await has(tenantId, hostname))) throw new PlatformApiError('DOMAIN_NOT_FOUND');
          await api.site_domain_deactivate(tenantId, hostname);
        },
      };
    },
    project: PROJECT,
    feature: SITES_DOMAINS_FEATURE,
    object: OBJECT,
    actions: { request: 'site.domain.request', activate: 'site.domain.activate' },
    reserved: () => [appDomain(), tenantDomain(), portalDomain(), sitesDomain()],
    afterRemove: async (tenantId: string, actor: Actor, hostname: string) => {
      await audit(surface, tenantId, actor, 'site.domain.remove', hostname);
      dropSiteHost(hostname);
    },
  };
  return surface;
}

/** Whether websites' own names can be used: the site hosting project is (`hostingAvailable`). */
export const siteDomainsAvailable = (): boolean => hostingAvailable(PROJECT);

// ---------- the free address ----------

/**
 * There is no domain to give a free address under: `SITES_DOMAIN` is unset, no hostname, or in
 * production not a domain apart from the platform's other ones (`sitesDomainProblem`).
 */
export class SiteDomainMissingError extends Error {
  constructor(problem = 'SITES_DOMAIN is not set') {
    super(`sites: ${problem}`);
    this.name = 'SiteDomainMissingError';
  }
}

const LABEL_MIN = 3;
const LABEL_MAX = 40;
const FALLBACK_LABEL = 'site';

const cut = (label: string, length: number): string => label.slice(0, length).replace(/-+$/, '');

/**
 * A label of a company's or a site's name: lower case a to z, digits, single hyphens, 3 to 40
 * characters. Marks go before anything becomes a hyphen ("Müller" is `muller`); `site` when fewer
 * than 3 characters are left (a name of another script, for one).
 */
function labelOf(wanted: string): string {
  const plain = wanted
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const label = cut(plain, LABEL_MAX);
  return label.length < LABEL_MIN ? FALLBACK_LABEL : label;
}

const ended = (label: string, ending: string): string =>
  `${cut(label, LABEL_MAX - ending.length - 1)}-${ending}`;
const randomEnding = (): string => randomBytes(3).toString('hex');

/**
 * The labels tried, in order: the label, `-2` to `-5`, short random endings; last `site` with a
 * random ending, for a label whose every ending is reserved too (a reserved part such as `admin`).
 */
function* candidates(label: string): Generator<string> {
  yield label;
  for (let n = 2; n <= 5; n += 1) yield ended(label, String(n));
  for (let i = 0; i < 4; i += 1) yield ended(label, randomEnding());
  for (let i = 0; i < 8; i += 1) yield ended(FALLBACK_LABEL, randomEnding());
}

/**
 * Notes that the tenant has the free address of a site that was made: from now on no other tenant is
 * given it, also after this one is deleted (`../domain-proof.ts`, as a name of the tenant's own). When
 * that fails the site stands all the same, and the job `domain-notes` notes it within the hour.
 */
export async function holdSiteSubdomain(tenantId: string, hostname: string): Promise<void> {
  try {
    await holdName(tenantId, hostname);
  } catch (error) {
    console.error(
      'sites: a free address was not noted',
      error instanceof Error ? error.name : 'unknown',
    );
  }
}

/** The site's free address, or null. */
async function freeAddressOf(tenantId: string, siteId: string): Promise<string | null> {
  const site = siteId.toLowerCase();
  const all = await platformApi().site_domain_list(tenantId);
  return all.find((d) => d.siteId === site && d.kind === 'subdomain')?.hostname ?? null;
}

/**
 * Gives the site its free address `<label>.<SITES_DOMAIN>`, active at once, and returns the
 * hostname: the one it has already, else the first free one of `candidates`. Reserved names and
 * look-alikes (`isReservedSubdomain`) are skipped, and so is a name another tenant had before, one
 * deleted since included: unlike a name of its own, it has nothing to prove a free one by. The caller has checked that the site is the
 * tenant's. Throws `SiteDomainMissingError` without a fit `SITES_DOMAIN` (`sitesDomainProblem`): in
 * production a domain of the workspaces or the portals set there would give their names away.
 */
export async function claimSiteSubdomain(
  tenantId: string,
  siteId: string,
  wanted: string,
): Promise<string> {
  const problem = sitesDomainProblem();
  if (problem !== null) throw new SiteDomainMissingError(problem);
  const domain = sitesDomain();
  const existing = await freeAddressOf(tenantId, siteId);
  if (existing) return existing;
  const api = platformApi();
  for (const label of candidates(labelOf(wanted))) {
    if (isReservedSubdomain(label)) continue;
    const hostname = `${label}.${domain}`;
    if (await api.hostname_held_by_other(tenantId, hostnameHash(hostname))) continue;
    try {
      await api.site_domain_request(tenantId, siteId, hostname, 'subdomain');
      dropSiteHost(hostname);
      return hostname;
    } catch (error) {
      if (!(error instanceof PlatformApiError)) throw error;
      if (error.code === 'HOSTNAME_TAKEN' || error.code === 'RESERVED_HOSTNAME') continue;
      // Asked twice at once: the other call gave the site its address.
      if (error.code === 'TOO_MANY_DOMAINS') {
        const given = await freeAddressOf(tenantId, siteId);
        if (given) return given;
      }
      throw error;
    }
  }
  throw new PlatformApiError('HOSTNAME_TAKEN');
}

/**
 * Takes the site's free address back (a site that was not made after all); no address is no error.
 * No person removes it: it goes with the site's tenant.
 */
export async function releaseSiteSubdomain(tenantId: string, siteId: string): Promise<void> {
  const hostname = await freeAddressOf(tenantId, siteId);
  if (!hostname) return;
  try {
    await platformApi().site_domain_deactivate(tenantId, hostname);
  } catch (error) {
    if (!(error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND')) throw error;
  }
  dropSiteHost(hostname);
}

// ---------- the job's path ----------

/** What the websites' path needs from outside, replaced in tests. */
export interface SiteDomainRulesOptions {
  hosting?: DomainJobHosting;
}

/**
 * The websites' path of the job for one tenant: the clock rules on its `custom` names, whether it
 * has `sites.domains` or not (a name must not stay taken because a feature is off), then the
 * activation of its pending names that verify, each with its own site and only with the feature,
 * until the time of the call is over (`budget`).
 */
async function runSiteDomainRules(
  tenantId: string,
  now: Date,
  options: SiteDomainRulesOptions,
  budget?: Budget,
): Promise<unknown[]> {
  const api = platformApi();
  let pending = false;
  const path: DomainJobPath = {
    label: LABEL,
    object: OBJECT,
    actions: {
      expire: 'site.domain.expire',
      warn: 'site.domain.warn',
      deactivate: 'site.domain.deactivate',
    },
    scope: { scope: 'site' },
    due: async (id) => {
      const due = await api.site_domain_due(id);
      pending = due.some((d) => d.status === 'pending');
      return due;
    },
    checkRecord: (id, hostname, ok) => api.site_domain_check_record(id, hostname, ok),
    deactivate: (id, hostname) => api.site_domain_deactivate(id, hostname),
    hosting: options.hosting ?? {
      check: (hostname) => checkDomain(hostname, PROJECT),
      remove: (hostname) => removeDomain(hostname, PROJECT),
    },
    afterEnd: async (_tenantId, hostname) => dropSiteHost(hostname),
  };
  const { failures, expired } = await runDomainRules(tenantId, path, now);
  // Every pending name is among the due ones: without one, nothing is left to activate.
  if (!pending) return failures;
  const sites = new Set(
    (await api.site_domain_list(tenantId))
      .filter((d) => d.kind === 'custom' && d.status === 'pending' && !expired.has(d.hostname))
      .map((d) => d.siteId),
  );
  for (const siteId of sites) {
    if (budget?.expired()) break;
    await recheckPendingDomains(tenantId, expired, siteDomainsOn(siteId), budget);
  }
  return failures;
}

/** The paths `domainRecheckJob` runs for websites (`DomainJobOptions.more`). */
export const siteDomainRules = (options: SiteDomainRulesOptions = {}): readonly DomainRules[] => [
  (tenantId, now, budget) => runSiteDomainRules(tenantId, now, options, budget),
];
