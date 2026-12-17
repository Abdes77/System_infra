// The proof of every Meta webhook (WhatsApp, Messenger, Instagram; docs/design/part-36.md D5;
// autobuild/SPEC.md QINB.22). Ported from the owner's repository
// (`packages/channels/meta/src/signature.ts`, see THIRD_PARTY.md):
//
// - The subscription handshake: `GET ?hub.mode=subscribe&hub.verify_token=…&hub.challenge=…`.
//   When the token equals `META_WEBHOOK_VERIFY_TOKEN` (compared in constant time) the answer is
//   200 with the challenge as its body; anything else is refused.
// - Event delivery: `POST` with `X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of the body, keyed
//   with META_APP_SECRET>`. The HMAC is computed over the exact bytes received, never over
//   re-serialized JSON, and compared in constant time. Without an app secret every POST is
//   refused; without a verify token every handshake is.
//
// Meta sends no timestamp, so a captured request could be replayed; that is harmless because a
// message is stored once per provider message id and statuses only move forward.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { WebhookRequest, WebhookVerification } from '../channels/contract.ts';

export const META_SIGNATURE_HEADER = 'x-hub-signature-256';

export interface MetaWebhookSecrets {
  /** The app secret (`META_APP_SECRET`); empty refuses every POST. */
  readonly appSecret: string;
  /** The verify token of the app's webhook settings (`META_WEBHOOK_VERIFY_TOKEN`); empty refuses every handshake. */
  readonly verifyToken: string;
}

/** The platform's Meta webhook secrets from the environment; an unset variable is empty. */
export function metaWebhookSecretsFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): MetaWebhookSecrets {
  return {
    appSecret: env['META_APP_SECRET'] ?? '',
    verifyToken: env['META_WEBHOOK_VERIFY_TOKEN'] ?? '',
  };
}

const digest = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest();

/**
 * Constant-time comparison of two strings of any length: both are hashed to 32 bytes first, so
 * neither the time nor an early return tells the expected value's length.
 */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

/** `sha256=` and the hex HMAC-SHA256 of the exact body bytes (a string counts as its UTF-8). */
export function metaSignature(appSecret: string, rawBody: string | Uint8Array): string {
  const hmac = createHmac('sha256', appSecret);
  if (typeof rawBody === 'string') hmac.update(rawBody, 'utf8');
  else hmac.update(rawBody);
  return `sha256=${hmac.digest('hex')}`;
}

const SIGNATURE = /^sha256=[0-9a-f]{64}$/;

/** Checks `X-Hub-Signature-256` against the exact body; false when the secret is empty. */
export function verifyMetaSignature(
  appSecret: string,
  rawBody: string | Uint8Array,
  header: string | undefined,
): boolean {
  if (header === undefined || appSecret.length === 0) return false;
  const presented = header.trim().toLowerCase();
  // A fixed shape first, so the comparison below is always of 32 bytes against 32 bytes.
  if (!SIGNATURE.test(presented)) return false;
  const given = Buffer.from(presented.slice('sha256='.length), 'hex');
  const expected = Buffer.from(metaSignature(appSecret, rawBody).slice('sha256='.length), 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** A challenge is echoed as plain text: anything but a short token is refused. */
const CHALLENGE = /^[A-Za-z0-9_.-]{1,200}$/;

/**
 * The `verifyWebhook` of every Meta channel adapter: the subscription handshake for GET, the
 * signature for POST. Never throws for a bad request.
 */
export function verifyMetaWebhook(
  request: WebhookRequest,
  secrets: MetaWebhookSecrets,
): WebhookVerification {
  if (request.method === 'GET') {
    const mode = request.query['hub.mode'];
    const token = request.query['hub.verify_token'];
    const challenge = request.query['hub.challenge'];
    if (mode !== 'subscribe' || token === undefined || challenge === undefined) {
      return { outcome: 'rejected', reason: 'not_a_subscription_handshake' };
    }
    // Both checks always run, so an empty configured token costs the same as a wrong one.
    const matches = safeEqual(token, secrets.verifyToken);
    if (secrets.verifyToken.length === 0 || !matches) {
      return { outcome: 'rejected', reason: 'verify_token_mismatch' };
    }
    if (!CHALLENGE.test(challenge)) return { outcome: 'rejected', reason: 'invalid_challenge' };
    return {
      outcome: 'challenge',
      status: 200,
      contentType: 'text/plain',
      body: challenge,
    };
  }
  if (
    !verifyMetaSignature(secrets.appSecret, request.rawBody, request.headers[META_SIGNATURE_HEADER])
  ) {
    return { outcome: 'rejected', reason: 'bad_signature' };
  }
  return { outcome: 'verified' };
}
