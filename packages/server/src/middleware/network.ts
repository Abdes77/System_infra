// The network allow-list on `/api/auth/*` (Q12.69): asked by the auth router after its own three
// conditions and before the sign-in library, so a route it answers with 404 stays 404 from every
// address, and from outside no credential is checked, no code spent and no user made. The
// decision itself is `networkRefuses`.
import { ERRORS } from '@erp/api-contract';
import type { AuthRoute } from '../auth/allow-list.ts';
import { type ClientAuth, createAuth, getSession } from '../auth/index.ts';
import { tenantOfHostFor } from '../auth/instance.ts';
import type { BeforeLibrary } from '../auth/router.ts';
import { networkRefuses } from '../network-policy.ts';
import type { HostInfo } from './context.ts';
import { previewAllowed, previewTenantOf } from './host.ts';
import type { RuntimeReader } from './runtime.ts';

/** Never checked: leaving is always allowed, and Stripe's events carry no session. */
const PASSES: ReadonlySet<string> = new Set<AuthRoute>(['POST /sign-out', 'POST /stripe/webhook']);

/** The routes that sign a person in: refused from outside whatever the cookie. */
const SIGNS_IN: ReadonlySet<string> = new Set<AuthRoute>([
  'POST /sign-in/email-otp',
  'POST /sign-in/email',
]);

/**
 * The second step of a sign-in, which has no session yet: refused from outside too, unless a
 * support session of the tenant asks (the library refuses that one itself).
 */
const SECOND_STEP: ReadonlySet<string> = new Set<AuthRoute>([
  'POST /two-factor/verify-totp',
  'POST /two-factor/verify-backup-code',
]);

/** The refusal in the shape of the sign-in library's errors. */
function refusal(): Response {
  const { status, message } = ERRORS.NETWORK_NOT_ALLOWED;
  return new Response(JSON.stringify({ code: 'NETWORK_NOT_ALLOWED', message }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export interface NetworkGateDeps {
  /** The app's tenant-state reader: features come from its cache. */
  runtime: RuntimeReader;
  auth?: ClientAuth | undefined;
}

/**
 * The tenant a session of this request belongs to: the host's. A preview tenant (outside
 * production) only replaces the host for the API; the library reads the hostname alone, so then
 * the hostname is asked as the library asks it.
 */
async function tenantIdOf(request: Request, host: HostInfo, auth: ClientAuth) {
  if (!host.workspace && previewAllowed() && previewTenantOf(request) !== undefined) {
    return tenantOfHostFor(auth)(new URL(request.url).host);
  }
  return host.tenant?.id ?? null;
}

interface HeldSession {
  tenantId?: string | null;
  supportStaffId?: string | null;
}

/**
 * The session of the request's cookie as the library's own routes would use it, or null. Not
 * `getSession`: that one hides a session the request path no longer accepts (too weak, past its
 * total limit), which the library would still work with, and it extends the session it finds.
 */
async function heldSession(request: Request, auth: ClientAuth): Promise<HeldSession | null> {
  if (!request.headers.has('cookie')) return null;
  const read = auth.api.getSession;
  if (!read) throw new Error('the sign-in instance has no getSession endpoint');
  const headers = new Headers(request.headers);
  headers.set('host', new URL(request.url).host);
  const found = (await read({ headers, query: { disableRefresh: true } })) as {
    session: HeldSession;
  } | null;
  return found?.session ?? null;
}

/** The `beforeLibrary` of the auth router for one request's host; null lets the request on. */
export function networkGate(deps: NetworkGateDeps, host: HostInfo): BeforeLibrary {
  return async (request, route) => {
    if (PASSES.has(route)) return null;
    const auth = deps.auth ?? createAuth();
    const tenantId = await tenantIdOf(request, host, auth);
    if (tenantId === null) return null;
    const features = (await deps.runtime.get(tenantId))?.features ?? [];
    const refuses = (supportStaffId: string | null) =>
      networkRefuses({ tenantId, features, request, supportStaffId });

    // From inside, and without the feature or a list, no session is read.
    if (!(await refuses(null))) return null;
    if (SIGNS_IN.has(route)) return refusal();
    const held = await heldSession(request, auth);
    if (held?.tenantId === tenantId) {
      // Support is exempt while its hour lasts, which only `getSession` knows for certain.
      const live = held.supportStaffId ? await getSession(request, auth) : null;
      return (await refuses(live?.supportStaffId ?? null)) ? refusal() : null;
    }
    // No session of this tenant: the library answers as it does to anyone, but signs nobody in.
    return SECOND_STEP.has(route) ? refusal() : null;
  };
}
