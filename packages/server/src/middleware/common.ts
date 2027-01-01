// The request-path pieces the member API (`createApp`) and the portal API share: request id,
// security headers, the origin check (F-08), the body limit (F-09) and the settings refusal. Each
// takes its own settings, so a second app uses it unchanged. This file imports nothing of the
// sign-in library, `auth/`, `billing/` or `procedures/`: the portal function never loads them
// (docs/design/part-20.md 4.2).
import { newId } from '@erp/db/id';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { domainSettingsResponse, type SettingsRefusal, settingsRefusal } from '../domain.ts';
import type { AppEnv } from './context.ts';
import { errorResponse, tooLarge } from './errors.ts';
import { hostnameOf } from './host.ts';

/** A request id the client may send: 8 to 64 word characters, dots or hyphens. */
const REQUEST_ID = /^[\w.-]{8,64}$/;

/** The request id of the member API: a valid sent `x-request-id`, else a fresh id. */
export function sentOrNewRequestId(c: Context<AppEnv>): string {
  const given = c.req.header('x-request-id');
  return given && REQUEST_ID.test(given) ? given : newId();
}

/** Gives the request its id (from `make`) and returns it as the `x-request-id` header. */
export function requestIdStage(
  make: (c: Context<AppEnv>) => string = sentOrNewRequestId,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const requestId = make(c);
    c.set('requestId', requestId);
    await next();
    c.res.headers.set('x-request-id', requestId);
  };
}

/** Headers every answer of an API carries unless a handler set them (F-07). */
export const SECURITY_HEADERS: readonly (readonly [string, string])[] = [
  ['x-content-type-options', 'nosniff'],
  ['x-frame-options', 'DENY'],
  ['referrer-policy', 'no-referrer'],
];

/** The security headers plus the `extra` pairs of one app; a header a handler set stays. */
export function securityHeadersStage(
  extra: readonly (readonly [string, string])[] = [],
): MiddlewareHandler<AppEnv> {
  const pairs = [...SECURITY_HEADERS, ...extra];
  return async (c, next) => {
    await next();
    for (const [name, value] of pairs) {
      if (!c.res.headers.has(name)) c.res.headers.set(name, value);
    }
  };
}

export const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Whether the `origin` of a request names another hostname than the request itself (F-08). */
export function foreignOrigin(origin: string, hostname: string): boolean {
  try {
    return new URL(origin).hostname.toLowerCase() !== hostname;
  } catch {
    return true;
  }
}

/**
 * The one route (`<method> <exact path>`) another site's page is meant to post to: the SAML answer
 * comes by a form of the identity provider's page, with its origin or `null`. What stands in for the
 * origin check there: the assertion is signed, it names the request in this browser's signed cookie,
 * and it is used once (../sso/saml.ts, ../sso/replay.ts).
 */
export const ORIGIN_EXEMPT_ROUTES: ReadonlySet<string> = new Set(['POST /api/sso/saml/acs']);

/**
 * State-changing calls started from another hostname are refused before anything runs (F-08); a
 * request without `origin` (Stripe, cron, tests) passes, and so does one to a route in `exempt`, each
 * an exact `<METHOD> <path>` that has a check of its own instead: `ORIGIN_EXEMPT_ROUTES` and the
 * website chat's calls (`app.ts`); none by default. Ports are ignored.
 */
export function originStage(exempt: ReadonlySet<string> = new Set()): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const origin = c.req.header('origin');
    if (
      origin !== undefined &&
      !SAFE_METHODS.has(c.req.method) &&
      !exempt.has(`${c.req.method} ${c.req.path}`) &&
      foreignOrigin(origin, hostnameOf(c.req.raw))
    ) {
      return errorResponse('FORBIDDEN', undefined, c.get('requestId'));
    }
    return next();
  };
}

/**
 * A procedure is called with `POST` and nothing else, its reads too: every other method is no address.
 * `originStage` lets the safe methods pass, and a browser sends no `origin` with them, so a procedure
 * that answered one could change something for a page of another site. Before any procedure and
 * the session. On `/api/rpc/*` of the client and the staff API; the portal
 * asks the same in front of its procedures (../portal/rpc.ts).
 */
export function procedureMethodStage(): MiddlewareHandler<AppEnv> {
  return async (c, next) =>
    c.req.method === 'POST' ? next() : errorResponse('NOT_FOUND', undefined, c.get('requestId'));
}

/**
 * No body of more than `maxSizeOf(method, path)` bytes is read (F-09); a longer one is answered
 * by `answer` (default `tooLarge`). One limiter is made per size.
 */
export function bodyLimitStage(
  maxSizeOf: (method: string, path: string) => number,
  answer: (c: Context<AppEnv>) => Response = (c) => tooLarge(c.get('requestId')),
): MiddlewareHandler<AppEnv> {
  const limiters = new Map<number, MiddlewareHandler<AppEnv>>();
  const limiterOf = (maxSize: number): MiddlewareHandler<AppEnv> => {
    let limiter = limiters.get(maxSize);
    if (!limiter) {
      limiter = bodyLimit({ maxSize, onError: answer });
      limiters.set(maxSize, limiter);
    }
    return limiter;
  };
  return (c, next) => limiterOf(maxSizeOf(c.req.method, c.req.path))(c, next);
}

/**
 * Settings unfit for production (`settingsRefusal`, and the app's own `extra` problem): the API
 * serves nothing, every route answers 503 and `/api/health` gives the reason. Read per request,
 * so the first request after a start with a bad setting is already refused. The problem is
 * logged once when the stage is made.
 */
export function settingsRefusalStage(
  extra?: () => SettingsRefusal | null,
): MiddlewareHandler<AppEnv> {
  const current = (): SettingsRefusal | null => settingsRefusal() ?? extra?.() ?? null;
  const refusal = current();
  if (refusal) console.error(`api: refusing to serve: ${refusal.problem}`);
  return async (c, next) => {
    const refused = current();
    if (refused !== null) return domainSettingsResponse(c.get('requestId'), refused.reason);
    return next();
  };
}
