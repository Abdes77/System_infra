// staffAuthRouter(): the only way an outside request reaches the staff sign-in library. A request
// is passed on only when its method and its exact path below STAFF_AUTH_BASE_PATH are in
// STAFF_AUTH_ALLOWED; every other request answers 404 without reaching the library. The passkey
// routes that work inside a session (docs/design/part-05.md 2.14 and 4.7) are gated here too,
// before the library: without a session the admin API accepts (one marked as having passed the
// second factor or a passkey) they answer 401, so a staff member half-way through enrolling an
// authenticator cannot add a passkey instead; adding or removing a passkey also needs a session
// signed in no more than 15 minutes ago (403 `SIGNIN_REQUIRED`, reason `fresh`). A registration
// body naming `createSession` is refused (400 `create_session_not_allowed`), as on the client
// instance.
import {
  STAFF_AUTH_ALLOWED,
  STAFF_AUTH_BASE_PATH,
  STAFF_PASSKEY_FRESH_ROUTES,
  STAFF_PASSKEY_FRESH_SECONDS,
  STAFF_PASSKEY_SESSION_ROUTES,
} from './allow-list.ts';
import { readMarkedStaffSession } from './session.ts';
import type { StaffAuth, StaffAuthRouter } from './types.ts';

const allowed: ReadonlySet<string> = new Set(STAFF_AUTH_ALLOWED);
const sessionRoutes: ReadonlySet<string> = new Set(STAFF_PASSKEY_SESSION_ROUTES);
const freshRoutes: ReadonlySet<string> = new Set(STAFF_PASSKEY_FRESH_ROUTES);

const json = (status: number, body: Record<string, unknown>): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const notFound = (): Response => json(404, { error: 'NOT_FOUND' });

/** `'<METHOD> <path>'` of a request below the base path, or null outside it. */
export function staffRouteOf(request: Request): string | null {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith(`${STAFF_AUTH_BASE_PATH}/`)) return null;
  return `${request.method.toUpperCase()} ${pathname.slice(STAFF_AUTH_BASE_PATH.length)}`;
}

/**
 * The refusal of a passkey route that needs a session, or null when the request may go on: 401
 * without a marked staff session, 403 when the route adds or removes a passkey and the session was
 * signed in more than 15 minutes ago.
 */
async function passkeyGate(route: string, request: Request, auth: StaffAuth) {
  if (!sessionRoutes.has(route)) return null;
  const found = await readMarkedStaffSession(request, auth);
  if (!found) {
    return json(401, {
      code: 'SECOND_FACTOR_REQUIRED',
      message: 'sign in with the authenticator code or a passkey first',
    });
  }
  if (!freshRoutes.has(route)) return null;
  const age = Date.now() - found.signedInAt.getTime();
  if (age <= STAFF_PASSKEY_FRESH_SECONDS * 1000) return null;
  return json(403, {
    code: 'SIGNIN_REQUIRED',
    reason: 'fresh',
    message: 'sign in again to add or remove a passkey',
  });
}

/** The route that stores a new staff passkey. */
const REGISTER_ROUTE = 'POST /passkey/verify-registration';

/**
 * The refusal of a passkey registration body that names `createSession` (T05S14a F4), or null: a
 * passkey is registered inside the staff member's own marked session, and the library's
 * `createSession` would make a second staff session without the second-factor mark. Read from a
 * copy of the body, so the library still reads the original. A body that is not a JSON object is
 * left to the library.
 */
async function registrationBodyGate(route: string, request: Request): Promise<Response | null> {
  if (route !== REGISTER_ROUTE) return null;
  let body: unknown;
  try {
    body = await request.clone().json();
  } catch {
    return null;
  }
  if (body === null || typeof body !== 'object' || !Object.hasOwn(body, 'createSession')) {
    return null;
  }
  return json(400, {
    code: 'create_session_not_allowed',
    message: 'registering a passkey creates no session',
  });
}

/** The router over one instance; `auth` is a function so the default one is built on first use. */
export function staffRouterOver(auth: () => StaffAuth): StaffAuthRouter {
  return {
    async fetch(request: Request) {
      const route = staffRouteOf(request);
      if (route === null || !allowed.has(route)) return notFound();
      const instance = auth();
      const refused =
        (await passkeyGate(route, request, instance)) ??
        (await registrationBodyGate(route, request));
      if (refused) return refused;
      return instance.handler(request);
    },
  };
}
