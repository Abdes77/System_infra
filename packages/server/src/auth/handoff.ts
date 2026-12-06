// The session a hand-off redemption creates on a tenant host (docs/contracts/tenancy.md §6.3):
// a normal session of the sign-in library for the user, with the tenant set, and the host-only
// cookie that carries it.
import { makeSignature } from 'better-auth/crypto';
import { createAuth } from './index.ts';
import { instanceOf } from './instance.ts';
import type { ClientAuth } from './types.ts';

export interface HandoffSession {
  sessionId: string;
  /** The value of a `Set-Cookie` header for the host the session was made for. */
  setCookie: string;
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
  const context = await instanceOf(auth ?? createAuth()).$context;
  const session = await context.internalAdapter.createSession(userId, false, {
    tenantId,
    handoffId,
  } as Record<string, unknown>);
  const cookie = context.authCookies.sessionToken;
  const signed = `${session.token}.${await makeSignature(session.token, context.secret)}`;
  const parts = [
    `${cookie.name}=${encodeURIComponent(signed)}`,
    `Path=${cookie.attributes.path ?? '/'}`,
    `Max-Age=${context.sessionConfig.expiresIn}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (cookie.attributes.secure) parts.push('Secure');
  return { sessionId: session.id, setCookie: parts.join('; ') };
}
