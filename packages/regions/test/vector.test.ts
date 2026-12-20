// @vitest-environment node
// The committed test vector (design part 31, 5.2): a key pair, a body and its signature made once
// with node:crypto alone, independent of src. src must verify it, sign it again to exactly the same
// bytes, and plain crypto.verify must agree, so another implementation can check itself against it.
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  loadPrivateKey,
  loadPublicKeys,
  SIGNED_PREFIX,
  signEnvelope,
  verifyEnvelope,
} from '../src/index.ts';

type Vector = {
  comment: string;
  kid: string;
  privateKey: string;
  publicKey: string;
  envelope: { to: string; issuedAt: string } & Record<string, unknown>;
  body: string;
  header: string;
};
const vector: Vector = JSON.parse(readFileSync(new URL('./vector.json', import.meta.url), 'utf8'));

describe('the test vector', () => {
  it('is marked as a test vector only', () => {
    expect(vector.comment.startsWith('TEST VECTOR ONLY:')).toBe(true);
    expect(vector.privateKey.startsWith(`${vector.kid}:`)).toBe(true);
    expect(vector.publicKey.startsWith(`${vector.kid}:`)).toBe(true);
  });

  it('verifies through verifyEnvelope and returns its envelope', () => {
    const got = verifyEnvelope(vector.body, vector.header, loadPublicKeys(vector.publicKey), {
      expectTo: vector.envelope.to,
      expectFrom: 'eu',
      now: new Date(vector.envelope.issuedAt),
    });
    expect(got).toEqual(vector.envelope);
    expect(JSON.stringify(got)).toBe(vector.body);
  });

  it('verifies as bytes', () => {
    const got = verifyEnvelope(
      new TextEncoder().encode(vector.body),
      vector.header,
      loadPublicKeys(vector.publicKey),
      {
        expectTo: vector.envelope.to,
        now: new Date(vector.envelope.issuedAt),
      },
    );
    expect(got).toEqual(vector.envelope);
  });

  it('signs again to exactly its body and header', () => {
    const signed = signEnvelope(vector.envelope as never, loadPrivateKey(vector.privateKey));
    expect(signed.body).toBe(vector.body);
    expect(signed.headers['x-erp-region-signature']).toBe(vector.header);
    expect(signed.headers['content-type']).toBe('application/json');
  });

  it('agrees with plain crypto.verify over the prefix and the body', () => {
    const der = Buffer.from(vector.publicKey.slice(vector.publicKey.indexOf(':') + 1), 'base64url');
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
    const sig = Buffer.from(vector.header.slice(vector.header.indexOf('sig=') + 4), 'base64url');
    expect(verify(null, Buffer.from(SIGNED_PREFIX + vector.body, 'utf8'), key, sig)).toBe(true);
    expect(verify(null, Buffer.from(`${SIGNED_PREFIX + vector.body} `, 'utf8'), key, sig)).toBe(
      false,
    );
  });
});
