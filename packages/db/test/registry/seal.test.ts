// Sealed database credentials (TS6AS03, docs/design/part-30.md 2.2 and 5.1 case 8): the key list
// of DATABASE_SECRET_KEYS, the AES-256-GCM text form and the additional data that binds a value to
// its `(database, role)` row. Pure: no database. Every key is made here and never written down.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SealError } from '../../src/contract.ts';
import { DbEnvError } from '../../src/env.ts';
import {
  credentialAad,
  loadKeyRings,
  loadRoleKeys,
  loadSecretKeys,
  openSecret,
  type RingKey,
  ringOf,
  ringVariable,
  sealSecret,
} from '../../src/seal.ts';

const keyText = (): string => randomBytes(32).toString('base64');
const ring = (raw: string): RingKey[] => loadSecretKeys({ DATABASE_SECRET_KEYS: raw });
const url = 'postgres://erp_client:marker-seal-password@db.example.test:5432/erp_b';
const B64URL = /^[A-Za-z0-9_-]*$/;

/** The error `run` throws; fails the test when it throws nothing. */
function thrown(run: () => unknown): Error {
  try {
    run();
  } catch (err) {
    return err as Error;
  }
  throw new Error('expected a throw');
}

/** `sealed` with one byte of part `index` (2 iv, 3 ciphertext, 4 tag) flipped. */
function flip(sealed: string, index: number): string {
  const parts = sealed.split('.');
  const bytes = Buffer.from(parts[index] as string, 'base64url');
  bytes[0] = (bytes[0] as number) ^ 0x01;
  parts[index] = bytes.toString('base64url');
  return parts.join('.');
}

describe('sealed database credentials', () => {
  const k1 = keyText();
  const keys = ring(`k1:${k1}`);
  const aad = credentialAad('b', 'client');

  it('loads an unset or blank variable as an empty list', () => {
    expect(loadSecretKeys({})).toEqual([]);
    expect(loadSecretKeys({ DATABASE_SECRET_KEYS: '' })).toEqual([]);
    expect(loadSecretKeys({ DATABASE_SECRET_KEYS: '  ' })).toEqual([]);
    expect(keys.map((k) => k.kid)).toEqual(['k1']);
    expect(keys[0]?.key.length).toBe(32);
  });

  it('round-trips a text in the v1 form with five base64url parts', () => {
    const sealed = sealSecret(url, aad, keys);
    const parts = sealed.split('.');
    expect(parts).toHaveLength(5);
    expect(parts[0]).toBe('v1');
    expect(parts[1]).toBe('k1');
    for (const part of parts.slice(2)) {
      expect(part).toMatch(B64URL);
      expect(part).not.toContain('=');
    }
    expect(Buffer.from(parts[2] as string, 'base64url')).toHaveLength(12);
    expect(Buffer.from(parts[4] as string, 'base64url')).toHaveLength(16);
    expect(sealed).not.toContain('marker-seal-password');
    expect(openSecret(sealed, aad, keys)).toBe(url);
    expect(openSecret(sealSecret('', aad, keys), aad, keys)).toBe('');
    expect(openSecret(sealSecret('ünï 🔑', aad, keys), aad, keys)).toBe('ünï 🔑');
  });

  it('uses a fresh IV for every seal', () => {
    const ivs = new Set(Array.from({ length: 20 }, () => sealSecret(url, aad, keys).split('.')[2]));
    expect(ivs.size).toBe(20);
  });

  it('builds the additional data of design 2.2 and refuses ambiguous parts', () => {
    expect(credentialAad('b', 'client')).toBe('erp-db-credential:v1:b:client');
    for (const [id, role] of [
      ['', 'client'],
      ['b', ''],
      ['b:c', 'client'],
      ['b', 'cl:ient'],
    ] as const) {
      expect(() => credentialAad(id, role)).toThrow(TypeError);
    }
  });

  it('hosting: 8. a value sealed for (b, client) does not open for (b, admin) or (c, client)', () => {
    const sealed = sealSecret(url, credentialAad('b', 'client'), keys);
    expect(openSecret(sealed, credentialAad('b', 'client'), keys)).toBe(url);
    for (const other of [credentialAad('b', 'admin'), credentialAad('c', 'client')]) {
      expect(thrown(() => openSecret(sealed, other, keys))).toBeInstanceOf(SealError);
    }
  });

  it('fails when one byte of the iv, the ciphertext or the tag changed', () => {
    const sealed = sealSecret(url, aad, keys);
    for (const index of [2, 3, 4]) {
      const err = thrown(() => openSecret(flip(sealed, index), aad, keys));
      expect(err).toBeInstanceOf(SealError);
      expect((err as SealError).code).toBe('SEAL_FAILED');
    }
  });

  it('hosting: 8. a value sealed under a key removed from the list does not open', () => {
    const k0 = keyText();
    const old = sealSecret(url, aad, ring(`k0:${k0}`));
    expect(thrown(() => openSecret(old, aad, ring(`k1:${k1}`)))).toBeInstanceOf(SealError);
    expect(thrown(() => openSecret(old, aad, []))).toBeInstanceOf(SealError);
    // Another key under the removed key's id does not open it either.
    expect(thrown(() => openSecret(old, aad, ring(`k0:${k1}`)))).toBeInstanceOf(SealError);
  });

  it('opens old values after a rotation and seals with the new key', () => {
    const k0 = keyText();
    const old = sealSecret(url, aad, ring(`k0:${k0}`));
    const rotated = ring(`k1:${k1}, k0:${k0}`);
    expect(openSecret(old, aad, rotated)).toBe(url);
    const fresh = sealSecret(url, aad, rotated);
    expect(fresh.split('.')[1]).toBe('k1');
    expect(openSecret(fresh, aad, ring(`k1:${k1}`))).toBe(url);
  });

  it('refuses to seal without a key', () => {
    const err = thrown(() => sealSecret(url, aad, []));
    expect(err).toBeInstanceOf(DbEnvError);
    expect(err.message).toContain('DATABASE_SECRET_KEYS');
  });

  it('refuses malformed texts with the same error', () => {
    const sealed = sealSecret(url, aad, keys);
    const parts = sealed.split('.');
    const bad = [
      '',
      'garbage',
      parts.slice(0, 4).join('.'),
      `${sealed}.x`,
      ['v2', ...parts.slice(1)].join('.'),
      ['v1', 'K1', ...parts.slice(2)].join('.'),
      ['v1', 'k1', `${parts[2]}=`, ...parts.slice(3)].join('.'),
      ['v1', 'k1', parts[2], `${parts[3]}*`, parts[4]].join('.'),
      ['v1', 'k1', parts[2], parts[3], (parts[4] as string).slice(0, -2)].join('.'),
      ['v1', 'k1', (parts[2] as string).slice(0, -2), parts[3], parts[4]].join('.'),
      42 as unknown as string,
    ];
    const messages = new Set<string>();
    for (const text of bad) {
      const err = thrown(() => openSecret(text, aad, keys));
      expect(err).toBeInstanceOf(SealError);
      messages.add(err.message);
    }
    messages.add(thrown(() => openSecret(sealed, credentialAad('b', 'admin'), keys)).message);
    messages.add(thrown(() => openSecret(flip(sealed, 4), aad, keys)).message);
    expect(messages.size).toBe(1);
  });

  it('refuses malformed key lists naming the variable and the entry, never the value', () => {
    const a = keyText();
    const b = keyText();
    const cases: [string, RegExp][] = [
      [a, /entry 1 is not <kid>:<base64 of 32 bytes>/],
      [`K1:${a}`, /entry 1 has a kid outside/],
      [`${'k'.repeat(17)}:${a}`, /entry 1 has a kid outside/],
      [`k1:${a},k2:${b}*`, /entry 2 is not the base64 of exactly 32 bytes/],
      [`k1:${a},k2:${b.replace(/=$/, '')}`, /entry 2 is not the base64 of exactly 32 bytes/],
      [`k1:${randomBytes(31).toString('base64')}`, /entry 1 is not the base64 of exactly 32/],
      [`k1:${randomBytes(33).toString('base64')}`, /entry 1 is not the base64 of exactly 32/],
      [`k1:${a},k1:${b}`, /entry 2 repeats a kid/],
      [`k1:${a},,k2:${b}`, /entry 2 is not <kid>:<base64 of 32 bytes>/],
      [`k1:${a},`, /entry 2 is not <kid>:<base64 of 32 bytes>/],
    ];
    for (const [raw, message] of cases) {
      const err = thrown(() => ring(raw));
      expect(err).toBeInstanceOf(DbEnvError);
      expect(err.message).toMatch(message);
      expect(err.message).toContain('DATABASE_SECRET_KEYS');
      for (const piece of raw.split(/[,:]/).filter((p) => p.length >= 4)) {
        expect(err.message).not.toContain(piece);
      }
      expect(err.message).not.toContain(a.slice(0, 8));
      expect(err.message).not.toContain(b.slice(0, 8));
    }
  });

  it('puts no plaintext, sealed text or key in any SealError message', () => {
    const k0 = keyText();
    const both = ring(`k1:${k1},k0:${k0}`);
    const sealed = sealSecret(url, aad, both);
    const errors = [
      thrown(() => openSecret(sealed, credentialAad('c', 'client'), both)),
      thrown(() => openSecret(flip(sealed, 3), aad, both)),
      thrown(() => openSecret(sealed, aad, ring(`k0:${k0}`))),
      thrown(() => openSecret(`${sealed}x`, aad, both)),
    ];
    const secrets = [
      url,
      'marker-seal-password',
      sealed,
      ...sealed.split('.').slice(2),
      k1,
      k0,
      k1.slice(0, 12),
      k0.slice(0, 12),
    ];
    for (const err of errors) {
      expect(err).toBeInstanceOf(SealError);
      const text = `${err.message} ${String(err)} ${JSON.stringify(err)}`;
      for (const secret of secrets) expect(text).not.toContain(secret);
    }
  });
});

describe('the ring of a role (TS6BS14d)', () => {
  const OWN = 'DATABASE_DISPATCH_SECRET_KEYS';
  const text = (kid = 'k1') => `${kid}:${randomBytes(32).toString('base64')}`;
  const shared = text();
  const own = text();
  const both = { DATABASE_SECRET_KEYS: shared, [OWN]: own };

  it('is DATABASE_SECRET_KEYS for every role but dispatch, which has its own and never the other', () => {
    for (const role of ['client', 'admin', 'migrator', 'backup']) {
      expect(ringVariable(role)).toBe('DATABASE_SECRET_KEYS');
      expect(loadRoleKeys(role, both)).toEqual(ring(shared));
      expect(ringOf(role, loadKeyRings(both))).toEqual(ring(shared));
    }
    expect(ringVariable('dispatch')).toBe(OWN);
    expect(loadRoleKeys('dispatch', both)).toEqual(ring(own));
    expect(ringOf('dispatch', loadKeyRings(both))).toEqual(ring(own));
    for (const blank of [undefined, '', '  ']) {
      const without = { DATABASE_SECRET_KEYS: shared, [OWN]: blank };
      expect(loadRoleKeys('dispatch', without)).toEqual([]);
      expect(ringOf('dispatch', loadKeyRings(without))).toEqual([]);
    }
    // A plain list of keys is the other ring: it is never taken for this one.
    expect(ringOf('dispatch', ring(shared))).toEqual([]);
  });

  it('refuses a key that stands in both, naming both variables and no key; a malformed one alone', () => {
    for (const twice of [shared, `${own},k9:${shared.slice(3)}`]) {
      const env = { DATABASE_SECRET_KEYS: shared, [OWN]: twice };
      for (const load of [() => loadRoleKeys('dispatch', env), () => loadKeyRings(env)]) {
        const err = thrown(load);
        expect(err).toBeInstanceOf(DbEnvError);
        expect(err.message).toContain(`both DATABASE_SECRET_KEYS and ${OWN}`);
        expect(err.message).not.toContain(shared.slice(3));
      }
      expect(loadRoleKeys('client', env)).toEqual(ring(shared));
    }
    const bad = { DATABASE_SECRET_KEYS: shared, [OWN]: 'k1:broken' };
    expect(loadRoleKeys('client', bad)).toEqual(ring(shared));
    const rings = loadKeyRings(bad);
    expect(ringOf('client', rings)).toEqual(ring(shared));
    expect(thrown(() => ringOf('dispatch', rings)).message).toMatch(
      /^DATABASE_DISPATCH_SECRET_KEYS entry 1 /,
    );
    expect(loadRoleKeys('dispatch', { DATABASE_SECRET_KEYS: 'k1:broken', [OWN]: own })).toEqual(
      ring(own),
    );
  });
});
