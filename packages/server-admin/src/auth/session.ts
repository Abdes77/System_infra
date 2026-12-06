// getStaffSession(request): the staff session the admin API accepts (R21). Only a session of the
// staff instance (cookie `erp_admin.session_token`, signed with ADMIN_AUTH_SECRET, a row of
// `staff.session`) that is younger than 12 hours, passed the authenticator code in that same
// session, and belongs to a staff user with a role. A client-app session is none of these.
import type { StaffSession } from '../gate.ts';
import { STAFF_SESSION_SECONDS, secondFactorKey, staffInstanceOf } from './instance.ts';
import type { StaffAuth } from './types.ts';

/** The staff session of a request's cookie, or null; `auth` is the instance to ask. */
export async function readStaffSession(
  request: Request,
  auth: StaffAuth,
): Promise<StaffSession | null> {
  if (!request.headers.get('cookie')) return null;
  const instance = staffInstanceOf(auth);
  const headers = new Headers(request.headers);
  headers.set('host', new URL(request.url).host);
  const found = await instance.api.getSession({ headers, query: { disableRefresh: true } });
  if (!found) return null;
  const now = Date.now();
  const { session, user } = found as typeof found & {
    user: { roleKey?: string | null; banned?: boolean | null };
  };
  if (new Date(session.expiresAt).getTime() <= now) return null;
  if (new Date(session.createdAt).getTime() + STAFF_SESSION_SECONDS * 1000 <= now) return null;
  if (user.banned) return null;
  const roleKey = user.roleKey ?? '';
  if (roleKey === '') return null;
  const context = await instance.$context;
  const mark = await context.internalAdapter.findVerificationValue(secondFactorKey(session.id));
  if (!mark || mark.value !== user.id || new Date(mark.expiresAt).getTime() <= now) return null;
  return { staffId: user.id, roleKey, secondFactor: true };
}
