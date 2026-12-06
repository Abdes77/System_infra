// authRouter(): the only way an outside request reaches the sign-in library
// (docs/contracts/tenancy.md §7.1). A request is passed on only when its method and its exact
// path below AUTH_BASE_PATH are in AUTH_ALLOWED; every other request answers 404 without
// reaching the library.
import { AUTH_ALLOWED, AUTH_BASE_PATH } from './allow-list.ts';
import type { AuthRouter, ClientAuth } from './types.ts';

const allowed: ReadonlySet<string> = new Set(AUTH_ALLOWED);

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

/** The router over one instance; `auth` is a function so the default one is built on first use. */
export function routerOver(auth: () => ClientAuth): AuthRouter {
  return {
    fetch(request: Request) {
      const route = routeOf(request);
      if (route === null || !allowed.has(route)) return notFound();
      return auth().handler(request);
    },
  };
}
