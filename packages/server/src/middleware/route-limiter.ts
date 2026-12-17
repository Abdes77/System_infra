// A first line in front of the open routes anyone can call (webhooks, the widget's session and
// config calls): a flood from one address is refused with `429` in memory, before the host
// stage, any database read and the route's handler. It is per process: on a serverless platform
// each instance counts on its own, so it bounds what one instance does; the database counters
// (the sign-in's `auth/rate-limit.ts`, F-03; the webhook endpoint's 120 calls a minute in
// `workflows/hooks.ts`) stay the deployment-wide limits. The fixed-window limiter is ported from
// the owner's repository (`packages/observability/src/limiter.ts`, see THIRD_PARTY.md).
import type { MiddlewareHandler } from 'hono';
import { clientIp } from './client-ip.ts';
import type { AppEnv } from './context.ts';
import { tooManyRequests } from './errors.ts';
import { hostnameOf } from './host.ts';

export interface MemoryRateLimiter {
  /** Counts one request for `key`; `allowed` is false once the window's limit is passed. */
  hit(key: string): {
    readonly allowed: boolean;
    readonly count: number;
    readonly retryAfterSeconds: number;
  };
  /** How many keys are tracked (bounded by `maxKeys`). */
  size(): number;
}

export interface MemoryRateLimiterOptions {
  /** Calls a key may make in one window. Default 120. */
  readonly max?: number;
  /** The length of a window. Default 60 s. */
  readonly windowSeconds?: number;
  /** Expired windows are forgotten, then the oldest keys, once this many are tracked. Default 10,000. */
  readonly maxKeys?: number;
  readonly now?: () => number;
}

/** A fixed-window counter per key, held in this process's memory, with a bounded number of keys. */
export function createMemoryRateLimiter({
  max = 120,
  windowSeconds = 60,
  maxKeys = 10_000,
  now = Date.now,
}: MemoryRateLimiterOptions = {}): MemoryRateLimiter {
  const windowMs = windowSeconds * 1000;
  const windows = new Map<string, { start: number; count: number }>();

  function prune(current: number): void {
    for (const [key, entry] of windows) {
      if (entry.start + windowMs <= current) windows.delete(key);
    }
    // Still too many live windows: forget the oldest (a Map keeps insertion order).
    while (windows.size >= maxKeys) {
      const oldest = windows.keys().next();
      if (oldest.done === true) break;
      windows.delete(oldest.value);
    }
  }

  return {
    hit(key) {
      const current = now();
      const start = Math.floor(current / windowMs) * windowMs;
      let entry = windows.get(key);
      if (entry?.start !== start) {
        if (entry === undefined && windows.size >= maxKeys) prune(current);
        entry = { start, count: 0 };
        windows.delete(key);
        windows.set(key, entry);
      }
      entry.count += 1;
      return {
        allowed: entry.count <= max,
        count: entry.count,
        retryAfterSeconds: Math.max(1, Math.ceil((start + windowMs - current) / 1000)),
      };
    },
    size: () => windows.size,
  };
}

/** The limit of one open route prefix, per client address. */
export interface OpenRouteLimit {
  /** The Hono path the limiter is mounted on (`/api/hooks/*`); also part of the key. */
  route: string;
  windowSeconds: number;
  /** Calls one address may make in a window. */
  max: number;
  /** Keys tracked at most (default 10,000). */
  maxKeys?: number;
  /** Counted per address and hostname (the route names its tenant by hostname). */
  keyByHost?: boolean;
}

/**
 * The open routes limited by default. The provider prefixes cannot know the tenant before the
 * database is read, so they count per address across tenants (docs/DECISIONS.md, track TOBX);
 * `/api/hooks/*` names its tenant by hostname and counts per hostname too. The widget rows are
 * the source's `EDGE_LIMITS`; message polling is not limited here (many visitors share one NAT
 * address; the session token and the database counters bound it). A later open route adds its
 * row here.
 */
export const OPEN_ROUTE_LIMITS: readonly OpenRouteLimit[] = [
  { route: '/api/inbox/hooks/*', windowSeconds: 60, max: 600 },
  { route: '/api/schedule/hooks/*', windowSeconds: 60, max: 600 },
  { route: '/api/hooks/*', windowSeconds: 60, max: 600, keyByHost: true },
  { route: '/api/inbox/widget/session', windowSeconds: 60, max: 20 },
  { route: '/api/inbox/widget/config', windowSeconds: 60, max: 60 },
];

/**
 * The middleware of one limit, with a limiter of its own. The key is the client address and the
 * mounted route (and the hostname with `keyByHost`), never the request path: a varied path would
 * escape the count and fill the map. A request without an address is not counted (only local
 * runs and tests send none; the host always sets one), as the sign-in limiter does (F-03). The
 * key holds no body or tenant data, and nothing is logged per request.
 */
export function routeLimiter(limit: OpenRouteLimit): MiddlewareHandler<AppEnv> {
  const limiter = createMemoryRateLimiter({
    max: limit.max,
    windowSeconds: limit.windowSeconds,
    ...(limit.maxKeys === undefined ? {} : { maxKeys: limit.maxKeys }),
  });
  return async (c, next) => {
    const address = clientIp(c.req.raw);
    if (address === null) return next();
    const key =
      limit.keyByHost === true
        ? `${address}|${hostnameOf(c.req.raw)}|${limit.route}`
        : `${address}|${limit.route}`;
    const { allowed, retryAfterSeconds } = limiter.hit(key);
    if (!allowed) return tooManyRequests(c.get('requestId'), retryAfterSeconds);
    return next();
  };
}
