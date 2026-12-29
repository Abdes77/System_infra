// The text of a credential of `/api/v1` (docs/design/part-09.md 2.8):
// `<prefix><tenant id, 32 hex>_<id, 32 hex>_<secret, 43 base64url characters of 32 random bytes>`.
// The shape is the same for every prefix; an API key has `erpk1_`. The text is known only to who
// minted it and who sends it: stored are the SHA-256 of the secret and its last four characters.
// Nothing here puts a text it was given into an error.
import { randomBytes } from 'node:crypto';
import { sameHash, sha256Hex } from '../hash.ts';

/** The prefix of an API key. */
export const API_KEY_PREFIX = 'erpk1_';

/** What the prefix of a credential looks like. */
export const CREDENTIAL_PREFIX = /^[a-z0-9]+_$/;

const SECRET_BYTES = 32;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** What follows the prefix. Without the `m` flag `$` is the end of the text only. */
const BODY = /^([0-9a-f]{32})_([0-9a-f]{32})_([A-Za-z0-9_-]{43})$/;

function hexOf(id: string, what: string): string {
  if (!UUID.test(id)) throw new TypeError(`mintCredential: the ${what} must be a lower-case UUID`);
  return id.replaceAll('-', '');
}

const uuidOf = (hex: string): string =>
  `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;

/** A new credential: its text (to be shown or sent once) and what may be stored of it. */
export function mintCredential(
  prefix: string,
  tenantId: string,
  id: string,
): { text: string; secretHash: string; last4: string } {
  if (!CREDENTIAL_PREFIX.test(prefix)) throw new TypeError('mintCredential: invalid prefix');
  const names = `${hexOf(tenantId, 'tenant id')}_${hexOf(id, 'id')}`;
  const secret = randomBytes(SECRET_BYTES).toString('base64url');
  return {
    text: `${prefix}${names}_${secret}`,
    secretHash: sha256Hex(secret),
    last4: secret.slice(-4),
  };
}

/** The parts of a credential with this prefix, the ids as dashed UUIDs; null for any other text. */
export function parseCredential(
  prefix: string,
  text: string,
): { tenantId: string; id: string; secret: string } | null {
  if (!text.startsWith(prefix)) return null;
  const [, tenant, id, secret] = BODY.exec(text.slice(prefix.length)) ?? [];
  if (tenant === undefined || id === undefined || secret === undefined) return null;
  return { tenantId: uuidOf(tenant), id: uuidOf(id), secret };
}

/** A new API key of a tenant: `key` is the only place of its secret. */
export function mintApiKey(
  tenantId: string,
  keyId: string,
): { key: string; secretHash: string; last4: string } {
  const { text, secretHash, last4 } = mintCredential(API_KEY_PREFIX, tenantId, keyId);
  return { key: text, secretHash, last4 };
}

/** The parts of an API key; null for any other text. */
export function parseApiKey(
  text: string,
): { tenantId: string; keyId: string; secret: string } | null {
  const parts = parseCredential(API_KEY_PREFIX, text);
  return parts && { tenantId: parts.tenantId, keyId: parts.id, secret: parts.secret };
}

/**
 * Whether a secret is the one a stored hash was made of, in constant time. The hash is of the
 * secret's text, not of its 32 bytes: base64url texts that differ only in the unused bits of the
 * last character stand for the same bytes, and only the minted one may match.
 */
export function secretMatches(secret: string, secretHash: string): boolean {
  return sameHash(secretHash, sha256Hex(secret));
}
