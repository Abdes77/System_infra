// Signatures of incoming calls to a workflow (docs/design/part-08.md 2.39). Ported from the owner's
// repository https://github.com/Abdes77/customer-support, branch `claude/autobuild`, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/integrations/src/webhook/sign.ts` (the
// owner's own code; THIRD_PARTY.md). The header
//
//   x-erp-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
//
// binds the body to the moment it was sent, so the receiver can refuse a replayed request:
// recompute the HMAC over the raw body it received, compare in constant time, and refuse a
// timestamp more than five minutes away from its clock. `verifyWebhookSignature` does exactly that
// and also returns the `v1` digest that matched, which the route keeps as the call's receipt (a
// second call with the same digest is a replay). The route answers every refusal with the same
// `404`, never the reason.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-erp-signature';
export const DEFAULT_TOLERANCE_SECONDS = 300;
/** The longest signature header read; a longer one is `malformed` without being parsed. */
export const MAX_SIGNATURE_HEADER = 2000;
const SECRET_PREFIX = 'whsec_';

/** A new signing secret: 32 random bytes, prefixed so it is recognisable when pasted. */
export function generateSigningSecret(): string {
  return `${SECRET_PREFIX}${randomBytes(32).toString('base64url')}`;
}

/** Last four characters, for a settings page ("whsec_…a1B2"). */
export function secretHint(secret: string): string {
  return `${SECRET_PREFIX}…${secret.slice(-4)}`;
}

function hmac(secret: string, timestamp: number, body: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`, 'utf8').digest('hex');
}

/** The signature header of `body` sent at `now`, signed with `secret`. */
export function signWebhookBody(secret: string, body: string, now: Date): string {
  const timestamp = Math.floor(now.getTime() / 1000);
  return `t=${timestamp},v1=${hmac(secret, timestamp, body)}`;
}

export type SignatureCheck =
  | { readonly ok: true; readonly timestamp: number; readonly digest: string }
  | { readonly ok: false; readonly reason: 'malformed' | 'mismatch' | 'expired' };

/**
 * Checks a signature header against the raw body. Several `v1=` values are accepted (a sender
 * rotating its secret may sign with both); `digest` is the one that matched, in lower-case hex.
 */
export function verifyWebhookSignature(
  secret: string,
  header: string | null,
  rawBody: string,
  now: Date,
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
): SignatureCheck {
  if (header === null || header.length > MAX_SIGNATURE_HEADER) {
    return { ok: false, reason: 'malformed' };
  }
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [key, value, ...rest] = part.trim().split('=');
    if (key === undefined || value === undefined || rest.length > 0) continue;
    if (key === 't' && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    if (key === 'v1' && /^[0-9a-f]{64}$/.test(value)) signatures.push(value);
  }
  if (timestamp === null || signatures.length === 0) return { ok: false, reason: 'malformed' };
  const expected = Buffer.from(hmac(secret, timestamp, rawBody), 'hex');
  const digest = signatures.find((signature) => {
    const given = Buffer.from(signature, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (digest === undefined) return { ok: false, reason: 'mismatch' };
  if (Math.abs(Math.floor(now.getTime() / 1000) - timestamp) > toleranceSeconds) {
    return { ok: false, reason: 'expired' };
  }
  return { ok: true, timestamp, digest };
}
