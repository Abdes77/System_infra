// The text of an API key (T09AS02, docs/design/part-09.md 2.8): minted keys parse back and match,
// every malformed form is null, a changed secret never matches, and the secret is only in the key.
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  API_KEY_PREFIX,
  mintApiKey,
  mintCredential,
  parseApiKey,
  parseCredential,
  secretMatches,
} from '../../src/api-keys/format.ts';

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const TENANT = '0190f3a1-bcde-7abc-8def-0123456789ab';
const KEY = '0190f3b2-cdef-7bcd-9efa-123456789abc';

/** The parsed form of a key that must parse. */
function parsed(key: string) {
  const parts = parseApiKey(key);
  if (parts === null) throw new Error('the key does not parse');
  return parts;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the format of an API key', () => {
  it('parses 1,000 minted keys back to their ids, and each matches only its own hash', () => {
    const secrets = new Set<string>();
    let previous = mintApiKey(TENANT, KEY).secretHash;
    for (let i = 0; i < 1000; i++) {
      const tenantId = newId();
      const keyId = newId();
      const { key, secretHash, last4 } = mintApiKey(tenantId, keyId);
      const parts = parsed(key);
      expect(parts).toEqual({ tenantId, keyId, secret: key.slice(-43) });
      expect(key).toBe(
        `erpk1_${tenantId.replaceAll('-', '')}_${keyId.replaceAll('-', '')}_${parts.secret}`,
      );
      expect(Buffer.from(parts.secret, 'base64url')).toHaveLength(32);
      expect(last4).toBe(parts.secret.slice(-4));
      expect(secretHash).toBe(createHash('sha256').update(parts.secret).digest('hex'));
      expect(secretMatches(parts.secret, secretHash)).toBe(true);
      expect(secretMatches(parts.secret, previous)).toBe(false);
      previous = secretHash;
      secrets.add(parts.secret);
    }
    expect(secrets.size).toBe(1000);
  });

  it('answers null for every malformed form', () => {
    const { key } = mintApiKey(TENANT, KEY);
    const t = TENANT.replaceAll('-', '');
    const k = KEY.replaceAll('-', '');
    const secret = key.slice(-43);
    const malformed: Record<string, string> = {
      empty: '',
      'the prefix alone': API_KEY_PREFIX,
      'upper-case tenant hex': `erpk1_${t.toUpperCase()}_${k}_${secret}`,
      'upper-case key hex': `erpk1_${t}_${k.toUpperCase()}_${secret}`,
      'an upper-case prefix': `ERPK1_${t}_${k}_${secret}`,
      'dashed ids': `erpk1_${TENANT}_${KEY}_${secret}`,
      'a letter outside hex': `erpk1_g${t.slice(1)}_${k}_${secret}`,
      'no tenant': `erpk1_${k}_${secret}`,
      'no secret': `erpk1_${t}_${k}`,
      'an empty secret': `erpk1_${t}_${k}_`,
      'an extra part before': `erpk1_${t}_${t}_${k}_${secret}`,
      'an extra part after': `${key}_${t}`,
      'a short tenant': `erpk1_${t.slice(1)}_${k}_${secret}`,
      'a long key id': `erpk1_${t}_${k}0_${secret}`,
      'a secret one shorter': key.slice(0, -1),
      'a secret one longer': `${key}A`,
      padding: `${key}=`,
      'a base64 character outside base64url': `${key.slice(0, -1)}+`,
      'a space before': ` ${key}`,
      'a space after': `${key} `,
      'a space inside': `${key.slice(0, 20)} ${key.slice(21)}`,
      'a line break before': `\n${key}`,
      'a line break after': `${key}\n`,
      'a carriage return after': `${key}\r\n`,
      'a line of its own': `x\n${key}\ny`,
      'a line break in place of the last character': `${key.slice(0, -1)}\n`,
      'a null character after': `${key}\0`,
      'a scheme before': `Bearer ${key}`,
      'another prefix': `erps1_${t}_${k}_${secret}`,
      'the prefix without its version': `erpk_${t}_${k}_${secret}`,
      'the prefix twice': `erpk1_${key}`,
      '10,000 characters': 'a'.repeat(10_000),
      '10,000 characters after the prefix': `erpk1_${'a'.repeat(9_994)}`,
      '10,000 characters after a key': key.padEnd(10_000, 'A'),
    };
    for (const [name, text] of Object.entries(malformed)) {
      expect([name, parseApiKey(text)]).toEqual([name, null]);
    }
    expect(parseApiKey(key)).not.toBeNull();
  });

  it('never matches a secret whose last character changed, though it may stand for the same bytes', () => {
    let sameBytes = 0;
    for (let i = 0; i < 20; i++) {
      const { key, secretHash } = mintApiKey(TENANT, KEY);
      const { secret } = parsed(key);
      for (const last of BASE64URL) {
        const changed = secret.slice(0, -1) + last;
        expect(secretMatches(changed, secretHash)).toBe(last === secret.at(-1));
        if (
          changed !== secret &&
          Buffer.from(changed, 'base64url').equals(Buffer.from(secret, 'base64url'))
        ) {
          sameBytes++;
        }
      }
    }
    // Three other last characters give the same 32 bytes: the hash is of the text.
    expect(sameBytes).toBe(20 * 3);
  });

  it('does not match a hash of another length or case', () => {
    const { key, secretHash } = mintApiKey(TENANT, KEY);
    const { secret } = parsed(key);
    for (const hash of ['', secretHash.slice(1), `${secretHash}0`, 'é'.repeat(32), secret]) {
      expect(secretMatches(secret, hash)).toBe(false);
    }
    expect(secretMatches('', secretHash)).toBe(false);
  });

  it('gives the secret out in the key only', () => {
    const written: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void written.push(args));
    }
    const minted = mintApiKey(TENANT, KEY);
    const { key, ...stored } = minted;
    const { secret } = parsed(key);
    expect(Object.keys(minted).sort()).toEqual(['key', 'last4', 'secretHash']);
    expect(JSON.stringify(stored)).not.toContain(secret.slice(0, -4));
    expect(written).toEqual([]);
  });
});

describe('the shape for any prefix', () => {
  it('mints and parses a credential of another prefix, which is no API key', () => {
    const { text, secretHash, last4 } = mintCredential('erps1_', TENANT, KEY);
    const parts = parseCredential('erps1_', text);
    expect(parts).toEqual({ tenantId: TENANT, id: KEY, secret: text.slice(-43) });
    expect(secretMatches(text.slice(-43), secretHash)).toBe(true);
    expect(last4).toBe(text.slice(-4));
    expect(parseApiKey(text)).toBeNull();
    expect(parseCredential('erps1_', mintApiKey(TENANT, KEY).key)).toBeNull();
  });

  it('refuses to mint what would not parse back, without naming the value', () => {
    const bad = 'NOT-an-id';
    for (const mint of [
      () => mintCredential('erpk1_', bad, KEY),
      () => mintCredential('erpk1_', TENANT, bad),
      () => mintCredential('erpk1_', TENANT.toUpperCase(), KEY),
      () => mintCredential('erpk1_', `${TENANT}\n`, KEY),
      () => mintCredential(bad, TENANT, KEY),
      () => mintCredential('', TENANT, KEY),
    ]) {
      expect(mint).toThrow(TypeError);
      expect(mint).not.toThrow(bad);
    }
  });
});
