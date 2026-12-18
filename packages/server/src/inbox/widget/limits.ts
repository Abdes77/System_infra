// The limits of the website chat (autobuild/SPEC.md QINB.31): 10 new sessions an hour per client
// address and widget key, 30 messages a minute per session. Counted with the shared counters of
// the sign-in instances (`countRequest` of `auth/rate-limit.ts`, as `procedures/notifications.ts`
// counts its test calls), so every server instance shares them; the address is counted only as
// its keyed hash (`hashIp` of `token.ts`), never in clear.
//
// `clientIp` is ported from the owner's repository (`apps/web/src/server/widget/http.ts`, see
// THIRD_PARTY.md); the source's own counters (`server/limits.ts`, `usage_counters`) are not: the
// shared counters replace them (docs/DECISIONS.md, TINB2S09). The source's `CLIENT_IP_HEADER` is not
// ported: the client is the entry `TRUSTED_PROXY_HOPS` from the right of `x-forwarded-for`.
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

/** The most proxy hops `TRUSTED_PROXY_HOPS` may name. */
const MAX_HOPS = 10;

/**
 * `TRUSTED_PROXY_HOPS`: how many proxies of this deployment append to `x-forwarded-for`; 1 (the
 * host alone) when unset or not a whole number from 1 to 10.
 */
export function trustedProxyHops(env: Record<string, string | undefined> = process.env): number {
  const raw = (env.TRUSTED_PROXY_HOPS ?? '').trim();
  if (!/^\d{1,2}$/.test(raw)) return 1;
  const hops = Number(raw);
  return hops >= 1 && hops <= MAX_HOPS ? hops : 1;
}

/** What `clientIp` reads of a request: its headers. */
export interface HeaderSource {
  get(name: string): string | null;
}

/**
 * The visitor's address, for the per-address limit only. Entries of `x-forwarded-for` are
 * appended hop by hop, so only the last `trustedHops` were written by proxies of this deployment;
 * anything to their left is whatever the client sent, and a script could pick a fresh one per
 * request. The client is therefore the entry `trustedHops` from the right (1 behind the host
 * alone, which overwrites what the client sent; 2 behind a CDN that appends too). Too few entries
 * for the hops configured means the request did not come through the expected proxies: the
 * nearest entry is used, never one further left. Without the header, `x-real-ip`; else null.
 */
export function clientIp(
  headers: HeaderSource,
  options: { trustedHops?: number } = {},
): string | null {
  const nonEmpty = (value: string | null | undefined): string | null => {
    const trimmed = value?.trim();
    return trimmed === undefined || trimmed === '' ? null : trimmed;
  };
  const chain = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const hops = Math.max(1, options.trustedHops ?? trustedProxyHops());
  const forwarded = chain.length === 0 ? null : chain[Math.max(0, chain.length - hops)];
  const ip = nonEmpty(forwarded) ?? nonEmpty(headers.get('x-real-ip'));
  return ip === null ? null : ip.slice(0, 64);
}
