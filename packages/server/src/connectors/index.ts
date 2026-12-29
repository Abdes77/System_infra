// The connectors of packages/server (docs/design/part-08.md 4.2), for code inside this package:
// the registry with the built-in connectors registered, the server's own connector texts and the
// secret box.
import './types/index.ts';

export type { AccountHostPair, AccountHosts } from './account.ts';
export {
  CONNECTOR_BODY_MAX_BYTES,
  type ConnectorCallInput,
  type ConnectorCallResult,
  type ConnectorCallSource,
  callConnector,
  OAUTH_REFRESH_WITHIN_SECONDS,
  usableConnection,
} from './call.ts';
export {
  authorizeUrl,
  clientSecretValues,
  DEFAULT_LIFETIME_SECONDS,
  MAX_TOKEN_BYTES,
  OAUTH_MAX_RESPONSE_BYTES,
  OAUTH_TIMEOUT_MS,
  type OAuthClient,
  type OAuthRequest,
  type OAuthTokens,
  oauthClient,
  readTokenAnswer,
  revokeRequest,
  type TokenAnswer,
  type TokenAnswerContext,
  type TokenGrant,
  tokenRequest,
  vendorErrorCode,
} from './oauth/flow.ts';
export { challengeOf, isVerifierShape, newVerifier } from './oauth/pkce.ts';
export { OAUTH_CALLBACK_PATH, OAUTH_FINISH_PATH, oauthRedirectUri } from './oauth/redirect.ts';
export {
  CLIENT_CREDENTIALS_RETRY_MS,
  DEAD_TOKEN_CODES,
  REFRESH_CALL_LEASE_SECONDS,
  REFRESH_CALL_MARGIN_SECONDS,
  REFRESH_POLL_MS,
  REFRESH_WAIT_MS,
  type RefreshOptions,
  type RefreshResult,
  refreshConnection,
} from './oauth/refresh.ts';
export { type RevokeOutcome, revokeTokens } from './oauth/revoke.ts';
export {
  oauthStateOwner,
  type StartOAuthFlowInput,
  startOAuthFlow,
} from './oauth/start.ts';
export { isStateShape, newState, stateHash } from './oauth/state.ts';
// `openTokens` is not exported: only the refresh and revoke code of `oauth/` opens the tokens.
export {
  claimRefreshLease,
  ensureRefreshLease,
  markRefreshFailed,
  OAuthHostChangedError,
  OAuthLeaseLostError,
  type OAuthStatus,
  pauseRefresh,
  REFRESH_LEASE_SECONDS,
  REFRESH_PAUSE_SECONDS,
  readOAuthStatus,
  refreshLeaseRunning,
  releaseRefreshLease,
  type StoreTokensInput,
  storeTokens,
} from './oauth/store.ts';
export * from './registry.ts';
export * from './secret-box.ts';
export {
  boxOwner,
  ConnectionConflictError,
  ConnectionInputError,
  type ConnectionIssue,
  ConnectionNotFoundError,
  type ConnectionRow,
  type ConnectionSummary,
  type ConnectorCallSummary,
  type CreateConnectionInput,
  connectionPin,
  createConnection,
  listCalls,
  listConnections,
  MAX_SECRET_LENGTH,
  MAX_TESTS_PER_HOUR,
  readConnection,
  readConnectionByKey,
  recentTestCount,
  recordTest,
  removeConnection,
  type TestOutcome,
  type UpdateConnectionInput,
  updateConnection,
} from './store.ts';
export { connectorText } from './text.ts';
export { dayExists, instantMs, MAX_TITLE } from './types/calendar-inputs.ts';
export { CALENDLY_HOST, CALENDLY_WEBHOOK_EVENTS, calendly } from './types/calendly.ts';
export { googleAds } from './types/google-ads.ts';
export { GOOGLE_CALENDAR_HOST, googleCalendar } from './types/google-calendar.ts';
export { googleSocial } from './types/google-social.ts';
export {
  buildUrl,
  convertOutput,
  HTTP_AUTH,
  HTTP_METHODS,
  http,
  insideBase,
  readDeclared,
  readPointer,
} from './types/http.ts';
export { linkedinAds } from './types/linkedin-ads.ts';
export { linkedinSocial } from './types/linkedin-social.ts';
export { metaAds } from './types/meta-ads.ts';
export {
  HUMAN_AGENT_TAG,
  isMetaCdnHost,
  META_CDN_DOMAINS,
  metaMessaging,
  RESPONSE,
  SENDER_ACTIONS,
} from './types/meta-messaging.ts';
export { metaSocial } from './types/meta-social.ts';
export { microsoftAds } from './types/microsoft-ads.ts';
export {
  MICROSOFT_BOOKING_PROPERTY,
  MICROSOFT_GRAPH_HOST,
  microsoftCalendar,
} from './types/microsoft-calendar.ts';
export { isSlackWebhookPath, SLACK_HOST, slack } from './types/slack.ts';
export { tiktokAds } from './types/tiktok-ads.ts';
export {
  graphErrorDetail,
  META_MEDIA_MAX_BYTES,
  META_MEDIA_POLICY,
  readBody,
  WHATSAPP_MEDIA_HOST,
  whatsappCloud,
} from './types/whatsapp-cloud.ts';
export { configUse, connectionUses, defineConnectionUse, tableUse } from './uses.ts';
