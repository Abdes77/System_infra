// @erp/server/sites: the tenants' websites (track TWS1, docs/design/part-45.md). Which site a
// hostname means, whether it may be shown, the server of its pages (`app.ts`) and of the addresses
// under `/_s/` every site has (`routes.ts`, with the files of `assets.ts`), what its process
// answers before them (`health.ts`), its names (`domains.ts`), its pictures (`images.ts`), the one
// way to change it (`store.ts`), private links to a version (`preview.ts`), who its visitor is and
// whether the law wants him or her asked (`consent/`), and the seams other tracks use (`outcomes.ts`,
// `visitor.ts`, `pick.ts`, `loaders.ts`, `erase.ts`), all set in `register.ts`. It loads nothing of
// the member path (`auth/`, `billing/`, `procedures/`).
export { createSiteApp, type SiteApp } from './app.ts';
export { SITE_ASSET_FILES, type SiteAssets, siteAssets } from './assets.ts';
export {
  type SiteBuilder,
  type SiteBuildRequest,
  setSiteBuilder,
  siteBuilder,
} from './builder.ts';
export { type OnTakenBack, onTakenBack, takeBack } from './consent/back.ts';
export { forgetVisitorsOf } from './consent/forget.ts';
export { type OnConsent, onConsent } from './consent/given.ts';
export { asksHere } from './consent/here.ts';
export { consentRoutes } from './consent/routes.ts';
export { standingOf, visitorToken } from './consent/visitors.ts';
export {
  claimSiteSubdomain,
  releaseSiteSubdomain,
  SiteDomainMissingError,
  siteDomainRules,
  siteDomainsAvailable,
  siteDomainsOn,
} from './domains.ts';
export { type ErasePerson, eraseSitePerson, onSitePersonErased } from './erase.ts';
export {
  FOREIGN_SECRETS,
  foreignSecrets,
  type SentMessage,
  SITE_HEALTH_PATH,
  SITE_SECRETS,
  type SiteDatabase,
  type SiteHealth,
  siteEntry,
  unreadable,
} from './health.ts';
export { YES_HOLDS } from './holds.ts';
export {
  dropSiteHost,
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
  addSiteImage,
  dropStoredPicture,
  putSitePicture,
  SITE_IMAGE_KIND,
  type SiteImageSource,
  SitePictureError,
  type SitePictureErrorCode,
  type StoredFile,
  type StoredPicture,
  siteImage,
  siteImageIds,
  sitePictureOf,
} from './images.ts';
export { registerSiteLoader, type SiteLoader, siteLoader } from './loaders.ts';
export {
  addSiteMeasures,
  measured,
  type SiteCount,
  type SiteMeasures,
  siteMeasures,
} from './measures.ts';
export { LookFailedError, lookAtVersion } from './night-look.ts';
export {
  changeSiteOutcome,
  recordSiteOutcome,
  type SiteOutcome,
  type SiteOutcomeChange,
  SiteOutcomeError,
} from './outcomes.ts';
export { pickVersion, setVersionPicker, type VersionPicker } from './pick.ts';
export {
  assertPreviewable,
  endPreviews,
  makePreview,
  openPreview,
  PREVIEW_PATH,
  PREVIEW_TTL_MS,
  PREVIEWS_PER_SITE,
  previewUrl,
} from './preview.ts';
export { registerSites, siteSeamKeys } from './register.ts';
export { REPORT_ROUTES } from './report.ts';
export { type RiskFinding, riskFindings, type ShownPage, shownPages } from './risk.ts';
export { LOOK_UNFINISHED, siteHosts } from './risk-look.ts';
export { BASE_SITE_ROUTES } from './routes.ts';
export {
  aroundSite,
  createSiteGate,
  type GateAnswer,
  type LiveSite,
  type OpenSite,
  type ShownSite,
  SITE_POINTER_TTL_MS,
  SITE_RUNTIME_TTL_MS,
  SITE_SWITCH_TTL_MS,
  SITES_DOMAINS_FEATURE,
  type SiteGate,
  type SiteMode,
  type SiteRoute,
  siteMode,
} from './serve.ts';
export { SITES_MODULE, type UnpaidWebsite, unpaidWebsite } from './settings.ts';
export { passEveryLook } from './stand-in.ts';
export {
  approveVersion,
  changeSite,
  createSite,
  DECISIONS_PER_HOUR,
  flagVersion,
  giveFeedback,
  goBack,
  listSites,
  listVersions,
  type PointedVersion,
  pauseSite,
  type RiskCheck,
  readSite,
  renameSite,
  resumeSite,
  riskCheckSet,
  type SiteState,
  type SiteStatus,
  SiteStoreError,
  type SiteStoreErrorCode,
  type SiteSummary,
  type SiteVersionOrigin,
  type SiteVersionView,
  type SiteView,
  type SiteYes,
  type SiteYesPurpose,
  saveVersion,
  setRiskCheck,
  stopSite,
  VERSIONS_PAGE,
  WAITS_FOR_STAFF,
  withdrawApproval,
} from './store.ts';
export {
  type ClearVisitor,
  consentTakenBack,
  cutLanding,
  onConsentBack,
  type SiteVisitor,
  setVisitorNow,
  setVisitorReader,
  type VisitorTrace,
  visitorNow,
  visitorOf,
} from './visitor.ts';
export { visitsOfSites } from './visits/figures.ts';
export { type FoldedView, type OnVisitsFolded, onVisitsFolded } from './visits/folded.ts';
export { visitRoutes } from './visits/route.ts';
export {
  recordSiteStep,
  type SiteStep,
  type SiteStepKind,
  type SiteStepResult,
} from './visits/steps.ts';
