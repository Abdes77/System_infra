// The platform's one OAuth callback (autobuild/SPEC.md Q37.62, Q37.63): every vendor sends the
// browser back to `https://<platformAppHost()>/api/connections/oauth/callback`, whatever tenant
// started the flow (the state names the tenant). The host comes from the environment only
// (`APP_DOMAIN`, and `DEPLOY_MODE` for test hosting, through `platformAppHost`), never from a
// request, so no host header or input can steer where a vendor sends a code. TOAUS05 mounts the
// route at `OAUTH_CALLBACK_PATH`.
import { platformAppHost } from '../../domain.ts';

/** The path of the callback route on the app host. */
export const OAUTH_CALLBACK_PATH = '/api/connections/oauth/callback';

/** The redirect URI every authorize and token request names; null without an app host. */
export function oauthRedirectUri(): string | null {
  const host = platformAppHost();
  if (host === '') return null;
  return `https://${host}${OAUTH_CALLBACK_PATH}`;
}
