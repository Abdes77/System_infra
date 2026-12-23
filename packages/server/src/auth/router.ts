// authRouter(): the only way an outside request reaches the sign-in library
// (docs/contracts/tenancy.md §7.1, docs/design/part-05.md 4.4). A request is passed on only when
// (a) its method and its exact path below AUTH_BASE_PATH are in AUTH_ALLOWED, (b) the path is not
// in AUTH_PLATFORM_ONLY or the host is the platform address, and (c) the sign-in method the route
// belongs to (AUTH_ROUTE_METHOD) is switched on for the deployment (`deployedMethods()` with the
// instance's built list) and, on a tenant host, accepted by that tenant's effective policy. Every
// other request answers 404 without reaching the library. What passes all three is shown to the
// app's `beforeLibrary`, when it gave one, which may answer in the library's place. Paths are
// compared as sent: another letter case, a percent-encoded character or a trailing slash is
// another path, so never allowed.
import { SIGNIN_FIRST_FACTORS } from '@erp/api-contract';
import { normaliseHost } from '@erp/db';
import { platformAppHost } from '../domain.ts';
import {
  AUTH_ALLOWED,
  AUTH_BASE_PATH,
  AUTH_PLATFORM_ONLY,
  AUTH_ROUTE_METHOD,
  type AuthRoute,
} from './allow-list.ts';
import { depsOf, tenantOfHostFor } from './instance.ts';
import { deployedMethods } from './signin-methods.ts';
import { policyOf } from './signin-policy.ts';
import type { AuthRouter, ClientAuth } from './types.ts';

const allowed: ReadonlySet<string> = new Set(AUTH_ALLOWED);
const platformOnly: ReadonlySet<string> = new Set(AUTH_PLATFORM_ONLY);
const FIRST_FACTORS: readonly string[] = SIGNIN_FIRST_FACTORS;

const notFound = (): Response =>
  new Response(JSON.stringify({ error: 'NOT_FOUND' }), {
    status: 404,
    headers: { 'content-type': 'application/json' },
  });

/** `'<METHOD> <path>'` of a request below the base path, or null outside it. */
export function routeOf(request: Request): string | null {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith(`${AUTH_BASE_PATH}/`)) return null;
  return `${request.method.toUpperCase()} ${pathname.slice(AUTH_BASE_PATH.length)}`;
}

/**
 * Whether the request's hostname is the platform address `app.<APP_DOMAIN>` (any letter case, a
 * port, a trailing dot), with the instance's own fallback domain `localhost`.
 */
export function onPlatformAddress(request: Request): boolean {
  return normaliseHost(new URL(request.url).host) === platformAppHost('localhost');
}

/**
 * Condition (c) for an allowed route: true when it belongs to no method, or one of its methods is
 * switched on (`email-code` always is) and, on a tenant host, a first factor among those is in the
 * tenant's effective policy. A route of `totp` only needs `totp` switched on.
 */
async function methodOpen(route: string, request: Request, auth: ClientAuth): Promise<boolean> {
  const methods = AUTH_ROUTE_METHOD[route as AuthRoute];
  if (!methods) return true;
  const deps = depsOf(auth);
  const deployed = deployedMethods(process.env, deps.builtMethods);
  const on = methods.filter((m) => m === 'email-code' || deployed.includes(m));
  if (on.length === 0) return false;
  const first = on.filter((m) => FIRST_FACTORS.includes(m));
  if (first.length === 0) return true;
  // While no other first factor is switched on, every policy accepts the emailed code
  // (`effectivePolicy` keeps `email-code` plus the deployed first factors, never none): today's
  // code routes are decided without reading anything. The one exception, a stored policy of `sso`
  // alone, is left to the session hook, which refuses the session (`method_not_allowed`).
  if (first.every((m) => m === 'email-code') && !deployed.some((m) => FIRST_FACTORS.includes(m))) {
    return true;
  }
  if (onPlatformAddress(request)) return true;
  const tenantId = await tenantOfHostFor(auth)(new URL(request.url).host);
  if (tenantId === null) return true;
  const { policy } = await policyOf(tenantId, deps);
  return first.some((m) => policy.methods.includes(m));
}

/**
 * Asked with every request the router would pass on, and its route (`'<METHOD> <path>'`): its
 * answer is given instead of the library's, null lets the request on.
 */
export type BeforeLibrary = (request: Request, route: string) => Promise<Response | null>;

/** The router over one instance; `auth` is a function so the default one is built on first use. */
export function routerOver(auth: () => ClientAuth, beforeLibrary?: BeforeLibrary): AuthRouter {
  return {
    async fetch(request: Request) {
      const route = routeOf(request);
      if (route === null || !allowed.has(route)) return notFound();
      if (platformOnly.has(route) && !onPlatformAddress(request)) return notFound();
      const instance = auth();
      if (!(await methodOpen(route, request, instance))) return notFound();
      const answered = await beforeLibrary?.(request, route);
      if (answered) return answered;
      return instance.handler(request);
    },
  };
}
