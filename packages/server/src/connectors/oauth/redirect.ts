// The platform's one OAuth callback (autobuild/SPEC.md Q37.62, Q37.63): every vendor sends the
// browser back to `https://<platformAppHost()>/api/connections/oauth/callback`, whatever tenant
// started the flow (the state names the tenant). The host comes from the environment only
// (`APP_DOMAIN`, and `DEPLOY_MODE` for test hosting, through `platformAppHost`), never from a
// request, so no host header or input can steer where a vendor sends a code. The callback route
// (`routes/oauth-callback.ts`) answers at `OAUTH_CALLBACK_PATH` and forwards the browser to
// `OAUTH_FINISH_PATH` on the tenant's own host, where the starter's session finishes the flow.
import { platformAppHost } from '../../domain.ts';

/** The path of the callback route on the app host. */
export const OAUTH_CALLBACK_PATH = '/api/connections/oauth/callback';

/** The path of the finish route on the tenant's host (the second hop, the starter's session). */
export const OAUTH_FINISH_PATH = '/api/connections/oauth/finish';

/** The redirect URI every authorize and token request names; null without an app host. */
export function oauthRedirectUri(): string | null {
  const host = platformAppHost();
  if (host === '') return null;
  return `https://${host}${OAUTH_CALLBACK_PATH}`;
}
