// Sealed database credentials (docs/design/part-30.md 2.2): a database URL stored in the platform
// database encrypted with AES-256-GCM under a key of its role's ring, bound to its
// `(database, role)` row by the additional data, so a copy of the platform database reveals
// nothing and a sealed value moved to another row does not open.
//
// There are two rings (TS6BS14d). Every process of the app holds DATABASE_SECRET_KEYS and can read
// the sealed row of `dispatch`, the role that sees every tenant's jobs; so that row is sealed under
// DATABASE_DISPATCH_SECRET_KEYS, which only the job workers and the operator hold. `ringVariable`
// is the one place that says which ring belongs to a role.
//
// The key-ring parser and the strict base64 decoder here are the only copy of those rules: the
// tenant secret box of @erp/server (TENANT_SECRETS_KEYS) calls them with its own variable name and
// error class. No message thrown here ever holds a key, a plaintext or a sealed value.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { SealError } from './contract.ts';
import { DbEnvError, type Env } from './env.ts';

/** One key of a key ring: its id and its 32 bytes. */
export type RingKey = { kid: string; key: Buffer };

const KID = /^[a-z0-9]{1,16}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const BASE64URL = /^[A-Za-z0-9_-]*$/;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = 'v1';
const VARIABLE = 'DATABASE_SECRET_KEYS';
const DISPATCH_VARIABLE = 'DATABASE_DISPATCH_SECRET_KEYS';

/** The variable with the key ring that seals and opens the credentials of `role`. */
export const ringVariable = (role: string): string =>
  role === 'dispatch' ? DISPATCH_VARIABLE : VARIABLE;

/** Bytes of a strict base64 text (canonical: re-encoding gives the same text), else null. */
export function decodeBase64Strict(text: unknown): Buffer | null {
  if (typeof text !== 'string' || !BASE64.test(text) || text.length % 4 !== 0) return null;
  const bytes = Buffer.from(text, 'base64');
  return bytes.toString('base64') === text ? bytes : null;
}

/** Bytes of a strict base64url text without padding (canonical), else null. */
function decodeBase64Url(text: string): Buffer | null {
  if (!BASE64URL.test(text)) return null;
  const bytes = Buffer.from(text, 'base64url');
  return bytes.toString('base64url') === text ? bytes : null;
}

/**
 * The keys of a key-ring variable: `<kid>:<base64 of 32 bytes>`, comma-separated, each entry
 * trimmed; the first seals, every key opens. A blank `raw` is an empty ring (the caller decides
 * whether that is allowed). A malformed entry throws `fail(message)`, the message naming the
 * variable and the entry number only, never any part of the value.
 */
export function parseKeyRing(
  variable: string,
  raw: string,
  fail: (message: string) => Error,
): RingKey[] {
  if (raw.trim() === '') return [];
  const keys: RingKey[] = [];
  raw
    .trim()
    .split(',')
    .forEach((part, i) => {
      const entry = part.trim();
      const at = `${variable} entry ${i + 1}`;
      const colon = entry.indexOf(':');
      if (colon < 0) throw fail(`${at} is not <kid>:<base64 of 32 bytes>`);
      const kid = entry.slice(0, colon);
      if (!KID.test(kid)) throw fail(`${at} has a kid outside [a-z0-9]{1,16}`);
      const key = decodeBase64Strict(entry.slice(colon + 1));
      if (key === null || key.length !== KEY_BYTES) {
        throw fail(`${at} is not the base64 of exactly 32 bytes`);
      }
      if (keys.some((k) => k.kid === kid)) throw fail(`${at} repeats a kid of an earlier entry`);
      keys.push({ kid, key });
    });
  return keys;
}

const ringFrom = (variable: string, env: Env): RingKey[] =>
  parseKeyRing(variable, env[variable] ?? '', (message) => new DbEnvError(message));

/**
 * The keys of DATABASE_SECRET_KEYS, the ring of every role but `dispatch`; unset or blank is an
 * empty list (the environment then has no sealed credentials). A malformed list throws `DbEnvError`.
 */
export function loadSecretKeys(env: Env = process.env): RingKey[] {
  return ringFrom(VARIABLE, env);
}

/** The keys of `variable`; none when it is malformed. */
function ringOrNone(variable: string, env: Env): RingKey[] {
  try {
    return ringFrom(variable, env);
  } catch {
    return [];
  }
}

/** Throws when a key stands in both rings: every process of the app could then open `dispatch`. */
function requireSeparate(shared: readonly RingKey[], own: readonly RingKey[]): void {
  if (own.some(({ key }) => shared.some((other) => other.key.equals(key)))) {
    throw new DbEnvError(
      `a key stands in both ${VARIABLE} and ${DISPATCH_VARIABLE}; make a new one for ${DISPATCH_VARIABLE}`,
    );
  }
}

/**
 * The keys that open the credentials of `role`: those of `ringVariable(role)` and no others; unset
 * or blank is an empty list. Throws `DbEnvError` for a malformed ring, and for that of `dispatch`
 * when one of its keys stands in the other ring too. A malformed other ring changes nothing.
 */
export function loadRoleKeys(role: string, env: Env = process.env): RingKey[] {
  const keys = ringFrom(ringVariable(role), env);
  if (ringVariable(role) !== VARIABLE) requireSeparate(ringOrNone(VARIABLE, env), keys);
  return keys;
}

/**
 * Both rings, as a command of the operator holds them. That of `dispatch` is asked for only where
 * such a credential is sealed or opened, and then throws when it is malformed.
 */
export interface KeyRings {
  keys: RingKey[];
  dispatchKeys?: () => RingKey[];
}

/** Both rings of `env`. Throws `DbEnvError` for a malformed DATABASE_SECRET_KEYS and a shared key. */
export function loadKeyRings(env: Env = process.env): KeyRings {
  const keys = loadSecretKeys(env);
  requireSeparate(keys, ringOrNone(DISPATCH_VARIABLE, env));
  return { keys, dispatchKeys: () => loadRoleKeys('dispatch', env) };
}

/** The keys of `rings` for `role`; a plain list is DATABASE_SECRET_KEYS alone, without `dispatch`. */
export function ringOf(role: string, rings: KeyRings | RingKey[]): RingKey[] {
  const { keys, dispatchKeys }: KeyRings = Array.isArray(rings) ? { keys: rings } : rings;
  return ringVariable(role) === VARIABLE ? keys : (dispatchKeys?.() ?? []);
}

/** Every key of `rings` as the texts a message must not hold; a malformed ring has none. */
export function ringSecrets(rings: KeyRings): string[] {
  let own: RingKey[] = [];
  try {
    own = ringOf('dispatch', rings);
  } catch {
    // It opens nothing, and its error names the variable and the entry only.
  }
  return [...rings.keys, ...own].flatMap(({ key }) => [
    key.toString('base64'),
    key.toString('hex'),
  ]);
}

/** `<kind>:v1:<database id>:<role>`, the additional data of one row of one credential table. */
function rowAad(kind: string, databaseId: string, role: string): string {
  // A colon inside either part would let two different rows share one additional data.
  for (const part of [databaseId, role]) {
    if (typeof part !== 'string' || part === '' || part.includes(':')) {
      throw new TypeError('the additional data needs a database id and a role without a colon');
    }
  }
  return `${kind}:v1:${databaseId}:${role}`;
}

/** The additional data that binds a sealed credential to its `(database, role)` row. */
export function credentialAad(databaseId: string, role: string): string {
  return rowAad('erp-db-credential', databaseId, role);
}

/**
 * The same for a row of `platform.standby_credentials` (docs/design/part-31.md 2.13): a value of
 * one table does not open in the other, so a standby's URL cannot be moved into the registry.
 */
export function standbyCredentialAad(databaseId: string, role: string): string {
  return rowAad('erp-standby-credential', databaseId, role);
}

/**
 * Seals `text` under the first key of `keys`, bound to `aad`:
 * `v1.<key id>.<iv>.<ciphertext>.<tag>`, each part base64url without padding, a fresh IV each call.
 */
export function sealSecret(text: string, aad: string, keys: readonly RingKey[]): string {
  if (typeof text !== 'string' || typeof aad !== 'string' || aad === '') {
    throw new TypeError('sealSecret needs a text and an additional data');
  }
  const first = keys[0];
  if (!first) throw new DbEnvError(`${VARIABLE} is not set`);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', first.key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    VERSION,
    first.kid,
    iv.toString('base64url'),
    data.toString('base64url'),
    tag.toString('base64url'),
  ].join('.');
}

/**
 * The text of a value sealed by `sealSecret` with this `aad` under one of `keys`. Every failure
 * (wrong additional data, a changed byte, an unknown or removed key, a malformed text) throws the
 * same `SealError`; no text is returned before the tag has been checked.
 */
export function openSecret(sealed: string, aad: string, keys: readonly RingKey[]): string {
  if (typeof sealed !== 'string' || typeof aad !== 'string' || aad === '') throw new SealError();
  const parts = sealed.split('.');
  if (parts.length !== 5) throw new SealError();
  const [version, kid, ivText, dataText, tagText] = parts as [
    string,
    string,
    string,
    string,
    string,
  ];
  if (version !== VERSION || !KID.test(kid)) throw new SealError();
  const ring = keys.find((k) => k.kid === kid);
  const iv = decodeBase64Url(ivText);
  const data = decodeBase64Url(dataText);
  const tag = decodeBase64Url(tagText);
  if (!ring || iv?.length !== IV_BYTES || tag?.length !== TAG_BYTES || data === null) {
    throw new SealError();
  }
  let plain: Buffer;
  try {
    const decipher = createDecipheriv('aes-256-gcm', ring.key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tag);
    // final() checks the tag; nothing of `update` leaves this function before it passed.
    plain = Buffer.concat([decipher.update(data), decipher.final()]);
  } catch {
    throw new SealError();
  }
  return plain.toString('utf8');
}
