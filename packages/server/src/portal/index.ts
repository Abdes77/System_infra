// @erp/server/portal: the portal API (docs/design/part-20.md 4.2). The hosting entry of the portal
// (T20AS05) imports this and nothing of the member API, so the sign-in library is never loaded.
export { createPortalApp, PORTAL_START_MIN_MS, type PortalAppDeps } from './app.ts';
export type {
  PortalContext,
  PortalEnv,
  PortalLinkInfo,
  PortalSubject,
  PortalUserInfo,
} from './context.ts';
export {
  PORTAL_DOMAIN_INVALID,
  portalDomain,
  portalDomainProblem,
  portalHostFor,
  portalLabelOf,
  portalUrlFor,
} from './domain.ts';
export {
  customPortalNameOf,
  dropPortalDomain,
  type PortalDomainRead,
  type PortalDomainResolver,
  portalDomainResolver,
  portalHostStage,
  resolvePortalHost,
} from './host.ts';
export { type PortalLinkRow, readPortalLink } from './link.ts';
export {
  linkPermissionsVersion,
  PORTAL_PROFILE_ACTION,
  PORTAL_USER_UPDATED_EVENT,
  portalFeaturesOf,
  portalPermissionsVersion,
  portalProcedures,
  portalRouter,
} from './procedures.ts';
export { PORTAL_LINK_HEADER, portalRateStage, portalRateSubject } from './rate.ts';
export {
  PORTAL_LOGO_PATH,
  type PortalRouteDeps,
  type PortalRouteModule,
  portalBootstrapRoute,
  portalHealthRoute,
  portalLogoRoute,
  portalRoutes,
} from './routes/index.ts';
export {
  CODE_INVALID,
  PORTAL_SIGNIN_START_PATH,
  PORTAL_SIGNIN_VERIFY_PATH,
  PORTAL_SIGNOUT_PATH,
  PORTAL_SIGNOUTS_PER_MINUTE,
  portalSignInStartRoute,
  portalSignInVerifyRoute,
  portalSignOutRoute,
} from './routes/signin.ts';
export { PORTAL_RPC_PREFIX, type PortalRpcDeps, portalImpl, portalRpcStage } from './rpc.ts';
export {
  expirePortalCookie,
  PORTAL_COOKIE,
  portalCookieName,
  readPortalSession,
  sessionHostOf,
  setPortalCookie,
} from './session.ts';
export {
  PORTAL_CODE_TRIES,
  PORTAL_CODE_TTL_S,
  PORTAL_CODES_PER_HOUR,
  PORTAL_TENANT_CODES_PER_HOUR,
  type StartSignInInput,
  type StartSignInResult,
  startSignIn,
  type VerifySignInInput,
  type VerifySignInResult,
  verifySignIn,
} from './signin.ts';
export {
  BOOTSTRAP_PATH,
  dropPortalSettings,
  PORTAL_DOMAINS_FEATURE,
  PORTAL_SETTINGS_TTL_MS,
  type PortalSettings,
  type PortalSettingsReader,
  type PortalStateDeps,
  portalSettingsReader,
  portalShutStage,
  portalStateStage,
  readPortalSettings,
} from './state.ts';
