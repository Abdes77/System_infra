// The two hops that end a connection's OAuth authorization code flow (autobuild/SPEC.md Q37.63,
// Q37.66; the flow logic is ../connectors/oauth/callback.ts):
//
// - `GET /api/connections/oauth/callback` (`OAUTH_CALLBACK_PATH`): the vendor's one redirect URL,
//   on the app host. It peeks the state (nothing consumed) and sends the browser to the finish on
//   that state's tenant host; any other request is `400 {"code":"oauth_state_invalid"}`.
// - `GET /api/connections/oauth/finish` (`OAUTH_FINISH_PATH`): only on a workspace's own host
//   (its hostname alone names the tenant), never on the app host even under a preview tenant (else
//   `404`). The starter's session finishes the flow; the browser goes back to
//   `/settings/connections?oauth=ok` or `?oauth=failed&code=<code>` on this host, or with the same
//   parameters to the page whose key the start sealed into the state's box (`OAUTH_BACK_PATHS`,
//   Q58.112). From outside the workspace's network allow-list the session finishes nothing:
//   `403 NETWORK_NOT_ALLOWED`, the state left for a try from inside.
//
// Every answer of both is `cache-control: no-store` and `referrer-policy: no-referrer` (as the
// hand-off redemption) and echoes nothing of the request but, on the forward, the state and code
// the finish needs. Neither route logs its query string; a thrown error is logged only through
// `scrubError`.
import { isDbUnavailable } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import {
  finishOAuthFlow,
  OAUTH_SETTINGS_PATH,
  type OAuthBackPath,
  oauthForward,
  readOAuthQuery,
} from '../connectors/oauth/callback.ts';
import { OAUTH_CALLBACK_PATH, OAUTH_FINISH_PATH } from '../connectors/oauth/redirect.ts';
import { platformAppHost, resolveWorkspace } from '../domain.ts';
import { busySeconds } from '../middleware/busy.ts';
import {
  fail,
  internalError,
  serviceUnavailable,
  tenantBusyResponse,
} from '../middleware/errors.ts';
import {
  hostingRefusal,
  hostingRefusalResponse,
  logDatabaseMismatch,
} from '../middleware/hosting.ts';
import type { RouteModule } from './types.ts';

/** What an answer to an address with a code or a state in it carries (`./sso.ts` too). */
export const PRIVATE: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
};

function answer(status: number, headers: Record<string, string>, body: string | null): Response {
  return new Response(body, { status, headers: { ...PRIVATE, ...headers } });
}

/** An answer of the shared error forms, made private like every other answer here. */
export function privately(response: Response): Response {
  for (const [name, value] of Object.entries(PRIVATE)) response.headers.set(name, value);
  return response;
}

/** The one refusal of an unusable state: the same answer whatever was wrong. */
const invalidState = (): Response =>
  answer(
    400,
    { 'content-type': 'application/json' },
    JSON.stringify({ code: 'oauth_state_invalid' }),
  );

const redirect = (location: string): Response => answer(302, { location }, null);

/**
 * Back to a settings page of this host: `oauth=ok`, or `oauth=failed&code=<code>`. The page is the
 * connections' unless the outcome holds another.
 */
function backToSettings(
  code: string | null,
  page: typeof OAUTH_SETTINGS_PATH | OAuthBackPath = OAUTH_SETTINGS_PATH,
): Response {
  const params = new URLSearchParams();
  params.set('oauth', code === null ? 'ok' : 'failed');
  if (code !== null) params.set('code', code);
  return redirect(`${page}?${params.toString()}`);
}

export const oauthCallbackRoute: RouteModule = {
  name: 'oauth-callback',
  stage: 'host',
  mount(app) {
    app.get(OAUTH_CALLBACK_PATH, async (c) => {
      try {
        const query = readOAuthQuery(c.req.url);
        if (query === null) return invalidState();
        const location = await oauthForward(query);
        return location === null ? invalidState() : redirect(location);
      } catch (error) {
        console.error(`oauth callback: ${scrubError(error)}`);
        // Nothing was used up by the peek: whatever refuses for a while is answered as such, in the
        // order of the app's `onError`, and the same address works again shortly. The tenant's
        // database is read here for a query with an `auth_code` (its connector decides the name).
        const requestId = c.get('requestId');
        const busy = busySeconds(error);
        if (busy !== null) return privately(tenantBusyResponse(busy, requestId));
        if (hostingRefusal(error)) return privately(hostingRefusalResponse(requestId));
        logDatabaseMismatch(error);
        return privately(
          isDbUnavailable(error) ? serviceUnavailable(requestId) : internalError(requestId),
        );
      }
    });

    app.get(OAUTH_FINISH_PATH, async (c) => {
      const host = c.get('host');
      // Only a workspace's own host: never the app host, not even when a preview tenant (outside
      // production, tenancy.md §4.2) makes it answer for a workspace (F-32); and never a host that
      // answers for this tenant only through a preview tenant (the app host with a trailing dot,
      // another workspace's host), so the hostname alone must name the tenant.
      if (host.tenant === null || host.hostname === platformAppHost()) {
        return privately(fail(c, 'NOT_FOUND'));
      }
      try {
        const own = await resolveWorkspace(host.hostname);
        if (own === null || own.tenantId !== host.tenant.id) {
          return privately(fail(c, 'NOT_FOUND'));
        }
        const query = readOAuthQuery(c.req.url);
        if (query === null) return invalidState();
        const outcome = await finishOAuthFlow({
          request: c.req.raw,
          host,
          requestId: c.get('requestId'),
          query,
        });
        if (outcome.kind === 'invalid') return invalidState();
        if (outcome.kind === 'network') return privately(fail(c, 'NETWORK_NOT_ALLOWED'));
        return backToSettings(outcome.kind === 'ok' ? null : outcome.code, outcome.back);
      } catch (error) {
        console.error(`oauth finish: ${scrubError(error)}`);
        // Whatever threw, the box may not have been read: the default page.
        return backToSettings('oauth_error');
      }
    });
  },
};
