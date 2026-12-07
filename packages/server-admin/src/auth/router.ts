// staffAuthRouter(): the only way an outside request reaches the staff sign-in library. A request
// is passed on only when its method and its exact path below STAFF_AUTH_BASE_PATH are in
// STAFF_AUTH_ALLOWED; every other request answers 404 without reaching the library.
import { STAFF_AUTH_ALLOWED, STAFF_AUTH_BASE_PATH } from './allow-list.ts';
import type { StaffAuth, StaffAuthRouter } from './types.ts';

const allowed: ReadonlySet<string> = new Set(STAFF_AUTH_ALLOWED);

const notFound = (): Response =>
  new Response(JSON.stringify({ error: 'NOT_FOUND' }), {
    status: 404,
    headers: { 'content-type': 'application/json' },
  });

/** `'<METHOD> <path>'` of a request below the base path, or null outside it. */
export function staffRouteOf(request: Request): string | null {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith(`${STAFF_AUTH_BASE_PATH}/`)) return null;
  return `${request.method.toUpperCase()} ${pathname.slice(STAFF_AUTH_BASE_PATH.length)}`;
}

/** The router over one instance; `auth` is a function so the default one is built on first use. */
export function staffRouterOver(auth: () => StaffAuth): StaffAuthRouter {
  return {
    fetch(request: Request) {
      const route = staffRouteOf(request);
      if (route === null || !allowed.has(route)) return notFound();
      return auth().handler(request);
    },
  };
}
