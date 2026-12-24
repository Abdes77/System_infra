// @erp/server/sites: the tenants' websites (track TWS1, docs/design/part-45.md). Which site a
// hostname means, whether it may be shown, and its names (`domains.ts`). It loads nothing of the member path (`auth/`,
// `billing/`, `procedures/`).
export {
  claimSiteSubdomain,
  releaseSiteSubdomain,
  SITE_DOMAINS_PER_SITE,
  SiteDomainMissingError,
  siteDomainRules,
  siteDomainsAvailable,
  siteDomainsOn,
} from './domains.ts';
export {
  dropSiteHost,
  isActiveSiteAddress,
  isOwnSite,
  resolveSiteHost,
  SITE_HOST_TTL_MS,
  type SiteHost,
  type SiteHostRead,
  type SiteHostResolver,
  type SiteRef,
  siteHostResolver,
  sitesDomain,
  sitesDomainProblem,
} from './host.ts';
export {
  createSiteGate,
  type GateAnswer,
  type LiveSite,
  type OpenSite,
  SITE_POINTER_TTL_MS,
  SITE_RUNTIME_TTL_MS,
  SITE_SWITCH_TTL_MS,
  SITES_DOMAINS_FEATURE,
  SITES_FEATURE,
  type SiteGate,
  siteMode,
} from './serve.ts';
