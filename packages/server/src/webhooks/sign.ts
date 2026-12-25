// The Standard Webhooks signature (design part 9, 3.2 and 4.3), for both directions: the calls
// the platform sends (`webhook-id`, `webhook-timestamp`, `webhook-signature`) and the email
// provider's incoming events, which are the same scheme under Svix's header names. The signature
// header holds one `v1,<base64 HMAC-SHA256 of "<id>.<timestamp>.<body>">` value per secret,
// joined by a space (two while a secret is being rotated); the HMAC key is the decoded base64
// after `whsec_`; a timestamp may be 5 minutes off.
//
// Nothing here logs, and no error carries a secret.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** The names of the three headers, in lower case. */
export interface SignatureHeaders {
  id: string;
  timestamp: string;
  signature: string;
}

export const WEBHOOK_HEADERS: SignatureHeaders = Object.freeze({
  id: 'webhook-id',
  timestamp: 'webhook-timestamp',
  signature: 'webhook-signature',
});

export const SVIX_HEADERS: SignatureHeaders = Object.freeze({
  id: 'svix-id',
  timestamp: 'svix-timestamp',
  signature: 'svix-signature',
});

const TOLERANCE_SECONDS = 5 * 60;
const MAX_ID_LENGTH = 256;
const MAX_SIGNATURE_HEADER_LENGTH = 4096;
const SECRET_PREFIX = 'whsec_';
const SECRET_BYTES = 32;

/** A new signing secret: `whsec_` and the standard base64 of 32 random bytes. */
export function newWebhookSecret(): string {
  return `${SECRET_PREFIX}${randomBytes(SECRET_BYTES).toString('base64')}`;
}

/** The HMAC key of a `whsec_<base64>` secret; null when it is empty or not base64. */
export function secretKey(secret: string): Buffer | null {
  const raw = secret.trim();
  const encoded = raw.startsWith(SECRET_PREFIX) ? raw.slice(SECRET_PREFIX.length) : raw;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
  const key = Buffer.from(encoded, 'base64');
  return key.length > 0 ? key : null;
}

function signature(key: Buffer, id: string, timestamp: string, body: string): string {
  const mac = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`, 'utf8').digest();
  return `v1,${mac.toString('base64')}`;
}

/** The value of a header by case-insensitive name; undefined unless it is a string. */
function header(headers: Record<string, string>, name: string): string | undefined {
  for (const [key, value] of Object.entries(headers ?? {})) {
    if (key.toLowerCase() === name) return typeof value === 'string' ? value : undefined;
  }
  return undefined;
}

/**
 * The value of the signature header: one signature per secret, in the order given. Throws when no
 * secret is given or one is unusable, so a call never leaves with fewer signatures than asked.
 * `timestamp` is in whole seconds and goes into the timestamp header as it is written here.
 */
export function signWebhook(
  secrets: readonly string[],
  id: string,
  timestamp: number,
  body: string,
): string {
  if (secrets.length === 0) throw new Error('webhooks: no signing secret');
  return secrets
    .map((secret) => {
      const key = secretKey(secret);
      if (!key) throw new Error('webhooks: the signing secret is not a whsec_ base64 key');
      return signature(key, id, String(timestamp), body);
    })
    .join(' ');
}

/**
 * True when one of the `v1` signatures of the signature header is the HMAC of the body under the
 * secret and the timestamp is within 5 minutes of `nowSeconds`. Never throws: a missing,
 * oversized or malformed header, or an unusable secret, is false.
 */
export function verifySignature(
  names: SignatureHeaders,
  secret: string | undefined,
  headers: Record<string, string>,
  body: string,
  nowSeconds: number,
): boolean {
  try {
    if (!secret || typeof body !== 'string' || !Number.isFinite(nowSeconds)) return false;
    const key = secretKey(secret);
    if (!key) return false;
    const id = header(headers, names.id);
    const timestamp = header(headers, names.timestamp);
    const signatures = header(headers, names.signature);
    if (!id || id.length > MAX_ID_LENGTH || /\s/.test(id)) return false;
    if (!timestamp || !/^\d{1,12}$/.test(timestamp)) return false;
    if (!signatures || signatures.length > MAX_SIGNATURE_HEADER_LENGTH) return false;
    if (Math.abs(nowSeconds - Number(timestamp)) > TOLERANCE_SECONDS) return false;
    const expected = Buffer.from(signature(key, id, timestamp, body), 'utf8');
    let match = false;
    for (const candidate of signatures.split(' ')) {
      const given = Buffer.from(candidate, 'utf8');
      // Every candidate is compared, so the time taken does not tell which one matched.
      if (given.length === expected.length && timingSafeEqual(given, expected)) match = true;
    }
    return match;
  } catch {
    return false;
  }
}

/** `verifySignature` with the headers of an outgoing webhook, as a receiver checks a call. */
export function verifyWebhookSignature(
  secret: string,
  headers: Record<string, string>,
  body: string,
  nowSeconds: number,
): boolean {
  return verifySignature(WEBHOOK_HEADERS, secret, headers, body, nowSeconds);
}
