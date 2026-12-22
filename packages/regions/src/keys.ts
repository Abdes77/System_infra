// Ed25519 key pairs of the control plane and the regions (docs/design/part-31.md 2.21). A private
// key is one `<kid>:<base64url of PKCS#8 DER>` entry; a public key list is `<kid>:<base64url of
// SPKI DER>[,…]`, several keys so they rotate. The keyring rules follow TENANT_SECRETS_KEYS of
// packages/server/src/connectors/secret-box.ts (one entry per comma, trimmed, numbered, no
// repeated kid); its parser is private to @erp/server and reads symmetric keys, so it is not
// imported. A refused value throws `RegionKeyError` naming the variable and the rule that failed,
// in fixed text: never any part of the value, never the text of a caught error.
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
} from 'node:crypto';

/** A key id; also the pattern of an envelope's `from` and `to`. */
export const KEY_ID = /^[a-z0-9-]{1,32}$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** A key value that cannot be used; `variable` names where it came from, never what it holds. */
export class RegionKeyError extends Error {
  readonly variable: string;

  constructor(variable: string, message: string) {
    super(message);
    this.name = 'RegionKeyError';
    this.variable = variable;
  }
}

export interface RegionKeyPair {
  kid: string;
  privateKey: string;
  publicKey: string;
}

export interface RegionPrivateKey {
  readonly kid: string;
  readonly key: KeyObject;
}

export type RegionPublicKeys = ReadonlyMap<string, KeyObject>;

/**
 * Bytes of unpadded base64url text, or null when the text is not canonical (other characters,
 * padding, or re-encoding the bytes gives other text). Used for keys here and for the signature
 * of src/sign.ts.
 */
export function decodeBase64url(text: string): Buffer | null {
  if (!BASE64URL.test(text)) return null;
  const bytes = Buffer.from(text, 'base64url');
  return bytes.toString('base64url') === text ? bytes : null;
}

/** A new Ed25519 pair, both halves prefixed with `kid`. */
export function generateKeyPair(options: { kid: string }): RegionKeyPair {
  const kid = options?.kid;
  if (typeof kid !== 'string' || !KEY_ID.test(kid)) {
    throw new RegionKeyError('kid', 'kid is not a key id of [a-z0-9-]{1,32}');
  }
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    kid,
    privateKey: `${kid}:${privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url')}`,
    publicKey: `${kid}:${publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')}`,
  };
}

type Kind = 'private' | 'public';

/** The trimmed entries of a set variable; an unset or blank one is refused. */
function entries(text: string | undefined, variable: string): string[] {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new RegionKeyError(variable, `${variable} is not set`);
  }
  return text.split(',').map((part) => part.trim());
}

/** One `<kid>:<base64url DER>` entry loaded as an Ed25519 key of `kind`. */
function loadEntry(
  entry: string,
  n: number,
  kind: Kind,
  variable: string,
): { kid: string; key: KeyObject } {
  const at = `${variable}: entry ${n}`;
  if (entry === '') throw new RegionKeyError(variable, `${at} is empty`);
  const colon = entry.indexOf(':');
  if (colon < 0) throw new RegionKeyError(variable, `${at} is not <kid>:<base64url DER>`);
  const kid = entry.slice(0, colon);
  if (!KEY_ID.test(kid))
    throw new RegionKeyError(variable, `${at} has a key id outside [a-z0-9-]{1,32}`);
  const der = decodeBase64url(entry.slice(colon + 1));
  if (der === null) throw new RegionKeyError(variable, `${at} is not canonical unpadded base64url`);
  let key: KeyObject;
  try {
    key =
      kind === 'private'
        ? createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })
        : createPublicKey({ key: der, format: 'der', type: 'spki' });
  } catch {
    // The caught error is dropped: its text could describe the value.
    const form = kind === 'private' ? 'a PKCS#8 DER private key' : 'an SPKI DER public key';
    throw new RegionKeyError(variable, `${at} is not ${form}`);
  }
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new RegionKeyError(variable, `${at} is not an Ed25519 key`);
  }
  return { kid, key };
}

/** The signing key: exactly one entry. */
export function loadPrivateKey(
  text: string | undefined,
  variable = 'private key',
): RegionPrivateKey {
  const list = entries(text, variable);
  if (list.length !== 1) {
    throw new RegionKeyError(
      variable,
      `${variable}: entry 2 is one too many: a private key is exactly one entry`,
    );
  }
  const { kid, key } = loadEntry(list[0] as string, 1, 'private', variable);
  return Object.freeze({ kid, key });
}

/** The verifying keys by kid, in the order given; no empty entry, no repeated kid. */
export function loadPublicKeys(
  text: string | undefined,
  variable = 'public keys',
): RegionPublicKeys {
  const keys = new Map<string, KeyObject>();
  entries(text, variable).forEach((entry, i) => {
    const { kid, key } = loadEntry(entry, i + 1, 'public', variable);
    if (keys.has(kid)) {
      throw new RegionKeyError(
        variable,
        `${variable}: entry ${i + 1} repeats the key id of an earlier entry`,
      );
    }
    keys.set(kid, key);
  });
  return keys;
}
