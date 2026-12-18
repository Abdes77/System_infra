// @vitest-environment node
// Key loading (contract section 6): every rule refused with a RegionKeyError that names the
// variable and the rule, never any part of the value.
import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  generateKeyPair,
  KEY_ID,
  loadPrivateKey,
  loadPublicKeys,
  RegionKeyError,
} from '../src/index.ts';

const A = generateKeyPair({ kid: 'cp1' });
const B = generateKeyPair({ kid: 'cp2' });
const keyValue = (entry: string): string => entry.slice(entry.indexOf(':') + 1);

/** Every 8-character piece of `value`: none may appear in a message. */
const pieces = (value: string): string[] =>
  Array.from({ length: Math.max(0, value.length - 7) }, (_, i) => value.slice(i, i + 8));

function refused(
  fn: () => unknown,
  variable: string,
  rule: RegExp,
  value?: string,
): RegionKeyError {
  let error: unknown;
  try {
    fn();
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(RegionKeyError);
  const e = error as RegionKeyError;
  expect(e.name).toBe('RegionKeyError');
  expect(e.variable).toBe(variable);
  expect(e.message).toContain(variable);
  expect(e.message).toMatch(rule);
  for (const piece of value ? pieces(value) : []) expect(e.message).not.toContain(piece);
  return e;
}

describe('generateKeyPair', () => {
  it('makes an Ed25519 pair, both halves prefixed with the kid', () => {
    expect(A.kid).toBe('cp1');
    expect(A.privateKey.startsWith('cp1:')).toBe(true);
    expect(A.publicKey.startsWith('cp1:')).toBe(true);
    const prv = loadPrivateKey(A.privateKey);
    expect(prv.kid).toBe('cp1');
    expect(prv.key.asymmetricKeyType).toBe('ed25519');
    expect(Object.isFrozen(prv)).toBe(true);
    expect(loadPublicKeys(A.publicKey).get('cp1')?.asymmetricKeyType).toBe('ed25519');
    expect(generateKeyPair({ kid: 'cp1' }).privateKey).not.toBe(A.privateKey);
  });

  it('refuses a bad kid with the variable kid', () => {
    for (const kid of ['', 'CP1', 'a'.repeat(33), 'cp_1', 'cp 1']) {
      refused(() => generateKeyPair({ kid }), 'kid', /key id/);
    }
    expect(KEY_ID.test('a'.repeat(32))).toBe(true);
  });
});

describe('loadPrivateKey', () => {
  const secret = keyValue(A.privateKey);

  it('uses the default variable name', () => {
    refused(() => loadPrivateKey(undefined), 'private key', /is not set/);
  });

  it('refuses an unset or blank value', () => {
    refused(
      () => loadPrivateKey(undefined, 'REGION_SIGNING_KEY'),
      'REGION_SIGNING_KEY',
      /is not set/,
    );
    refused(() => loadPrivateKey('', 'REGION_SIGNING_KEY'), 'REGION_SIGNING_KEY', /is not set/);
    refused(() => loadPrivateKey('  \n', 'REGION_SIGNING_KEY'), 'REGION_SIGNING_KEY', /is not set/);
  });

  it('accepts an entry with spaces around it', () => {
    expect(loadPrivateKey(`  ${A.privateKey}\n`).kid).toBe('cp1');
  });

  it('refuses two entries', () => {
    refused(
      () => loadPrivateKey(`${A.privateKey},${B.privateKey}`, 'V'),
      'V',
      /entry 2 .*exactly one entry/,
      secret,
    );
  });

  it('refuses an entry without a colon', () => {
    refused(() => loadPrivateKey(secret, 'V'), 'V', /entry 1 is not <kid>:<base64url DER>/, secret);
  });

  it('refuses a bad kid', () => {
    refused(
      () => loadPrivateKey(`CP1:${secret}`, 'V'),
      'V',
      /entry 1 has a key id outside/,
      secret,
    );
    refused(() => loadPrivateKey(`:${secret}`, 'V'), 'V', /entry 1 has a key id outside/, secret);
  });

  it('refuses base64url that is not canonical or not unpadded', () => {
    refused(
      () => loadPrivateKey(`cp1:${secret}=`, 'V'),
      'V',
      /canonical unpadded base64url/,
      secret,
    );
    refused(
      () => loadPrivateKey(`cp1:${secret.slice(0, 20)}+/=`, 'V'),
      'V',
      /canonical unpadded base64url/,
      secret,
    );
    refused(() => loadPrivateKey('cp1:', 'V'), 'V', /canonical unpadded base64url/);
    // 48 bytes of PKCS#8 end on 0 unused bits; a key of a length with unused bits shows the rule.
    const last = secret.at(-1) === 'A' ? 'B' : 'A';
    const altered = `${secret.slice(0, -1)}${last}`;
    if (Buffer.from(altered, 'base64url').toString('base64url') !== altered) {
      refused(() => loadPrivateKey(`cp1:${altered}`, 'V'), 'V', /canonical/, secret);
    }
    refused(() => loadPrivateKey('cp1:AB', 'V'), 'V', /canonical/);
  });

  it('refuses a public key, an RSA key and a P-256 key', () => {
    refused(
      () => loadPrivateKey(A.publicKey, 'V'),
      'V',
      /entry 1 is not a PKCS#8 DER private key/,
      keyValue(A.publicKey),
    );
    const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const ecDer = ec.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url');
    refused(() => loadPrivateKey(`ec1:${ecDer}`, 'V'), 'V', /entry 1 is not an Ed25519 key/, ecDer);
    const x = generateKeyPairSync('x25519');
    const xDer = x.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url');
    refused(() => loadPrivateKey(`x1:${xDer}`, 'V'), 'V', /entry 1 is not an Ed25519 key/, xDer);
  });

  it('refuses bytes that are no key at all', () => {
    refused(() => loadPrivateKey('cp1:AAAAAAAA', 'V'), 'V', /not a PKCS#8 DER private key/);
  });
});

describe('loadPublicKeys', () => {
  it('reads a list in order, entries trimmed, keyed by kid', () => {
    const keys = loadPublicKeys(` ${A.publicKey} ,\n${B.publicKey}`, 'CONTROL_PLANE_PUBLIC_KEYS');
    expect([...keys.keys()]).toEqual(['cp1', 'cp2']);
  });

  it('uses the default variable name', () => {
    refused(() => loadPublicKeys(''), 'public keys', /is not set/);
  });

  it('refuses an empty entry, wherever it is', () => {
    refused(() => loadPublicKeys(`${A.publicKey},`, 'V'), 'V', /entry 2 is empty/);
    refused(() => loadPublicKeys(`,${A.publicKey}`, 'V'), 'V', /entry 1 is empty/);
    refused(() => loadPublicKeys(`${A.publicKey}, ,${B.publicKey}`, 'V'), 'V', /entry 2 is empty/);
  });

  it('refuses a repeated kid', () => {
    refused(
      () => loadPublicKeys(`${A.publicKey},cp1:${keyValue(B.publicKey)}`, 'V'),
      'V',
      /entry 2 repeats the key id/,
    );
  });

  it('refuses a private key, an RSA key and a bad entry, naming the entry', () => {
    const secret = keyValue(A.privateKey);
    refused(
      () => loadPublicKeys(A.privateKey, 'V'),
      'V',
      /entry 1 is not an SPKI DER public key/,
      secret,
    );
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 });
    const rsaDer = rsa.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    refused(
      () => loadPublicKeys(`${A.publicKey},rsa1:${rsaDer}`, 'V'),
      'V',
      /entry 2 is not an Ed25519 key/,
      rsaDer,
    );
    refused(
      () => loadPublicKeys(`${A.publicKey},Bad:${keyValue(B.publicKey)}`, 'V'),
      'V',
      /entry 2 has a key id outside/,
    );
    refused(
      () => loadPublicKeys(`${A.publicKey},cp2:${keyValue(B.publicKey)}==`, 'V'),
      'V',
      /entry 2 is not canonical/,
    );
  });
});
