// Items 4 and 5 of the request path: the session of the host-only cookie and membership.
// The session row carries the tenant it was issued for; a session whose tenant differs from the
// host's is refused with 401 before membership is looked at (tenancy.md §6.2). On the staff
// workspace's host (design part 19, 2.36) the session must also have been issued on that host. A
// session of the tenant from outside its network allow-list answers `NETWORK_NOT_ALLOWED`
// (`networkRefuses`, Q12.69), before anything more is said about the session. An
// enrolment-only session (`pending = 'second-factor'`, rule R-B of docs/design/part-05.md 2.10)
// reaches no procedure: every one answers `SIGNIN_REQUIRED` (`reason: 'second-factor'`), before
// membership.
import type { SigninRequiredData } from '@erp/api-contract';
import type { Actor } from '@erp/db';
import { type AuthSession, type ClientAuth, createAuth, getSession } from '../auth/index.ts';
import { networkRefuses } from '../network-policy.ts';
import type { HostInfo, UserInfo } from './context.ts';
import { runtimeReader } from './tenant-state.ts';

export type SessionOutcome =
  | { ok: true; session: AuthSession; user: UserInfo; actor: Actor }
  | { ok: false; status: 'UNAUTHENTICATED' | 'FORBIDDEN' }
  /** With the session, for a caller that must first know whether it still counts. */
  | { ok: false; status: 'NETWORK_NOT_ALLOWED'; session: AuthSession }
  | { ok: false; status: 'SIGNIN_REQUIRED'; data: SigninRequiredData };

interface MemberAnswer {
  members?: { user?: { name?: string | null; email?: string | null } }[];
}

const isRefusal = (error: unknown): boolean => {
  const e = error as { statusCode?: number; status?: string | number } | null;
  return e?.statusCode === 403 || e?.status === 'FORBIDDEN' || e?.status === 403;
};

/**
 * The user of a member of the tenant, or null when the user is not a member. Asked of the
 * sign-in library, which checks the cookie and the organization (its id is the tenant id).
 */
async function memberOf(
  auth: ClientAuth,
  request: Request,
  tenantId: string,
  userId: string,
): Promise<{ name: string; email: string } | null> {
  const headers = new Headers(request.headers);
  headers.set('host', new URL(request.url).host);
  const listMembers = auth.api.listMembers;
  if (!listMembers) throw new Error('the sign-in instance has no listMembers endpoint');
  try {
    const found = (await listMembers({
      headers,
      query: {
        organizationId: tenantId,
        limit: 1,
        filterField: 'userId',
        filterOperator: 'eq',
        filterValue: userId,
      },
    })) as MemberAnswer;
    const user = found.members?.[0]?.user;
    return user ? { name: user.name ?? '', email: user.email ?? '' } : null;
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}

/**
 * The session of a request for a host, and, on a tenant host, its membership of the tenant.
 * `features` are the tenant's features as the caller already read them, for the network
 * allow-list; a caller that gives none costs a read of the tenant's state, never the check.
 */
export async function authenticate(
  request: Request,
  host: HostInfo,
  requestId: string,
  auth?: ClientAuth,
  features?: readonly string[],
): Promise<SessionOutcome> {
  const instance = auth ?? createAuth();
  const session = await getSession(request, instance);
  if (!session) return { ok: false, status: 'UNAUTHENTICATED' };
  // The workspace host serves sessions issued there only: one of the tenant's own host (same
  // tenant), of app.<domain> or of another tenant is no session here. `hostname` is normalised
  // by the host stage, as the session hook normalised the session's host.
  if (host.workspace && session.host !== host.hostname) {
    return { ok: false, status: 'UNAUTHENTICATED' };
  }
  // Both are null on app.<domain>.
  if (session.tenantId !== (host.tenant?.id ?? null)) {
    return { ok: false, status: 'UNAUTHENTICATED' };
  }
  if (host.tenant) {
    const tenantId = host.tenant.id;
    const refused = await networkRefuses({
      tenantId,
      features: features ?? (await runtimeReader().get(tenantId))?.features ?? [],
      request,
      supportStaffId: session.supportStaffId,
    });
    if (refused) return { ok: false, status: 'NETWORK_NOT_ALLOWED', session };
  }
  // Rule R-B: only enrolment works in an enrolment-only session, and enrolment is no procedure.
  if (session.pending === 'second-factor') {
    return {
      ok: false,
      status: 'SIGNIN_REQUIRED',
      data: { reason: 'second-factor', secondFactor: true },
    };
  }
  let user: UserInfo = { id: session.userId, email: session.email, name: '' };
  if (host.tenant) {
    const member = await memberOf(instance, request, host.tenant.id, session.userId);
    if (!member) return { ok: false, status: 'FORBIDDEN' };
    user = { id: session.userId, email: member.email || session.email, name: member.name };
  }
  const actor: Actor = { userId: session.userId, staffId: session.supportStaffId, requestId };
  return { ok: true, session, user, actor };
}
