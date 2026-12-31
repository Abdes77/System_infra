// The limits of the website chat (autobuild/SPEC.md QINB.31): 10 new sessions an hour per client
// address and widget key, 30 messages a minute per session. Counted with the shared counters of
// the sign-in instances (`countRequest` of `auth/rate-limit.ts`, as `procedures/notifications.ts`
// counts its test calls), so every server instance shares them; the address is counted only as
// its keyed hash (`hashIp` of `token.ts`), never in clear. The address is the request path's own
// (`clientIp` of `../../middleware/client-ip.ts`), never one the client wrote; a request without one
// (no proxy in front of the app: local runs and tests, the host always sets it) is not counted, so
// no bucket is shared by every visitor (review repair F-5).
//
// The source's own counters (`server/limits.ts`, `usage_counters`) are not ported: the shared
// counters replace them (docs/DECISIONS.md, TINB2S09). In front of them the open routes have a
// limit per address in this process's memory (`../../middleware/route-limiter.ts`).
import { authDb } from '@erp/db';
import { countRequest, type RateLimitDecision, type RateLimitRule } from '../../auth/rate-limit.ts';

/** New sessions per client address and widget key in an hour. */
export const WIDGET_SESSION_LIMIT: RateLimitRule = { window: 3600, max: 10 };
/** Messages per session in a minute. */
export const WIDGET_MESSAGE_LIMIT: RateLimitRule = { window: 60, max: 30 };

/** Counts one new session of the address (its keyed hash) on the widget `key`. */
export function countWidgetSession(key: string, ipHash: string): Promise<RateLimitDecision> {
  return countRequest(
    authDb(),
    'auth',
    `inbox-widget-session:${key}:${ipHash}`,
    WIDGET_SESSION_LIMIT,
  );
}

/** Counts one message of the session. */
export function countWidgetMessage(
  tenantId: string,
  sessionId: string,
): Promise<RateLimitDecision> {
  return countRequest(
    authDb(),
    'auth',
    `inbox-widget-message:${tenantId}:${sessionId}`,
    WIDGET_MESSAGE_LIMIT,
  );
}
