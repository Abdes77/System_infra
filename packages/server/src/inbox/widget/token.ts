// Website chat visitor tokens (docs/design/part-36.md 4.3; autobuild/SPEC.md QINB.30). A token is
// `<payload>.<signature>`, both base64url: the payload a small JSON object naming the session, the
// channel, the tenant and the expiry (24 hours), the signature an HMAC-SHA256 over it with a
// domain-separation prefix and the channel's own signing secret (sealed in the channel's secret
// box, `connection.ts`), compared in constant time. The token is the visitor's only credential; it
// names the session row, which is checked on every call (revoked, expired, channel, origin), so a
// token is cut off at once by revoking its row, and every token of a channel by a new secret.
//
// Ported from the owner's repository (`packages/channels/widget/src/token.ts`, see THIRD_PARTY.md):
// the claims name the tenant (`tid`) instead of the source's business and agency, the secret is
// the channel's instead of `WIDGET_SESSION_SECRET`, and `peekWidgetToken` (new) reads the ids of an
// unproven token for the one lookup of its channel.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Uuid } from '../channels/contract.ts';

const VERSION = 1;
/** The shortest signing secret a channel may have. */
export const WIDGET_SECRET_MIN_LENGTH = 32;
/** How long a token (and the session row it names) lives: 24 hours. */
export const WIDGET_TOKEN_TTL_SECONDS = 24 * 60 * 60;
/** The longest token text read. */
export const WIDGET_TOKEN_MAX_LENGTH = 2000;
// Keeps a widget signature from ever being valid as any other HMAC made with the secret.
const DOMAIN = 'erp-inbox-widget-session-v1\n';
const IP_DOMAIN = 'erp-inbox-widget-ip\n';
const BASE64URL = /^[A-Za-z0-9_-]+$/;

const Claims = z
  .object({
    v: z.literal(VERSION),
    /** `tenant.inbox_widget_sessions.id` */
    sid: Uuid,
    /** `tenant.inbox_channels.id` */
    cid: Uuid,
    /** The tenant. */
    tid: Uuid,
    /** Expiry, seconds since the epoch. */
    exp: z.number().int().positive(),
  })
  .strict();
export type WidgetTokenClaims = z.infer<typeof Claims>;

/** Throws when `secret` is shorter than `WIDGET_SECRET_MIN_LENGTH`. */
export function assertWidgetSecret(secret: string): void {
  if (typeof secret !== 'string' || secret.length < WIDGET_SECRET_MIN_LENGTH) {
    throw new Error(
      `widget signing secret must be at least ${WIDGET_SECRET_MIN_LENGTH} characters`,
    );
  }
}

function signature(secret: string, payload: string): Buffer {
  return createHmac('sha256', secret).update(DOMAIN).update(payload).digest();
}

/** A token for `claims`, signed with the channel's `secret`. */
export function signWidgetToken(secret: string, claims: Omit<WidgetTokenClaims, 'v'>): string {
  assertWidgetSecret(secret);
  const payload = Buffer.from(
    JSON.stringify({
      v: VERSION,
      sid: claims.sid,
      cid: claims.cid,
      tid: claims.tid,
      exp: claims.exp,
    }),
  ).toString('base64url');
  return `${payload}.${signature(secret, payload).toString('base64url')}`;
}

/** The two parts of a well-formed token, or null. */
function partsOf(token: unknown): [string, string] | null {
  if (typeof token !== 'string' || token.length === 0 || token.length > WIDGET_TOKEN_MAX_LENGTH) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, presented] = parts as [string, string];
  if (!BASE64URL.test(payload) || !BASE64URL.test(presented)) return null;
  return [payload, presented];
}

function claimsOf(payload: string): WidgetTokenClaims | null {
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const claims = Claims.safeParse(json);
  return claims.success ? claims.data : null;
}

/**
 * The claims of a genuine, unexpired token signed with `secret`; null for anything else (a
 * secret that is too short included). Never throws.
 */
export function verifyWidgetToken(
  secret: string,
  token: unknown,
  now: Date,
): WidgetTokenClaims | null {
  try {
    if (typeof secret !== 'string' || secret.length < WIDGET_SECRET_MIN_LENGTH) return null;
    const parts = partsOf(token);
    if (parts === null) return null;
    const [payload, presented] = parts;
    const expected = signature(secret, payload);
    const given = Buffer.from(presented, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const claims = claimsOf(payload);
    if (claims === null) return null;
    if (claims.exp * 1000 <= now.getTime()) return null;
    return claims;
  } catch {
    return null;
  }
}

/**
 * The tenant, channel and session an unproven token names, or null when it is not one. Read for
 * the one lookup of the channel whose secret then proves (or refuses) the token; nothing else
 * may be decided on it. Never throws.
 */
export function peekWidgetToken(
  token: unknown,
): Pick<WidgetTokenClaims, 'sid' | 'cid' | 'tid'> | null {
  try {
    const parts = partsOf(token);
    if (parts === null) return null;
    const claims = claimsOf(parts[0]);
    return claims === null ? null : { sid: claims.sid, cid: claims.cid, tid: claims.tid };
  } catch {
    return null;
  }
}

/**
 * A keyed hash of the visitor's network address, for the per-address limit. The address itself
 * is never stored.
 */
export function hashIp(secret: string, ip: string | null): string {
  return createHmac('sha256', secret)
    .update(IP_DOMAIN)
    .update(ip ?? 'unknown')
    .digest('base64url')
    .slice(0, 32);
}
