// `GET /api/handoff/redeem?token=…` (docs/contracts/tenancy.md §6.3): the tenant host redeems a
// one-time hand-off and starts its own session. The token works once, for 60 seconds, and only on
// the host of the tenant it was issued for. Every refusal is the same `404`, so a caller learns
// nothing about which token exists; none of them sets a cookie or creates a session. A `support`
// hand-off (made by the staff API's `support.start`) opens a session as that user which names the
// staff member and ends one hour after redemption (docs/ARCHITECTURE.md section 11).
import { createHash } from 'node:crypto';
import { type Handoff, platformApi } from '@erp/db';
import type { Context } from 'hono';
import { createHandoffSession, createSupportSession, isMember } from '../auth/index.ts';
import type { AppEnv, TenantInfo } from '../middleware/context.ts';
import { fail } from '../middleware/errors.ts';
import type { RouteModule } from './types.ts';

/** 64 lower-case hex characters, as `handoff_create` issues them. */
const TOKEN = /^[0-9a-f]{64}$/;

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** The browser follows this and arrives signed in; the cookie belongs to this host only. */
function signedIn(setCookie: string, requestId: string): Response {
  const headers = new Headers({
    location: '/',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-request-id': requestId,
  });
  headers.append('set-cookie', setCookie);
  return new Response(null, { status: 302, headers });
}

/** A `self` hand-off: the user signs themselves in on this tenant's host. */
async function redeemSelf(
  c: Context<AppEnv>,
  tenant: TenantInfo,
  handoff: Handoff,
): Promise<Response> {
  // The hand-off was issued for another tenant: refused, the token is spent.
  if (handoff.tenantId !== tenant.id) return fail(c, 'NOT_FOUND');
  // A person removed since the hand-off was made gets no session.
  if (!(await isMember(tenant.id, handoff.userId))) return fail(c, 'FORBIDDEN');
  const session = await createHandoffSession(handoff.userId, tenant.id, handoff.id);
  return signedIn(session.setCookie, c.get('requestId'));
}

/**
 * A `support` hand-off: a staff member opens the workspace as one of its users. The session names
 * the staff member, so every change made in it is audited with both identities; the tenant's
 * members are not told.
 */
async function redeemSupport(
  c: Context<AppEnv>,
  tenant: TenantInfo,
  handoff: Handoff,
): Promise<Response> {
  // Issued for another tenant, or without a staff member: refused, the token is spent.
  if (handoff.tenantId !== tenant.id || !handoff.staffId) return fail(c, 'NOT_FOUND');
  // The user left the workspace since the hand-off was made: no session.
  if (!(await isMember(tenant.id, handoff.userId))) return fail(c, 'FORBIDDEN');
  const session = await createSupportSession(
    handoff.userId,
    tenant.id,
    handoff.id,
    handoff.staffId,
  );
  return signedIn(session.setCookie, c.get('requestId'));
}

export const handoffRoute: RouteModule = {
  name: 'handoff',
  stage: 'host',
  mount(app) {
    app.get('/api/handoff/redeem', async (c) => {
      const tenant = c.get('host').tenant;
      const token = c.req.query('token') ?? '';
      if (!tenant || !TOKEN.test(token)) return fail(c, 'NOT_FOUND');
      const handoff = await platformApi().handoff_redeem(sha256(token));
      if (!handoff) return fail(c, 'NOT_FOUND');
      if (handoff.kind === 'support') return redeemSupport(c, tenant, handoff);
      return redeemSelf(c, tenant, handoff);
    });
  },
};
