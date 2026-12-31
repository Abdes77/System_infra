// A first line in front of the open routes anyone can call (webhooks, the widget's session and
// config calls): a flood from one address is refused with `429` in memory, before the host
// stage, any database read and the route's handler. It is per process: on a serverless platform
// each instance counts on its own, so it bounds what one instance does; the database counters
// (the sign-in's `auth/rate-limit.ts`, F-03; the webhook endpoint's 120 calls a minute in
// `workflows/hooks.ts`) stay the deployment-wide limits. The fixed-window limiter is ported from
// the owner's repository (`packages/observability/src/limiter.ts`, see THIRD_PARTY.md).
import type { Context, MiddlewareHandler } from 'hono';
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
  /** What the next `hit` of `key` would answer, without counting it. */
  peek(key: string): { readonly allowed: boolean; readonly retryAfterSeconds: number };
  /** How many keys are tracked (bounded by `maxKeys`). */
  size(): number;
}

export interface MemoryRateLimiterOptions {
  /** Calls a key may make in one window. Default 120. */
  readonly max?: number;
  /** The length of a window. Default 60 s. */
  readonly windowSeconds?: number;
  /**
   * Keys tracked at most. Default 10,000. When a new key finds the map full, expired windows are
   * forgotten and then the oldest keys, down to 90% of this, so one scan serves many new keys.
   */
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

  // The map is cut to this size when a new key finds it full: a scan frees room for a tenth of
  // `maxKeys` new keys, so a flood of fresh keys scans once per that many instead of every call.
  const pruneTo = maxKeys - Math.max(1, Math.ceil(maxKeys / 10));

  function prune(current: number): void {
    for (const [key, entry] of windows) {
      if (entry.start + windowMs <= current) windows.delete(key);
    }
    // Still too many live windows: forget the oldest (a Map keeps insertion order), first those
    // still under the limit, so a flood of fresh keys does not wipe a refused key's count. A key at
    // the limit is refused by `peek` already, and never hit again (`failedAuthLimiter`).
    for (const [key, entry] of windows) {
      if (windows.size <= pruneTo) return;
      if (entry.count < max) windows.delete(key);
    }
    for (const key of windows.keys()) {
      if (windows.size <= pruneTo) return;
      windows.delete(key);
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
    peek(key) {
      const current = now();
      const start = Math.floor(current / windowMs) * windowMs;
      const entry = windows.get(key);
      return {
        allowed: entry?.start !== start || entry.count < max,
        retryAfterSeconds: Math.max(1, Math.ceil((start + windowMs - current) / 1000)),
      };
    },
    size: () => windows.size,
  };
}

/**
 * The part of a client address the limiter counts: an IPv6 address by its /64 prefix (one
 * subscriber holds the whole /64 and could take a fresh address per request), an IPv4-mapped
 * IPv6 address as its IPv4 address, and anything else unchanged.
 */
export function addressKey(address: string): string {
  let value = address.trim().toLowerCase();
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  const zone = value.indexOf('%');
  if (zone >= 0) value = value.slice(0, zone);
  const groups = ipv6Groups(value);
  if (groups === null) return address;
  const [g0, g1, g2, g3, g4, g5, g6 = 0, g7 = 0] = groups;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return [g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff].join('.');
  }
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(':')}::/64`;
}

/** The eight 16-bit groups of an IPv6 address in text form, or null when it is not one. */
function ipv6Groups(value: string): number[] | null {
  if (!value.includes(':') || !/^[0-9a-f:.]+$/.test(value)) return null;
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const groupsOf = (part: string, last: boolean): number[] | null => {
    if (part === '') return [];
    const out: number[] = [];
    const parts = part.split(':');
    for (const [index, group] of parts.entries()) {
      if (last && index === parts.length - 1 && group.includes('.')) {
        // A dotted IPv4 tail is two groups.
        const octets = group.split('.');
        if (octets.length !== 4 || !octets.every((octet) => /^\d{1,3}$/.test(octet))) return null;
        const [a = 0, b = 0, c = 0, d = 0] = octets.map(Number);
        if (a > 255 || b > 255 || c > 255 || d > 255) return null;
        out.push((a << 8) | b, (c << 8) | d);
      } else if (/^[0-9a-f]{1,4}$/.test(group)) {
        out.push(Number.parseInt(group, 16));
      } else {
        return null;
      }
    }
    return out;
  };
  if (halves.length === 1) {
    const all = groupsOf(value, true);
    return all !== null && all.length === 8 ? all : null;
  }
  const front = groupsOf(halves[0] ?? '', false);
  const back = groupsOf(halves[1] ?? '', true);
  if (front === null || back === null || front.length + back.length > 7) return null;
  return [...front, ...Array.from({ length: 8 - front.length - back.length }, () => 0), ...back];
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
  /** Calls under the prefix that are not counted here, as exact `<METHOD> <path>`. */
  except?: readonly string[];
  /** The clock; default `Date.now`. */
  now?: () => number;
}

/**
 * The open routes limited by default. The provider prefixes cannot know the tenant before the
 * database is read, so they count per address across tenants (docs/DECISIONS.md, track TOBX);
 * `/api/hooks/*` and `/api/sso/*` name their tenant by hostname and count per hostname too. The widget rows are
 * the source's `EDGE_LIMITS`; message polling is not limited here (many visitors share one NAT
 * address; the session token and the database counters bound it). `/api/pay/*` names its
 * tenant by hostname; each opening may call the payment provider. `/api/v1/*` bounds guessing at
 * API keys: it knows neither a raised `rate.tenant` nor `observe`. Two webhooks one sender posts to
 * for every tenant are left out: Meta's counts refused signatures (`SIGNED_ROUTE_LIMITS`), that of the
 * tenants' payments nothing (the reason stands there). A later open route adds its row here.
 */
export const OPEN_ROUTE_LIMITS: readonly OpenRouteLimit[] = [
  {
    route: '/api/inbox/hooks/*',
    windowSeconds: 60,
    max: 600,
    except: ['POST /api/inbox/hooks/meta'],
  },
  { route: '/api/schedule/hooks/*', windowSeconds: 60, max: 600 },
  {
    route: '/api/hooks/*',
    windowSeconds: 60,
    max: 600,
    keyByHost: true,
    except: ['POST /api/hooks/payments'],
  },
  { route: '/api/inbox/widget/session', windowSeconds: 60, max: 20 },
  { route: '/api/inbox/widget/config', windowSeconds: 60, max: 60 },
  { route: '/api/v1/*', windowSeconds: 60, max: 6000, keyByHost: true },
  { route: '/api/sso/*', windowSeconds: 60, max: 60, keyByHost: true },
  { route: '/api/pay/*', windowSeconds: 60, max: 60, keyByHost: true },
];

/**
 * The middleware of one limit, with a limiter of its own. The key is the client address and the
 * mounted route (and the hostname with `keyByHost`), never the request path: a varied path would
 * escape the count and fill the map. An IPv6 address counts by its /64 (`addressKey`). A request
 * without an address is not counted (only local runs and tests send none; the host always sets
 * one), as the sign-in limiter does (F-03). The key holds no body or tenant data, and nothing is
 * logged per request.
 */
export function routeLimiter(limit: OpenRouteLimit): MiddlewareHandler<AppEnv> {
  const limiter = createMemoryRateLimiter({
    max: limit.max,
    windowSeconds: limit.windowSeconds,
    ...(limit.maxKeys === undefined ? {} : { maxKeys: limit.maxKeys }),
    ...(limit.now ? { now: limit.now } : {}),
  });
  return async (c, next) => {
    if (limit.except?.includes(`${c.req.method} ${c.req.path}`)) return next();
    const ip = clientIp(c.req.raw);
    if (ip === null) return next();
    const address = addressKey(ip);
    const key =
      limit.keyByHost === true
        ? `${address}|${hostnameOf(c.req.raw)}|${limit.route}`
        : `${address}|${limit.route}`;
    const { allowed, retryAfterSeconds } = limiter.hit(key);
    if (!allowed) return tooManyRequests(c.get('requestId'), retryAfterSeconds);
    return next();
  };
}

/** The limit on the refused proofs of one address. */
export interface FailedAuthLimit {
  /** Refusals one address may get in a window. */
  max: number;
  windowSeconds: number;
  /** Counted per address and hostname. */
  keyByHost: boolean;
  /** The status that says the proof was refused; default `401`. */
  refusedStatus?: number;
  /** The clock; default `Date.now`. */
  now?: () => number;
  /** The answer past the limit, in the shape of the route. */
  refuse: (c: Context<AppEnv>, retryAfterSeconds: number) => Response;
}

/**
 * The middleware that stops an address guessing credentials: it counts only the refusals behind it
 * (`refusedStatus`), per address (`addressKey`) and, with `keyByHost`, hostname, and refuses every
 * request of an address that has used its `max` up, until the window ends. A request that is proven
 * is never counted. SCIM counts per hostname, because a cloud directory calls for many workspaces
 * from the same addresses. A request without an address is not counted, as in `routeLimiter`.
 */
export function failedAuthLimiter(limit: FailedAuthLimit): MiddlewareHandler<AppEnv> {
  const limiter = createMemoryRateLimiter({
    max: limit.max,
    windowSeconds: limit.windowSeconds,
    ...(limit.now ? { now: limit.now } : {}),
  });
  const refusedStatus = limit.refusedStatus ?? 401;
  return async (c, next) => {
    const ip = clientIp(c.req.raw);
    if (ip === null) return next();
    const address = addressKey(ip);
    const key = limit.keyByHost ? `${address}|${hostnameOf(c.req.raw)}` : address;
    const { allowed, retryAfterSeconds } = limiter.peek(key);
    if (!allowed) return limit.refuse(c, retryAfterSeconds);
    await next();
    if (c.res.status === refusedStatus) limiter.hit(key);
  };
}

/** Refused signatures one address gets in a minute on a route of `SIGNED_ROUTE_LIMITS`. */
export const SIGNATURE_FAILURES_PER_MINUTE = 60;

/** The limit on the refused signatures of one webhook, by its exact method and path. */
export interface SignedRouteLimit extends Omit<FailedAuthLimit, 'refuse'> {
  /** `<METHOD> <path>`. */
  call: string;
  /** The status by which the route refuses a signature, and nothing that was signed. */
  refusedStatus: number;
}

/**
 * A webhook one sender posts to for every tenant, from few addresses, checks the signature before
 * anything is read: a count of all calls would refuse signed events in a busy minute (finding
 * TADY-F8), so only refused signatures are counted. Only for a provider that proves an address
 * before it posts there, as Meta does with its handshake. Never for Stripe's two webhooks
 * (`/api/auth/stripe/webhook`, `/api/hooks/payments`): anybody can enter our address in a Stripe
 * account of their own, and Stripe then posts events signed with their secret from the addresses
 * ours come from. Any count of those would refuse our own events.
 */
export const SIGNED_ROUTE_LIMITS: readonly SignedRouteLimit[] = [
  {
    call: 'POST /api/inbox/hooks/meta',
    refusedStatus: 401,
    max: SIGNATURE_FAILURES_PER_MINUTE,
    windowSeconds: 60,
    keyByHost: false,
  },
];

/**
 * The middleware of `SIGNED_ROUTE_LIMITS`, a limiter per row. It is mounted before the stage that
 * limits the body, which reads a body sent without a length: an address past its limit is refused
 * with nothing of its body read.
 */
export function signedRouteLimiter(): MiddlewareHandler<AppEnv> {
  const limiters = new Map(
    SIGNED_ROUTE_LIMITS.map((limit) => [
      limit.call,
      failedAuthLimiter({
        ...limit,
        refuse: (c, seconds) => tooManyRequests(c.get('requestId'), seconds),
      }),
    ]),
  );
  return (c, next) => {
    const limiter = limiters.get(`${c.req.method} ${c.req.path}`);
    return limiter ? limiter(c, next) : next();
  };
}
