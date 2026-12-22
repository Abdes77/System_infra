// The secret box (docs/design/part-08.md 2.14): tenant secrets sealed with a key that belongs to
// one tenant, bound to one owner row by the additional data. The key is derived from a master key
// of TENANT_SECRETS_KEYS with HKDF-SHA256 and never stored; without the variable nothing is
// sealed or opened. No key, value or box content ever reaches a thrown message or a log line.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/** A sealed map of secret names to values; every part but `v` and `kid` is base64. */
export type SecretBox = { v: 1; kid: string; iv: string; tag: string; data: string };

/** The master keys are missing or malformed, or a box does not open here. */
export class SecretsUnavailableError extends Error {
  readonly code = 'secrets_unavailable';
  constructor(message = 'the tenant secrets are unavailable') {
    super(message);
    this.name = 'SecretsUnavailableError';
  }
}

const SALT = 'erp-tenant-secrets-v1';
const KID = /^[a-z0-9]{1,16}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
// One message for every box that does not open: which check failed would help an attacker.
const CANNOT_OPEN = 'the secret box cannot be opened';

type MasterKey = { kid: string; key: Buffer };

/** Bytes of a strict base64 text (canonical: re-encoding gives the same text), else null. */
function decodeBase64(text: unknown): Buffer | null {
  if (typeof text !== 'string' || !BASE64.test(text) || text.length % 4 !== 0) return null;
  const bytes = Buffer.from(text, 'base64');
  return bytes.toString('base64') === text ? bytes : null;
}

/** The master keys of TENANT_SECRETS_KEYS, read at each call; the first seals. */
function masterKeys(): MasterKey[] {
  const raw = process.env.TENANT_SECRETS_KEYS?.trim() ?? '';
  if (raw === '') throw new SecretsUnavailableError('TENANT_SECRETS_KEYS is not set');
  const keys: MasterKey[] = [];
  raw.split(',').forEach((part, i) => {
    const entry = part.trim();
    const at = `TENANT_SECRETS_KEYS entry ${i + 1}`;
    const colon = entry.indexOf(':');
    if (colon < 0) throw new SecretsUnavailableError(`${at} is not <kid>:<base64 of 32 bytes>`);
    const kid = entry.slice(0, colon);
    if (!KID.test(kid)) throw new SecretsUnavailableError(`${at} has a kid outside [a-z0-9]{1,16}`);
    const key = decodeBase64(entry.slice(colon + 1));
    if (key === null || key.length !== KEY_BYTES) {
      throw new SecretsUnavailableError(`${at} is not the base64 of exactly 32 bytes`);
    }
    if (keys.some((k) => k.kid === kid)) {
      throw new SecretsUnavailableError(`${at} repeats a kid of an earlier entry`);
    }
    keys.push({ kid, key });
  });
  return keys;
}

/**
 * What is wrong with TENANT_SECRETS_KEYS, as the text of the error `masterKeys` throws (it names
 * the variable and the entry, never a key), or null when the keys are usable.
 */
export function secretsKeysProblem(): string | null {
  try {
    masterKeys();
    return null;
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return error.message;
    throw error;
  }
}

/** The key of one tenant: HKDF-SHA256(master, salt, info = tenant id, 32 bytes). */
function tenantKey(master: Buffer, tenantId: string): Buffer {
  return Buffer.from(hkdfSync('sha256', master, SALT, tenantId, KEY_BYTES));
}

function additionalData(tenantId: string, ownerId: string): Buffer {
  return Buffer.from(`${tenantId}:${ownerId}`, 'utf8');
}

/**
 * An id a box can be bound to: a string that is not empty. An empty tenant id would derive one
 * key for every caller that passes none, and an empty or missing owner id would bind the box to
 * no row, so neither seals nor opens.
 */
function isBindingId(id: unknown): id is string {
  return typeof id === 'string' && id !== '';
}

/** The own entries of a map of secret names to string values, else null. */
function stringEntries(values: unknown): [string, string][] | null {
  if (typeof values !== 'object' || values === null || Array.isArray(values)) return null;
  const entries = Object.entries(values);
  return entries.every((e): e is [string, string] => typeof e[1] === 'string') ? entries : null;
}

/** Seals `values` for one tenant and one owner row with the first master key. */
export function sealSecrets(
  tenantId: string,
  ownerId: string,
  values: Record<string, string>,
): SecretBox {
  const [first] = masterKeys();
  if (!first) throw new SecretsUnavailableError('TENANT_SECRETS_KEYS is not set');
  // A caller's mistake, never a state of the tenant: a TypeError, and nothing is sealed. A box
  // sealed without an id is bound to no tenant or row; one sealed with a value that is not a
  // string would never open again (or would open without that value).
  if (!isBindingId(tenantId) || !isBindingId(ownerId)) {
    throw new TypeError('sealSecrets needs a tenant id and an owner id');
  }
  const entries = stringEntries(values);
  if (entries === null) {
    throw new TypeError('sealSecrets takes a map of secret names to string values');
  }
  // The checked entries are what is sealed: an inherited `toJSON` cannot put something else in.
  const plain = JSON.stringify(Object.fromEntries(entries));
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', tenantKey(first.key, tenantId), iv, {
    authTagLength: TAG_BYTES,
  });
  cipher.setAAD(additionalData(tenantId, ownerId));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return {
    v: 1,
    kid: first.kid,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

/** Opens a box sealed for this tenant and owner row; anything else throws the same error. */
export function openSecrets(
  tenantId: string,
  ownerId: string,
  box: SecretBox,
): Record<string, string> {
  const keys = masterKeys();
  const candidate = box as Partial<Record<keyof SecretBox, unknown>> | null;
  if (typeof candidate !== 'object' || candidate === null || candidate.v !== 1) {
    throw new SecretsUnavailableError(CANNOT_OPEN);
  }
  const master = keys.find((k) => k.kid === candidate.kid);
  const iv = decodeBase64(candidate.iv);
  const tag = decodeBase64(candidate.tag);
  const data = decodeBase64(candidate.data);
  if (!master || iv?.length !== IV_BYTES || tag?.length !== TAG_BYTES || data === null) {
    throw new SecretsUnavailableError(CANNOT_OPEN);
  }
  if (!isBindingId(tenantId) || !isBindingId(ownerId)) {
    throw new SecretsUnavailableError(CANNOT_OPEN);
  }
  let parsed: unknown;
  try {
    const decipher = createDecipheriv('aes-256-gcm', tenantKey(master.key, tenantId), iv, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(additionalData(tenantId, ownerId));
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(data), decipher.final()]);
    parsed = JSON.parse(plain.toString('utf8'));
  } catch {
    throw new SecretsUnavailableError(CANNOT_OPEN);
  }
  const entries = stringEntries(parsed);
  if (entries === null) throw new SecretsUnavailableError(CANNOT_OPEN);
  // fromEntries defines own properties, so a secret named `__proto__` is kept, not dropped.
  return Object.fromEntries(entries) as Record<string, string>;
}
