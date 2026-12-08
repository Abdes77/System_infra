// The session a hand-off redemption creates on a tenant host (docs/contracts/tenancy.md §6.3):
// a normal session of the sign-in library for the user, with the tenant set, and the host-only
// cookie that carries it. A `support` hand-off (docs/ARCHITECTURE.md section 11) makes a session
// that also names the staff member and ends one hour after redemption; the library's refresh
// never extends it (the adapter keeps its expiry, `getSession` caps it at creation plus one hour).
import { makeSignature } from 'better-auth/crypto';
import { createAuth } from './index.ts';
import { instanceOf, SUPPORT_SESSION_SECONDS } from './instance.ts';
import type { ClientAuth } from './types.ts';

export interface HandoffSession {
  sessionId: string;
  /** The value of a `Set-Cookie` header for the host the session was made for. */
  setCookie: string;
}

interface SessionFields {
  tenantId: string;
  handoffId: string;
  supportStaffId?: string;
  expiresAt?: Date;
}

async function sessionFor(
  userId: string,
  fields: SessionFields,
  auth: ClientAuth | undefined,
): Promise<HandoffSession> {
  const context = await instanceOf(auth ?? createAuth()).$context;
  // With an expiry of its own, every given field is taken as it is (`overrideAll`).
  const session = await context.internalAdapter.createSession(
    userId,
    false,
    fields as unknown as Record<string, unknown>,
    fields.expiresAt !== undefined,
  );
  const cookie = context.authCookies.sessionToken;
  const signed = `${session.token}.${await makeSignature(session.token, context.secret)}`;
  const maxAge = fields.expiresAt
    ? Math.max(0, Math.floor((fields.expiresAt.getTime() - Date.now()) / 1000))
    : context.sessionConfig.expiresIn;
  const parts = [
    `${cookie.name}=${encodeURIComponent(signed)}`,
    `Path=${cookie.attributes.path ?? '/'}`,
    `Max-Age=${maxAge}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (cookie.attributes.secure) parts.push('Secure');
  return { sessionId: session.id, setCookie: parts.join('; ') };
}

/**
 * A session for `userId` on the tenant, linked to the hand-off it came from. The cookie has no
 * Domain attribute, so only the host that redeemed the hand-off receives it.
 */
export async function createHandoffSession(
  userId: string,
  tenantId: string,
  handoffId: string,
  auth?: ClientAuth,
): Promise<HandoffSession> {
  return sessionFor(userId, { tenantId, handoffId }, auth);
}

/** The end of a support session that starts now: one hour later. */
export const supportSessionEnd = (now = Date.now()): Date =>
  new Date(now + SUPPORT_SESSION_SECONDS * 1000);

/**
 * The support sign-in of `staffId` as `userId` on the tenant: `support_staff_id` set and an expiry
 * one hour from now (or `expiresAt`, the end the caller recorded) that is never extended.
 */
export async function createSupportSession(
  userId: string,
  tenantId: string,
  handoffId: string,
  staffId: string,
  auth?: ClientAuth,
  expiresAt: Date = supportSessionEnd(),
): Promise<HandoffSession> {
  return sessionFor(userId, { tenantId, handoffId, supportStaffId: staffId, expiresAt }, auth);
}
