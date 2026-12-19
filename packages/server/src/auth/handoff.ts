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
  /** The redeeming hostname; the session hook stores it normalised (`auth.session.host`). */
  host: string | null;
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
  const made: HandoffSession = { sessionId: session.id, setCookie: parts.join('; ') };
  tokens.set(made, session.token);
  return made;
}

/** The token of each session this module made, for `deleteHandoffSession`; never handed out. */
const tokens = new WeakMap<HandoffSession, string>();

/**
 * Deletes a session `createHandoffSession` or `createSupportSession` made, through the sign-in
 * library (the redeem's late refusal, T12GS01: the cookie of it is then never sent).
 */
export async function deleteHandoffSession(made: HandoffSession, auth?: ClientAuth): Promise<void> {
  const token = tokens.get(made);
  if (token === undefined) throw new Error('deleteHandoffSession: not a session of this module');
  const context = await instanceOf(auth ?? createAuth()).$context;
  await context.internalAdapter.deleteSession(token);
  tokens.delete(made);
}

/**
 * A session for `userId` on the tenant, linked to the hand-off it came from and recording `host`,
 * the hostname that redeemed it. The cookie has no Domain attribute, so only that host receives
 * it.
 */
export async function createHandoffSession(
  userId: string,
  tenantId: string,
  handoffId: string,
  host: string | null,
  auth?: ClientAuth,
): Promise<HandoffSession> {
  return sessionFor(userId, { tenantId, handoffId, host }, auth);
}

/** The end of a support session that starts now: one hour later. */
export const supportSessionEnd = (now = Date.now()): Date =>
  new Date(now + SUPPORT_SESSION_SECONDS * 1000);

/**
 * The support sign-in of `staffId` as `userId` on the tenant: `support_staff_id` set and an expiry
 * one hour from now (or `expiresAt`, the end the caller recorded) that is never extended. `host`
 * is the hostname that redeemed the hand-off (the redeem route always gives it).
 */
export async function createSupportSession(
  userId: string,
  tenantId: string,
  handoffId: string,
  staffId: string,
  auth?: ClientAuth,
  expiresAt: Date = supportSessionEnd(),
  host: string | null = null,
): Promise<HandoffSession> {
  return sessionFor(
    userId,
    { tenantId, handoffId, host, supportStaffId: staffId, expiresAt },
    auth,
  );
}
